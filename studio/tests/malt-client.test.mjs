import { CID } from 'multiformats/cid'
import { sha256 } from 'multiformats/hashes/sha2'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { resolveWriterBinding } from '../src/lib/writer-lookup.mjs'
import { createVerifiedContentCache } from '../src/lib/verified-content-cache.mjs'
import {
  appendBucketWriteIntents, beginBucketWriteIntentBatch, completeBucketWriteIntentBatch,
  readBucketWriteIntentQueue, releaseBucketWriteIntentBatch, resumeBucketWriteIntents,
  UnixFSWriteConflict, cancelFailedBucketWriteIntent,
  fetchAccountProfile, fetchAdminUsers, fetchBuckets,
  casPutBatchProfile, createBucket, updateBucketSettings, deleteBucket,
  createBucketScope,
  encodeDirectoryManifest, maltManifestCodecV2, normalizeUploadPath, parseDirectoryManifest,
  materializeUnixFSWriteIntents, uploadUnixFSPayloads, uploadUnixFSFiles, preloadUnixFSWriterSession,
  readContent, readDirectory, resolveUnixFSPathType, statPath, writerBackendForRoot,
  unixFSLayoutFlatV1, unixFSLayoutRootedV1
} from '../src/lib/malt-client.mjs'
import { normalizeUnixFSLayout } from '../src/lib/unixfs-layout.mjs'
import { typedRoot, rawCID } from './helpers/authentication.mjs'
import { installAuthenticationGateway, jsonResponse } from './helpers/gateway.mjs'
import { isSnapshotRequest, snapshotRequest } from './helpers/snapshot-request.mjs'
import { authenticationDirectoryEntries, restoreUnixFSWriterSession, snapshotUnixFSWriterSession } from '../src/lib/unixfs-writer.mjs'

const emptyPayloadCID = 'bafkreihdwdcefgh4dqkjv67uzcmw7ojee6xedzdetojuzjevtenxquvyku'
const access = { baseURL: 'https://gateway.example/api', bucketID: 'bkt_write', apiKey: '' }
const verify = vi.fn(async () => ({ valid: true }))
async function casPutBatchResponse(options) {
  const body = JSON.parse(options.body)
  const results = await Promise.all(body.blocks.map(async ({ codec, data }) => ({ cid: await rawCID(Buffer.from(data, 'base64'), codec), status: 'stored' })))
  return jsonResponse({ profile: body.profile, results }, 201)
}
beforeEach(() => { verify.mockClear() })
afterEach(() => vi.unstubAllGlobals())
it('rejects the wire-format commit field in a local write intent', () => {
  const queues = new Map()
  const scope = createBucketScope({ profile: 'tenant/alice', ...access })
  const base = { commit_id: 'commit-3', root: typedRoot(), revision: 3 }
  expect(() => appendBucketWriteIntents(queues, scope, [{
    id: 'intent-dir', kind: 'create-directory', path: 'docs', base
  }])).toThrow('browser write intent base is incomplete')
  expect(readBucketWriteIntentQueue(queues, scope).intents).toEqual([])
})

it('keeps a queued edit on its captured revision and separates later observations', () => {
  const queues = new Map()
  const scope = createBucketScope({ profile: 'alice', baseURL: 'https://gateway.example', bucketID: 'bkt_mvcc' })
  const intents = [1, 2, 1].map((revision, index) => ({
    id: String(index), kind: 'create-directory', path: 'dir-' + index,
    base: { revision, root: typedRoot(), commitID: 'commit-' + revision }
  }))
  appendBucketWriteIntents(queues, scope, intents)
  for (const intent of intents) {
    const queue = beginBucketWriteIntentBatch(queues, scope, { id: intent.id, base: intents[1].base })
    expect(queue.active.intentIDs).toEqual([intent.id])
    expect(queue.active.base).toEqual(intent.base)
    completeBucketWriteIntentBatch(queues, scope, intent.id)
  }
})

it('keeps active and queued edits local to the current page, account, Gateway and Bucket', () => {
  const queues = new Map()
  const scope = createBucketScope({ profile: 'tenant/alice', ...access })
  const base = { commitID: 'commit-3', root: typedRoot(), revision: 3 }
  appendBucketWriteIntents(queues, scope, [{
    id: 'intent-file', kind: 'put-file', path: 'hello.txt', payloadCID: emptyPayloadCID, base
  }])
  beginBucketWriteIntentBatch(queues, scope, { id: 'batch-1' })
  const queue = appendBucketWriteIntents(queues, scope, [{
    id: 'intent-dir', kind: 'create-directory', path: 'docs', base
  }])
  expect(queue.active.intentIDs).toEqual(['intent-file'])
  expect(queue.intents.map(({ id }) => id)).toEqual(['intent-file', 'intent-dir'])

  const empty = { intents: [], active: null }
  expect(readBucketWriteIntentQueue(new Map(), scope)).toMatchObject(empty)
  for (const other of [{ profile: 'tenant/bob' }, { baseURL: 'https://other.example' }, { bucketID: 'other' }]) {
    expect(readBucketWriteIntentQueue(queues, { ...scope, ...other })).toMatchObject(empty)
  }
  expect(() => completeBucketWriteIntentBatch(queues, scope, 'wrong-batch')).toThrow('batch changed')
  completeBucketWriteIntentBatch(queues, scope, 'batch-1')
  const next = beginBucketWriteIntentBatch(queues, scope, { id: 'batch-2' })
  expect(next.active.intentIDs).toEqual(['intent-dir'])
  completeBucketWriteIntentBatch(queues, scope, 'batch-2')
  expect(queues.size).toBe(0)
})

it('retries, rejects and cancels atomic app changes together without affecting other writes', () => {
  const scope = createBucketScope({ profile: 'tenant/alice', ...access })
  const base = { commitID: 'commit-3', root: typedRoot(), revision: 3 }
  const queues = new Map()
  const remove = id => ({ id, kind: 'delete-path', path: id, expectedKind: 'file', base })
  const ids = ['parent', 'child', 'revision']
  const batch = id => beginBucketWriteIntentBatch(queues, scope, { id }).active.intentIDs
  appendBucketWriteIntents(queues, scope, ids.map(remove), { atomic: true })
  appendBucketWriteIntents(queues, scope, [remove('other')])
  expect(batch('first')).toEqual(ids)
  releaseBucketWriteIntentBatch(queues, scope, 'first', new Error('Interrupted'))
  resumeBucketWriteIntents(queues, scope)
  expect(batch('retry')).toEqual(ids)
  releaseBucketWriteIntentBatch(queues, scope, 'retry', new UnixFSWriteConflict('child', 'missing'))
  expect(batch('next')).toEqual(['other'])
  expect(cancelFailedBucketWriteIntent(queues, scope, 'revision').intents.map(i => i.id)).toEqual(['other'])
})

it('isolates local path conflicts while preserving later arrivals and retryable batches', () => {
  const scope = createBucketScope({ profile: 'tenant/alice', ...access })
  const base = { commitID: 'commit-3', root: typedRoot(), revision: 3 }
  const queues = new Map()
  const folder = path => ({ id: path, kind: 'create-directory', path, base })
  appendBucketWriteIntents(queues, scope, [folder('duplicate'), folder('other')])
  beginBucketWriteIntentBatch(queues, scope, { id: 'first', base })
  appendBucketWriteIntents(queues, scope, [folder('later')])
  const conflict = id => new UnixFSWriteConflict(id, 'directory already exists')
  expect(() => releaseBucketWriteIntentBatch(queues, scope, 'first', conflict('later')))
    .toThrow('does not belong')
  releaseBucketWriteIntentBatch(queues, scope, 'first', conflict('duplicate'))
  expect(readBucketWriteIntentQueue(queues, scope).intents[0].failure).toBe('directory already exists')
  expect(beginBucketWriteIntentBatch(queues, scope, { id: 'second', base }).active.intentIDs)
    .toEqual(['other', 'later'])
  cancelFailedBucketWriteIntent(queues, scope, 'other')
  releaseBucketWriteIntentBatch(queues, scope, 'second')
  expect(beginBucketWriteIntentBatch(queues, scope, { id: 'retry', base }).active.intentIDs)
    .toEqual(['other', 'later'])
  completeBucketWriteIntentBatch(queues, scope, 'retry')
  expect(beginBucketWriteIntentBatch(queues, scope, { id: 'idle', base }).active).toBeNull()
  expect(cancelFailedBucketWriteIntent(queues, scope, 'duplicate').intents).toEqual([])
})

it('uploads immutable payloads without loading or invoking a writer', async () => {
		const requests = []
		vi.stubGlobal('fetch', vi.fn(async (input, options = {}) => {
			const url = new URL(String(input))
			requests.push({ url, options })
			if (url.pathname.endsWith('/cas/batch')) return casPutBatchResponse(options)
			throw new Error(`unexpected Gateway request: ${options.method || 'GET'} ${url}`)
		}))
		const phases = vi.fn()
		const uploaded = await uploadUnixFSPayloads({
			baseURL: 'https://gateway.example/api',
			bucketID: 'bkt_payloads',
			apiKey: '',
			files: [
				{ path: 'one.txt', file: { arrayBuffer: async () => Uint8Array.from([1]).buffer } },
				{ path: 'two.txt', file: { arrayBuffer: async () => Uint8Array.from([2]).buffer } }
			],
			onPhase: phases
		})

		expect(uploaded.map(({ path }) => path)).toEqual(['one.txt', 'two.txt'])
		expect(requests).toHaveLength(1)
		expect(requests[0].url.pathname).toBe('/api/v1/buckets/bkt_payloads/cas/batch')
		expect(requests[0].options).toMatchObject({
			method: 'POST',
			headers: { 'Content-Type': 'application/json' }
		})
		expect(JSON.parse(requests[0].options.body)).toEqual({
			profile: casPutBatchProfile,
			blocks: [
				{ codec: 0x55, data: 'AQ==' },
				{ codec: 0x55, data: 'Ag==' }
			]
		})
		expect(phases.mock.calls.map(([phase]) => phase.phase)).toEqual([
			'reading-file', 'reading-file', 'uploading-cas'
		])
		expect(phases.mock.calls.at(-1)[0]).toMatchObject({
			kind: 'file-batch', index: 0, total: 2, count: 2, bytes: 2
		})
	})

it.each([1, 2])('retries a rate-limited CAS upload of %i files with the same request', async (count) => {
  const gateway = installAuthenticationGateway(), send = globalThis.fetch, requests = []
  vi.stubGlobal('fetch', vi.fn(async (input, options) => {
    requests.push({ url: String(input), options })
    if (requests.length === 1) return new Response('Too many requests', { status: 429 })
    return send(input, options)
  }))
  const files = Array.from({ length: count }, (_, index) => ({
    path: `${index}.txt`, file: { arrayBuffer: async () => new Uint8Array([index]).buffer }
  }))
  const uploaded = await uploadUnixFSPayloads({ ...access, files })
  expect(uploaded).toHaveLength(count)
  expect(requests).toHaveLength(2)
  expect(requests[1]).toEqual(requests[0])
  expect(new URL(requests[0].url).pathname.endsWith(count === 1 ? '/cas' : '/cas/batch')).toBe(true)
  expect(uploaded.every(({ payloadCID }) => gateway.blocks.has(payloadCID))).toBe(true)
})

it('splits payload uploads at the Gateway batch block limit', async () => {
		const requests = []
		const payloadCID = CID.createV1(0x55, await sha256.digest(new Uint8Array())).toString()
		vi.stubGlobal('fetch', vi.fn(async (input, options = {}) => {
			const url = new URL(String(input))
			requests.push({ url, options })
			if (url.pathname.endsWith('/cas/batch')) {
				const request = JSON.parse(options.body)
				return jsonResponse({
					profile: request.profile,
					results: request.blocks.map(() => ({ cid: payloadCID, status: 'stored' }))
				}, 201)
			}
			if (url.pathname.endsWith('/cas')) return jsonResponse({ cid: payloadCID }, 201)
			throw new Error(`unexpected Gateway request: ${options.method || 'GET'} ${url}`)
		}))
		const files = Array.from({ length: 4097 }, (_, index) => ({
			path: `${index}.txt`,
			file: {
				size: 0,
				arrayBuffer: async () => new ArrayBuffer(0)
			}
		}))

		const uploaded = await uploadUnixFSPayloads({
			baseURL: 'https://gateway.example/api',
			bucketID: 'bkt_payloads',
			apiKey: '',
			files
		})

		expect(uploaded).toHaveLength(4097)
		expect(uploaded[0]).toEqual({ path: '0.txt', payloadCID })
		expect(uploaded.at(-1)).toEqual({ path: '4096.txt', payloadCID })
		expect(requests.map(({ url }) => url.pathname)).toEqual([
			'/api/v1/buckets/bkt_payloads/cas/batch',
			'/api/v1/buckets/bkt_payloads/cas'
		])
		expect(JSON.parse(requests[0].options.body).blocks).toHaveLength(4096)
	})

it('rejects a batch response whose CID order does not match the uploaded files', async () => {
		vi.stubGlobal('fetch', vi.fn(async (_input, options = {}) => {
			const request = JSON.parse(options.body)
			const cids = await Promise.all(request.blocks.map(async ({ codec, data }) =>
				CID.createV1(codec, await sha256.digest(new Uint8Array(Buffer.from(data, 'base64')))).toString()
			))
			return jsonResponse({
				profile: request.profile,
				results: cids.reverse().map((cid) => ({ cid, status: 'stored' }))
			}, 201)
		}))

		await expect(uploadUnixFSPayloads({
			baseURL: 'https://gateway.example/api',
			bucketID: 'bkt_payloads',
			apiKey: '',
			files: [
				{ path: 'one.txt', file: { arrayBuffer: async () => Uint8Array.from([1]).buffer } },
				{ path: 'two.txt', file: { arrayBuffer: async () => Uint8Array.from([2]).buffer } }
			]
		})).rejects.toThrow('at batch index 0')
	})

it('matches the Go canonical V2 manifest golden vector', async () => {
    const bytes = encodeDirectoryManifest([
      { name: 'report.docx', type: 'file' },
      { name: 'docs', type: 'dir' }
    ])
    expect(new TextDecoder().decode(bytes)).toBe(
      '{"entries":[{"name":"docs","type":"dir"},{"name":"report.docx","type":"file"}]}'
    )
    const value = CID.createV1(maltManifestCodecV2, await sha256.digest(bytes)).toString()
    expect(value).toBe('bagbibrabciqkfloqxwbi2arag4vedouzjjh4tiwninbyrjp7n5reg5wup7f4fla')
    expect(parseDirectoryManifest(value, bytes)).toEqual({
      version: 2,
      entries: [
        { name: 'docs', type: 'dir' },
        { name: 'report.docx', type: 'file' }
      ]
    })
  })

it('rejects non-canonical typed manifest bytes', async () => {
    const bytes = new TextEncoder().encode(
      '{"entries": [{"name":"docs","type":"dir"}]}'
    )
    const value = CID.createV1(maltManifestCodecV2, await sha256.digest(bytes)).toString()
    expect(() => parseDirectoryManifest(value, bytes)).toThrow('not canonical')
  })

it('rejects child names that are not lossless UnixFS path segments', async () => {
    for (const name of [
      '.',
      '..',
      '@payload',
      '\0',
      ' file',
      'file ',
      '\tfile',
      'file\n',
      '\u0085file',
      'file\ufeff'
    ]) {
      expect(() => encodeDirectoryManifest([{ name, type: 'file' }])).toThrow()
      expect(() => normalizeUploadPath(name)).toThrow()

      const v1Bytes = new TextEncoder().encode(`{"entries":[${JSON.stringify(name)}]}`)
      const v1Value = CID.createV1(0x310001, await sha256.digest(v1Bytes)).toString()
      expect(() => parseDirectoryManifest(v1Value, v1Bytes)).toThrow()

      const v2Bytes = new TextEncoder().encode(
        `{"entries":[{"name":${JSON.stringify(name)},"type":"file"}]}`
      )
      const v2Value = CID.createV1(maltManifestCodecV2, await sha256.digest(v2Bytes)).toString()
      expect(() => parseDirectoryManifest(v2Value, v2Bytes)).toThrow()
    }
  })

it('creates, updates, and logically deletes Buckets through managed routes', async () => {
    const requests = []
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input, options = {}) => {
        const url = new URL(String(input))
        const body = options.body ? JSON.parse(options.body) : null
        requests.push({ url, options, body })
        return jsonResponse({
          id: 'bkt_capacity',
          tenant_id: 'tenant-1',
          name: 'Capacity',
          state: options.method === 'DELETE' ? 'archived' : 'active',
          role: 'owner',
          created_by: 'owner-1',
          layout: body?.layout ?? 'flat-v1',
          quota_bytes: body?.quota_bytes ?? 0,
          used_bytes: 0,
          reserved_bytes: 0,
          created_at: '2026-07-25T00:00:00Z',
          updated_at: '2026-07-25T00:00:00Z'
        }, options.method === 'POST' ? 201 : 200)
      })
    )

    const uncapped = await createBucket({
      baseURL: 'https://gateway.example/api',
      name: 'Capacity'
    })
    expect(uncapped.quota_bytes).toBe(0)
    expect(uncapped.layout).toBe('rooted-v1')
    await createBucket({
      baseURL: 'https://gateway.example/api',
      name: 'Capacity',
      quotaBytes: 1024 ** 3
    })
    await updateBucketSettings({
      baseURL: 'https://gateway.example/api',
      bucketID: 'bkt_capacity',
      quotaBytes: 10 * 1024 ** 3
    })
    const cleared = await updateBucketSettings({
      baseURL: 'https://gateway.example/api',
      bucketID: 'bkt_capacity',
      quotaBytes: 0
    })
    expect(cleared.quota_bytes).toBe(0)
    await deleteBucket({
      baseURL: 'https://gateway.example/api',
      bucketID: 'bkt_capacity'
    })

    expect(requests.map(({ url, options, body }) => ({
      path: url.pathname,
      method: options.method,
      body
    }))).toEqual([
      {
        path: '/api/v1/buckets',
        method: 'POST',
        body: { name: 'Capacity', layout: 'rooted-v1' }
      },
      {
        path: '/api/v1/buckets',
        method: 'POST',
        body: { name: 'Capacity', layout: 'rooted-v1', quota_bytes: 1024 ** 3 }
      },
      {
        path: '/api/v1/buckets/bkt_capacity/quota',
        method: 'PATCH',
        body: { quota_bytes: 10 * 1024 ** 3 }
      },
      {
        path: '/api/v1/buckets/bkt_capacity/quota',
        method: 'PATCH',
        body: { quota_bytes: 0 }
      },
      {
        path: '/api/v1/buckets/bkt_capacity',
        method: 'DELETE',
        body: null
      }
    ])
  })

it('rejects invalid limits and requires an explicit zero to clear a Bucket limit', async () => {
  vi.stubGlobal('fetch', vi.fn())
  const baseURL = 'https://gateway.example/api'
  const bucketID = 'bkt_capacity'
  await expect(updateBucketSettings({ baseURL, bucketID })).rejects.toThrow('Bucket quota')
  for (const quotaBytes of [null, false, '', -1, 0.5, NaN, Number.MAX_SAFE_INTEGER + 1]) {
    await expect(createBucket({ baseURL, name: 'Capacity', quotaBytes })).rejects.toThrow('Bucket quota')
    await expect(updateBucketSettings({ baseURL, bucketID, quotaBytes })).rejects.toThrow('Bucket quota')
  }
  expect(fetch).not.toHaveBeenCalled()
})

it('rejects missing or unsupported layouts instead of guessing the Bucket layout', async () => {
  for (const invalid of [undefined, null, '', 0, false, {}, [], 'flat', 'hybrid-v1', '   ']) {
    expect(() => normalizeUnixFSLayout(invalid)).toThrow('unsupported UnixFS layout')
  }
  vi.stubGlobal('fetch', vi.fn(async () => jsonResponse({ buckets: [{ id: 'bkt_write' }] })))
  await expect(fetchBuckets(access)).rejects.toThrow('unsupported UnixFS layout')
})

it('requires current account fields and the admin users envelope', async () => {
  const user = { tenant_id: 'tenant', principal_id: 'principal', email: 'test@example.com', username: 'test' }
  vi.stubGlobal('fetch', vi.fn()
    .mockResolvedValueOnce(jsonResponse({ user: { ...user, user_id: 'u', system_role: 'user' } }))
    .mockResolvedValueOnce(jsonResponse({ user: { ...user, id: 'u' } }))
    .mockResolvedValueOnce(jsonResponse([])))
  await expect(fetchAccountProfile(access)).rejects.toThrow('incomplete account')
  await expect(fetchAccountProfile(access)).rejects.toThrow('incomplete account')
  await expect(fetchAdminUsers(access)).rejects.toThrow('invalid user list')
})

describe('managed typed UnixFS orchestration', () => {
  it.each([unixFSLayoutFlatV1, unixFSLayoutRootedV1])('rejects implicit type changes before submitting a %s delta', async (layout) => {
    const gateway = installAuthenticationGateway(), payloadCID = await gateway.put(new Uint8Array([1]))
    const options = { ...access, layout, writer: gateway.writer, verifyExistingContent: verify, verifyExistingResolve: verify }
    const put = path => ({ id: path, path, kind: 'put-file', payloadCID })
    const first = await materializeUnixFSWriteIntents({ ...options, intents: [put('folder/keep'), put('file')] })
    gateway.requests.length = 0
    for (const intent of [
      put('folder'), put('file/child'),
      { id: 'duplicate', kind: 'create-directory', path: 'folder' },
      { id: 'collision', kind: 'create-directory', path: 'file' },
      { id: 'missing', kind: 'delete-path', path: 'gone' },
      { id: 'wrong-kind', kind: 'delete-path', path: 'folder', expectedKind: 'file' }
    ]) {
      const pending = materializeUnixFSWriteIntents({ ...options, root: first.newRoot, intents: [intent] })
      await expect(pending).rejects.toBeInstanceOf(UnixFSWriteConflict)
      await expect(pending).rejects.toMatchObject({ intentID: intent.id })
    }
    expect(gateway.requests.some(({ url }) => url.pathname.endsWith('/authentication/update-batches'))).toBe(false)
    const next = await materializeUnixFSWriteIntents({ ...options, root: first.newRoot, intents: [
      { id: 'remove', kind: 'delete-path', path: 'folder', expectedKind: 'directory' }, put('folder')
    ] })
    expect((await readContent({ ...access, layout, root: next.newRoot, path: 'folder' })).bytes).toEqual(new Uint8Array([1]))
  })

  it.each([unixFSLayoutFlatV1, unixFSLayoutRootedV1])('batches and deduplicates directory manifests before submitting a %s delta', async (layout) => {
    const gateway = installAuthenticationGateway(), raw = await gateway.put(new Uint8Array([1]))
    const casRequests = () => gateway.requests.filter(({ url, options }) => options.method === 'POST' && /\/cas(?:\/batch)?$/.test(url.pathname))
    const result = await materializeUnixFSWriteIntents({
      ...access, layout, writer: gateway.writer,
      intents: Array.from({ length: 60 }, (_, index) => ({
        id: `file-${index}`, kind: 'put-file', path: `folder-${index}/file.txt`, payloadCID: raw
      }))
    })
    expect(casRequests()).toHaveLength(1)
    expect(casRequests()[0].url.pathname).toBe('/api/v1/buckets/bkt_write/cas/batch')
    const batch = JSON.parse(casRequests()[0].options.body)
    expect(batch.blocks).toHaveLength(2)
    expect(batch.blocks.every(({ codec }) => codec === maltManifestCodecV2)).toBe(true)
    expect(gateway.blocks.size).toBe(3) // One file body and two distinct manifests.
    expect(gateway.requests.filter(({ options }) => options.method === 'POST').map(({ url }) => url.pathname))
      .toEqual(['/api/v1/buckets/bkt_write/cas/batch', '/api/v1/buckets/bkt_write/authentication/update-batches'])
    for (const { options } of gateway.requests.filter(({ options }) => options.method === 'POST')) {
      expect(new Headers(options.headers).get('X-Malt-Bucket-Layout')).toBe(layout)
    }
    expect(result.response.receipt).toMatchObject({ transaction_id: result.transactionID, root: result.newRoot })
    expect(gateway.writer.validateAuthenticationReceipt).toHaveBeenCalledOnce()
    expect((await readContent({ ...access, layout, root: result.newRoot, path: 'folder-59/file.txt' })).bytes).toEqual(new Uint8Array([1]))
  })

  it.each(['storage failure', 'wrong CID'])('does not submit a root after a manifest batch %s', async (failure) => {
    const gateway = installAuthenticationGateway(), raw = await gateway.put(new Uint8Array([1]))
    const send = globalThis.fetch, requests = []
    vi.stubGlobal('fetch', vi.fn(async (input, options) => {
      requests.push(new URL(input).pathname)
      if (new URL(input).pathname.endsWith('/cas/batch')) {
        if (failure === 'storage failure') return jsonResponse({ message: 'Storage unavailable' }, 503)
        const batch = JSON.parse(options.body)
        return jsonResponse({ profile: batch.profile, results: batch.blocks.map(() => ({ cid: raw, status: 'stored' })) }, 201)
      }
      return send(input, options)
    }))
    await expect(materializeUnixFSWriteIntents({
      ...access, writer: gateway.writer,
      intents: [{ id: 'file', kind: 'put-file', path: 'folder/file.txt', payloadCID: raw }]
    })).rejects.toThrow(failure === 'storage failure' ? 'Storage unavailable' : 'expected')
    expect(requests.some((path) => path.endsWith('/authentication/update-batches'))).toBe(false)
  })

  it('does not upload manifests for an unchanged tree', async () => {
    const gateway = installAuthenticationGateway(), writerSession = {}, raw = await gateway.put(new Uint8Array([1]))
    const options = { ...access, writer: gateway.writer, writerSession, verifyExistingContent: verify,
      intents: [{ id: 'file', kind: 'put-file', path: 'folder/file.txt', payloadCID: raw }] }
    const first = await materializeUnixFSWriteIntents(options)
    gateway.requests.length = 0
    const second = await materializeUnixFSWriteIntents({ ...options, root: first.newRoot })
    expect(second.newRoot).toBe(first.newRoot)
    expect(gateway.requests.filter(({ options }) => options.method === 'POST')).toHaveLength(0)
  })

  function submitDirectory(intercept, signal) {
    const gateway = installAuthenticationGateway(), send = globalThis.fetch
    const submissions = []
    vi.stubGlobal('fetch', async (input, options) => {
      if (!new URL(input).pathname.endsWith('/authentication/update-batches')) return send(input, options)
      submissions.push(options.body)
      return intercept(submissions.length, () => send(input, options), options.signal)
    })
    const pending = materializeUnixFSWriteIntents({
      ...access, writer: gateway.writer, signal,
      intents: [{ id: 'dir', kind: 'create-directory', path: 'folder' }]
    })
    return { gateway, submissions, pending }
  }

  it.each([true, false])('bounds stalled small updates and preserves the transaction (recovery: %s)', async recover => {
    const timers = vi.spyOn(AbortSignal, 'timeout').mockImplementation(() => new AbortController().signal)
    const stalled = new AbortController()
    timers.mockReturnValueOnce(stalled.signal)
    const second = new AbortController()
    timers.mockReturnValueOnce(second.signal)
    try {
      const { submissions, pending } = submitDirectory(async (attempt, send, signal) => {
        if (attempt === 2 && recover) return send()
        const active = attempt === 1 ? stalled : second
        active.abort(new DOMException('Timed out', 'TimeoutError'))
        signal.throwIfAborted()
      }, new AbortController().signal)
      if (recover) await expect(pending).resolves.toHaveProperty('newRoot')
      else await expect(pending).rejects.toThrow('Save not confirmed')
      expect(timers.mock.calls).toEqual([[6000], [15000]])
      expect(submissions).toHaveLength(2)
      expect(submissions[1]).toBe(submissions[0])
    } finally {
      timers.mockRestore()
    }
  })

  it.each(['lost response', 408, 502, 503, 504])('retries the exact delta once after %s', async failure => {
    const { gateway, submissions, pending } = submitDirectory(async (attempt, send) => {
      if (attempt > 1) return send()
      if (failure === 'lost response') {
        await send() // The Gateway persisted the update before the connection failed.
        throw new TypeError('Failed to fetch')
      }
      return jsonResponse({ message: 'Temporary failure' }, failure)
    })
    const result = await pending
    expect(submissions).toHaveLength(2)
    expect(submissions[1]).toBe(submissions[0])
    const { delta, r1 } = JSON.parse(submissions[0])
    expect(result.response.receipt).toMatchObject({ transaction_id: delta.transaction_id, root: r1, digest: delta.digest })
    expect(gateway.writer.validateAuthenticationBatch).toHaveBeenCalledOnce()
    expect(gateway.writer.validateAuthenticationReceipt).toHaveBeenCalledOnce()
    expect(gateway.requests.filter(({ url }) => url.pathname.endsWith('/cas/batch'))).toHaveLength(1)
  })

  it('reports persistent Gateway failure after a single delta retry', async () => {
    const { submissions, pending } = submitDirectory((attempt, send) =>
      attempt <= 2 ? jsonResponse({ message: 'Gateway unavailable' }, 503) : send())
    await expect(pending).rejects.toThrow('Gateway unavailable')
    expect(submissions).toHaveLength(2)
  })

  it.each([400, 409, 413, 429])('does not retry a rejected delta (%s)', async status => {
    const { submissions, pending } = submitDirectory(() => jsonResponse({ message: 'Rejected' }, status))
    await expect(pending).rejects.toThrow('Rejected')
    expect(submissions).toHaveLength(1)
  })

  it('does not retry a delta if the caller cancels the request', async () => {
    const controller = new AbortController()
    const { submissions, pending } = submitDirectory(() => {
      controller.abort()
      throw new DOMException('Cancelled', 'AbortError')
    }, controller.signal)
    await expect(pending).rejects.toMatchObject({ name: 'AbortError' })
    expect(submissions).toHaveLength(1)
  })

  it('rejects a mismatched receipt without resubmitting the delta', async () => {
    const { gateway, submissions, pending } = submitDirectory(async (_, send) => {
      const receipt = await (await send()).json()
      return jsonResponse({ ...receipt, transaction_id: 'wrong-transaction' }, 201)
    })
    await expect(pending).rejects.toThrow('receipt')
    expect(gateway.writer.validateAuthenticationReceipt).toHaveBeenCalledOnce()
    expect(submissions).toHaveLength(1)
  })

  it.each([unixFSLayoutFlatV1, unixFSLayoutRootedV1])('uses the loaded %s parent bindings during edits', async layout => {
    const gateway = installAuthenticationGateway(), writerSession = {}
    const contentCache = createVerifiedContentCache({ resolveBinding: q => resolveWriterBinding(writerSession, q) })
    const options = { ...access, layout, writer: gateway.writer, writerSession, contentCache, verifyExistingContent: verify }
    const payloadCID = await gateway.put(new Uint8Array([1]))
    const put = path => ({ id: path, kind: 'put-file', path, payloadCID })
    const first = await materializeUnixFSWriteIntents({ ...options, intents: [put('docs/original')] })
    gateway.requests.length = 0
    const paths = []
    await materializeUnixFSWriteIntents({
      ...options, root: first.newRoot, intents: [put('docs/new')],
      verifyExistingContent: (path, payload) => contentCache.verify({ root: first.newRoot, path, layout, payload },
        (candidate, local) => {
          expect(local).toMatchObject({ root: first.newRoot, path, layout, payload: candidate.payload })
          paths.push(path)
          return { valid: true, payloadBound: true }
        })
    })
    expect(paths).toEqual(['', 'docs'])
    expect(gateway.requests.filter(({ url }) => isSnapshotRequest(url))).toHaveLength(0)
  })

  it.each([unixFSLayoutFlatV1, unixFSLayoutRootedV1])('batches ready intents and preserves incremental %s updates', async (layout) => {
    const gateway = installAuthenticationGateway(), writerSession = {}, raw = await gateway.put(new Uint8Array([1])), replacement = await gateway.put(new Uint8Array([2]))
    const options = { ...access, layout, writer: gateway.writer, writerSession, verifyExistingContent: verify, verifyExistingResolve: verify }
    const first = await materializeUnixFSWriteIntents({ ...options, intents: [
      { id: 'one', kind: 'put-file', path: 'keep/file', payloadCID: raw },
      { id: 'two', kind: 'put-file', path: 'edit/file', payloadCID: raw }
    ] })
    expect(first.writes.map((w) => w.transactionID)).toEqual([first.transactionID, first.transactionID])
    const batchCount = () => gateway.requests.filter(({ url }) => url.pathname.endsWith('/authentication/update-batches')).length
    expect(batchCount()).toBe(1)
    gateway.requests.length = 0; verify.mockClear()
    const next = await materializeUnixFSWriteIntents({ ...options, root: first.newRoot, intents: [{ id: 'three', kind: 'put-file', path: 'edit/new', payloadCID: replacement }] })
    expect(batchCount()).toBe(1)
    const bodyJSON = gateway.requests.find(({ url }) => url.pathname.endsWith('/authentication/update-batches')).options.body
    const wire = JSON.parse(bodyJSON)
    expect(Object.keys(wire)).toEqual(['r0', 'r1', 'delta'])
    expect(wire.r0).toBe(first.newRoot)
    expect(wire.r1).toBe(next.newRoot)
    expect(wire.delta.digest).toMatch(/^[0-9a-f]{64}$/)
    expect(bodyJSON).not.toMatch(/"(candidates|nodes|state|cells)":/)
    expect(bodyJSON).not.toContain(btoa('keep/file'))
    expect(wire.delta.updates.some(u => u.delta.changes.some(c => c.before && c.after))).toBe(true)
    expect(verify).toHaveBeenCalled()
    const readPaths = gateway.requests.filter(({ url }) => isSnapshotRequest(url)).map(({ url }) => url.pathname)
    if (layout !== unixFSLayoutRootedV1) expect(readPaths.some((path) => path.includes('/keep'))).toBe(false)
    const entries = authenticationDirectoryEntries(gateway.candidates.get(next.newRoot))
    if (layout !== unixFSLayoutRootedV1) expect(entries.get('keep/file').cid).toBe(raw)
    const body = await readContent({ ...access, layout, root: next.newRoot, path: 'edit/new' })
    expect(body.bytes).toEqual(new Uint8Array([2]))
    const deletes = await materializeUnixFSWriteIntents({ ...options, root: next.newRoot, intents: [{ id: 'delete', kind: 'delete-path', path: 'edit', expectedKind: 'directory' }] })
    await expect(readContent({ ...access, layout, root: deletes.newRoot, path: 'edit/new' })).rejects.toThrow('requires local proof verification')
    expect((await readContent({ ...access, layout, root: deletes.newRoot, path: 'keep/file' })).bytes).toEqual(new Uint8Array([1]))
  })
  it('rejects unsupported layouts before uploading any immutable payloads', async () => {
    const gateway = installAuthenticationGateway()
    const file = { arrayBuffer: vi.fn(async () => new Uint8Array([2]).buffer) }
    await expect(uploadUnixFSFiles({ ...access, layout: 'hybrid-v1', writer: gateway.writer,
      files: [{ path: 'new', file }] })).rejects.toThrow('unsupported UnixFS layout')
    expect(file.arrayBuffer).not.toHaveBeenCalled()
    expect(gateway.requests).toHaveLength(0)
  })
  it('uploads one dropped file batch while existing directory verification is pending', async () => {
    const gateway = installAuthenticationGateway(), raw = await gateway.put(new Uint8Array([1]))
    const first = await materializeUnixFSWriteIntents({ ...access, writer: gateway.writer, intents: [{ id: 'one', kind: 'put-file', path: 'old', payloadCID: raw }] })
    let release, started
    const entered = new Promise((resolve) => { started = resolve }), gate = new Promise((resolve) => { release = resolve })
    gateway.requests.length = 0
    const upload = uploadUnixFSFiles({ ...access, root: first.newRoot, writer: gateway.writer,
      verifyExistingContent: async () => { started(); await gate }, verifyExistingResolve: verify,
      files: [{ path: 'new', file: { arrayBuffer: async () => new Uint8Array([2]).buffer } }, { path: 'second', file: { arrayBuffer: async () => new Uint8Array([3]).buffer } }] })
    await entered
    await vi.waitFor(() => expect(gateway.requests.some(({ url }) => url.pathname.endsWith('/cas/batch'))).toBe(true))
    expect(gateway.requests.some(({ url }) => url.pathname.endsWith('/authentication/update-batches'))).toBe(false)
    release()
    const result = await upload
    expect(result.transactionID).toBeTruthy(); expect(result.writes[0].transactionID).toBe(result.transactionID)
  })
  it.each([unixFSLayoutFlatV1, unixFSLayoutRootedV1])('stages verified %s deltas and keeps the current Writer on rejection', async (layout) => {
    const gateway = installAuthenticationGateway(), { writer } = gateway
    const oldCID = await gateway.put(new Uint8Array([1])), nextCID = await gateway.put(new Uint8Array([2]))
    const put = (path, payloadCID) => ({ id: path, path, payloadCID, kind: 'put-file' })
    const accessWriter = { ...access, layout, writer, writerSession: {}, verifyExistingContent: verify }
    const first = await materializeUnixFSWriteIntents({ ...accessWriter, intents: [put('edit/file', oldCID), put('keep/other', oldCID)] })
    const next = await materializeUnixFSWriteIntents({ ...accessWriter, root: first.newRoot, intents: [put('edit/file', nextCID)] })
    const batch = gateway.requests.filter(({ url }) => url.pathname.endsWith('/authentication/update-batches')).at(-1)
    const updates = JSON.parse(batch.options.body).delta.updates
    await writer.closeAuthentication('kzg')
    const writerSession = {}
    const load = (root, options) => preloadUnixFSWriterSession({ ...access, layout, writer, writerSession, root, ...options })
    await load(first.newRoot)
    const previous = writerSession.objects, handles = [...writer.handles.keys()]
    const initialCount = layout === unixFSLayoutRootedV1 ? 3 : 1
    expect(previous.size).toBe(initialCount)
    expect(writer.importAuthentication).not.toHaveBeenCalled()
    expect(writer.prepareAuthentication).not.toHaveBeenCalled()
    const reads = []
    let bad = 'wrong-base'
    vi.stubGlobal('fetch', vi.fn(async input => {
      const url = new URL(input)
      const update = structuredClone(updates.find(u => u.r1 === url.pathname.split('/').at(-1)))
      expect(url.searchParams.get('base')).toBe(update.r0)
      reads.push(update.r1)
      if (bad === 'wrong-base') update.r0 = typedRoot()
      if (bad === 'wrong-entry' && update.r1 === updates[0].r1) update.delta.changes[0].after = oldCID
      return jsonResponse(update)
    }))
    await expect(load(next.newRoot, { bucketID: 'bkt_other' })).rejects.toThrow('another Bucket')
    expect(reads).toHaveLength(0)
    await expect(load(next.newRoot)).rejects.toThrow('unexpected directory delta base')
    bad = 'wrong-entry'
    await expect(load(next.newRoot)).rejects.toThrow('changed selected Root')
    bad = ''
    const controller = new AbortController()
    await expect(load(next.newRoot, { signal: controller.signal, onPhase: phase => {
      if (phase.phase === 'root-state-ready') controller.abort()
    } })).rejects.toMatchObject({ name: 'AbortError' })
    expect(writerSession.root).toBe(first.newRoot)
    expect(writerSession.objects).toBe(previous)
    expect([...writer.handles.keys()]).toEqual(handles)

    reads.length = 0
    writer.applyAuthentication.mockClear()
    await load(next.newRoot)
    expect(reads).toEqual(updates.map(update => update.r1).reverse())
    expect(writer.applyAuthentication).toHaveBeenCalledTimes(updates.length)
    expect(writerSession.root).toBe(next.newRoot)
    expect(writer.handles.size).toBe(initialCount)
    if (layout === unixFSLayoutRootedV1) {
      const keep = authenticationDirectoryEntries(previous.get(first.newRoot).candidate).get('keep').cid
      expect(writerSession.objects.get(keep).handle).toBe(previous.get(keep).handle)
    }
  })

  it('loads only affected Rooted directories after a lazy cold start and snapshot restore', async () => {
    const gateway = installAuthenticationGateway(), { writer, requests } = gateway
    const payloadCID = await gateway.put(new Uint8Array([1]))
    const put = path => ({ id: path, path, payloadCID, kind: 'put-file' })
    const layout = unixFSLayoutRootedV1
    const first = await materializeUnixFSWriteIntents({ ...access, layout, writer, intents: [put('edit/file'), put('keep/other')] })
    const root = first.newRoot
    const writerSession = {}
    const options = { ...access, layout, writer, writerSession, root, lazy: true }
    requests.length = 0
    await preloadUnixFSWriterSession(options)
    expect(requests).toHaveLength(1)
    expect([...writerSession.objects.keys()]).toEqual([root])
    const entries = authenticationDirectoryEntries(writerSession.objects.get(root).candidate)
    const secret = new Uint8Array(32).fill(7)
    const snapshot = await snapshotUnixFSWriterSession({ writerSession, secret })
    await restoreUnixFSWriterSession({ ...options, secret, snapshot, candidateURL: () => requests[0].url.toString() })
    const verifyResolve = vi.fn()
    const next = await materializeUnixFSWriteIntents({ ...options, intents: [put('edit/new')],
      verifyExistingContent: verify, verifyExistingResolve: verifyResolve })
    expect(verifyResolve).not.toHaveBeenCalled()
    expect(verify.mock.calls.map(([path]) => path)).toEqual(['', 'edit'])
    const fetched = requests.filter(({ url }) => url.pathname.includes('/authentication/updates/'))
    expect(fetched.map(({ url }) => url.pathname.split('/').at(-1))).toEqual([root, entries.get('edit').cid])
    expect(writerSession.objects.has(entries.get('keep').cid)).toBe(false)
    const kept = await readContent({ ...access, layout, root: next.newRoot, path: 'keep/other' })
    expect(kept.bytes).toEqual(new Uint8Array([1]))
  })

  it('recomputes the selected Root from a cold response if the previous base is unavailable', async () => {
    const gateway = installAuthenticationGateway(), { writer } = gateway
    const payloadCID = await gateway.put(new Uint8Array([1]))
    const put = path => ({ id: path, path, payloadCID, kind: 'put-file' })
    const first = await materializeUnixFSWriteIntents({ ...access, writer, intents: [put('old')] })
    const next = await materializeUnixFSWriteIntents({ ...access, writer, intents: [put('new')] })
    const options = { ...access, writer, writerSession: {} }
    await preloadUnixFSWriterSession({ ...options, root: first.newRoot })
    const get = globalThis.fetch
    vi.stubGlobal('fetch', vi.fn(async (url, init) => new URL(url).searchParams.has('base')
      ? jsonResponse({ message: 'no such base' }, 404) : get(url, init)))
    await preloadUnixFSWriterSession({ ...options, root: next.newRoot })
    expect(fetch).toHaveBeenCalledTimes(2)
    expect(options.writerSession.root).toBe(next.newRoot)
    expect(writer.handles.size).toBe(1)
    expect(writer.importAuthentication).not.toHaveBeenCalled()
  })

  it('reuses a verified writer session and rejects manifest/candidate disagreement', async () => {
    const gateway = installAuthenticationGateway(), raw = await gateway.put(new Uint8Array([1]))
    const first = await materializeUnixFSWriteIntents({ ...access, writer: gateway.writer, intents: [{ id: 'one', kind: 'put-file', path: 'f', payloadCID: raw }] })
    const writerSession = {}
    await preloadUnixFSWriterSession({ ...access, root: first.newRoot, writer: gateway.writer, writerSession })
    const fetched = gateway.requests.length
    await preloadUnixFSWriterSession({ ...access, root: first.newRoot, writer: gateway.writer, writerSession })
    expect(gateway.requests.length).toBe(fetched)
    const candidate = writerSession.objects.get(first.newRoot).candidate
    candidate.state.entries = candidate.state.entries.filter((e) => e.label === 'QHBheWxvYWQ=')
    await expect(materializeUnixFSWriteIntents({ ...access, root: first.newRoot, writer: gateway.writer, writerSession, verifyExistingContent: verify,
      intents: [{ id: 'two', kind: 'put-file', path: 'new', payloadCID: raw }] })).rejects.toThrow('omitted UnixFS entry')
  })
  it('uses parent manifest types and refuses traversal through a file', async () => {
    const gateway = installAuthenticationGateway(), raw = await gateway.put(new Uint8Array([1]))
    const first = await materializeUnixFSWriteIntents({ ...access, writer: gateway.writer, intents: [{ id: 'one', kind: 'put-file', path: 'file', payloadCID: raw }] })
    const options = { ...access, root: first.newRoot, verifyDirectory: verify }
    await expect(resolveUnixFSPathType({ ...options, path: 'file' })).resolves.toBe('file')
    await expect(resolveUnixFSPathType({ ...options, path: 'file/nested' })).rejects.toThrow('cannot traverse through file')
    expect(verify).toHaveBeenCalledTimes(2)
  })
  it.each([unixFSLayoutFlatV1, unixFSLayoutRootedV1])('preserves %s while resolving nested path types', async (layout) => {
    const gateway = installAuthenticationGateway(), raw = await gateway.put(new Uint8Array([1]))
    const first = await materializeUnixFSWriteIntents({ ...access, layout, writer: gateway.writer,
      intents: [{ id: 'nested', kind: 'put-file', path: 'a/b/file', payloadCID: raw }] })
    const verifyDirectory = vi.fn(async () => {})
    await expect(resolveUnixFSPathType({ ...access, layout, root: first.newRoot, path: 'a/b/file', verifyDirectory })).resolves.toBe('file')
    expect(verifyDirectory.mock.calls.map(([path]) => path)).toEqual(['', 'a', 'a/b'])
  })
  it('retries a rate-limited snapshot GET with the same root, selectors and request options', async () => {
    const gateway = installAuthenticationGateway(), bytes = new Uint8Array([7]), raw = await gateway.put(bytes)
    const path = 'data/tasks/a.json'
    const { newRoot } = await materializeUnixFSWriteIntents({ ...access, writer: gateway.writer,
      intents: [{ id: 'one', kind: 'put-file', path, payloadCID: raw }] })
    const send = vi.mocked(globalThis.fetch).mockClear().mockResolvedValueOnce(new Response('Slow down', { status: 429 }))
    vi.useFakeTimers()
    try {
      const pending = readContent({ ...access, root: newRoot, path })
      await vi.advanceTimersByTimeAsync(999)
      expect(send).toHaveBeenCalledOnce()
      await vi.advanceTimersByTimeAsync(251)
      expect((await pending).bytes).toEqual(bytes)
      const [first, retry] = send.mock.calls
      expect(isSnapshotRequest(first[0])).toBe(true)
      expect(first[1]).toMatchObject({ method: 'GET', credentials: 'include', cache: 'default' })
      expect(retry).toEqual(first)
    } finally {
      vi.useRealTimers()
    }
  })
  it('cancels a rate-limited snapshot read when the user leaves the Bucket', async () => {
    const send = vi.fn(async () => new Response('Slow down', { status: 429 }))
    vi.stubGlobal('fetch', send)
    const controller = new AbortController(), reason = new Error('Left Bucket')
    vi.useFakeTimers()
    try {
      const pending = readContent({ ...access, root: typedRoot(), path: 'app.json', signal: controller.signal })
      await vi.advanceTimersByTimeAsync(0)
      controller.abort(reason)
      await expect(pending).rejects.toBe(reason)
      await vi.runAllTimersAsync()
      expect(send).toHaveBeenCalledOnce()
    } finally {
      vi.useRealTimers()
    }
  })
  it('routes immutable snapshots with exact selectors and omits credentials from CAS reads', async () => {
    const gateway = installAuthenticationGateway(), bytes = new TextEncoder().encode('0123456789'), raw = await gateway.put(bytes)
    const first = await materializeUnixFSWriteIntents({ ...access, writer: gateway.writer, intents: [{ id: 'one', kind: 'put-file', path: 'a/file', payloadCID: raw }] })
    gateway.requests.length = 0
    const content = await readContent({ ...access, root: first.newRoot, path: 'a/file', range: 'bytes=2-5' })
    expect(content.body).toBe('2345'); expect(content.contentRange).toBe('bytes 2-5/10')
    const snapshots = gateway.requests.filter(({ url }) => isSnapshotRequest(url))
    expect(snapshots).toHaveLength(1)
    expect(snapshots[0].options).toMatchObject({ method: 'GET', cache: 'default' }); expect(snapshots[0].options.body).toBeUndefined()
    expect(snapshotRequest(snapshots[0].url).steps).toEqual([Buffer.from('a/file').toString('base64')])
    const cas = gateway.requests.find(({ url }) => url.pathname.endsWith(`/cas/${raw}`))
    expect(cas.url.pathname).toBe(`/api/v1/cas/${raw}`); expect(cas.options.credentials).toBe('omit')
    expect(cas.options.headers?.Authorization).toBeUndefined()
    const cache = createVerifiedContentCache({ version: 'typed-test' })
    const request = { ...access, root: first.newRoot, path: 'a/file', contentCache: cache }
    const one = await readContent(request)
    await cache.verify({ root: request.root, path: request.path, payload: one }, async () => ({ valid: true, payloadBound: true }))
    const reads = gateway.requests.length
    await readContent({ ...request, layout: unixFSLayoutFlatV1 })
    expect(gateway.requests.length).toBe(reads)
  })
})
