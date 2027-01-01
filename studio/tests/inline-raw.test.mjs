import { afterEach, expect, it, vi } from 'vitest'
import { CID } from 'multiformats/cid'
import { identity } from 'multiformats/hashes/identity'
import { canInlineRaw, inlineRawBytes, inlineRawTarget } from '../src/lib/inline-raw.mjs'
import { fetchBuckets, materializeUnixFSWriteIntents, readContent, uploadUnixFSPayloads } from '../src/lib/malt-client.mjs'
import { readAuthenticatedContent, verifyAuthenticatedContent } from '../src/lib/authenticated-unixfs.mjs'
import { createAppGraph, verifyGraph } from '../src/apps/graph.mjs'
import { authenticationWriter, candidateShape, encode, decode, label, typedRoot, rawCID } from './helpers/authentication.mjs'
import { installAuthenticationGateway, jsonResponse } from './helpers/gateway.mjs'

const access = { baseURL: 'https://studio.example/api', bucketID: 'selected', apiKey: '' }
afterEach(() => vi.unstubAllGlobals())

it('opts in only for explicitly supported unencrypted Buckets', async () => {
  const common = { tenant_id: 'org', name: 'Demo', state: 'active', role: 'writer', layout: 'rooted-v1' }
  const buckets = [
    { id: 'default' }, { id: 'encrypted', inline_raw: true, encryption: 'e2ee' },
    { id: 'not-a-boolean', inline_raw: 'true' }, { id: 'selected', inline_raw: true }
  ].map(value => ({ ...common, ...value }))
  vi.stubGlobal('fetch', vi.fn(async () => jsonResponse({ buckets })))
  const result = await fetchBuckets(access)
  expect(result.map(b => canInlineRaw(b, b.id))).toEqual([false, false, false, true])
  expect(canInlineRaw(result[3], 'elsewhere')).toBe(false)
  expect(inlineRawTarget(Uint8Array.of(0, 1, 2), true)).toBe('bafkqaayaaeba')
  expect(inlineRawBytes(typedRoot())).toBeUndefined()
  const over = CID.createV1(0x55, identity.digest(new Uint8Array(65))).toString()
  expect(() => inlineRawBytes(over)).toThrow('Invalid inline')
})

it.each(['flat-v1', 'rooted-v1'])('preserves file order in mixed %s writes and skips CAS for identity bytes', async layout => {
  const { writer, blocks, requests } = installAuthenticationGateway()
  const sizes = [65, 0, 67, 64]
  const files = sizes.map(size => ({ path: 'dir/file' + size, file: new Blob([new Uint8Array(size)]) }))
  const options = { ...access, layout, inlineRaw: true }
  const uploaded = await uploadUnixFSPayloads({ ...options, files })
  expect(uploaded.map(x => x.path)).toEqual(files.map(x => x.path))
  expect(uploaded[1].payloadCID).toBe('bafkqaaa')
  expect(blocks.size).toBe(2)
  const intents = uploaded.map(file => ({ ...file, kind: 'put-file', id: file.path }))
  await expect(materializeUnixFSWriteIntents({ ...access, writer, layout, intents })).rejects.toThrow('does not support')
  const { newRoot } = await materializeUnixFSWriteIntents({ ...options, writer, intents })
  requests.length = 0
  for (const size of [0, 64]) {
    const { bytes } = await readContent({ ...access, layout, root: newRoot, path: 'dir/file' + size })
    expect(bytes).toEqual(new Uint8Array(size))
  }
  expect(requests.some(r => r.url.pathname.includes('/cas/'))).toBe(false)
  const ordinary = await uploadUnixFSPayloads({ ...access, layout, files: [files[1]] })
  expect(ordinary[0].payloadCID).toBe(await rawCID(new Uint8Array()))
})

it('requires the original selected query and binds display bytes even without CAS evidence', async () => {
  const root = typedRoot(), path = 'record.json'
  const get = vi.fn()
  const query = async q => ({ profile: q.profile, resolved: 'bafkqaayaaeba', selection: q })
  const provider = { authentication: async json => {
    const { request, result } = JSON.parse(json)
    return JSON.stringify({ profile: request.profile, valid: JSON.stringify(request) === JSON.stringify(result.selection) })
  } }
  const payload = await readAuthenticatedContent({ root, path, query, get, range: 'bytes=1-2' })
  const verify = { expectedRoot: root, expectedPath: path, provider, payload }
  expect(payload.bytes).toEqual(Uint8Array.of(1, 2))
  expect(get).not.toHaveBeenCalled()
  await expect(verifyAuthenticatedContent(verify)).resolves.toMatchObject({ payloadBound: true })
  await expect(verifyAuthenticatedContent({ ...verify, expectedPath: 'wrong' })).rejects.toThrow()
  payload.bytes[0] ^= 1
  await expect(verifyAuthenticatedContent(verify)).rejects.toThrow('display bytes')
  const list = typedRoot(1, 1, 0, 2)
  const indexed = await readAuthenticatedContent({ root: list, path: '12345678', query, get })
  await expect(verifyAuthenticatedContent({
    expectedRoot: list, expectedPath: '12345678', provider, payload: indexed
  })).rejects.toThrow('direct Map')
  const nested = parent => readAuthenticatedContent({
    root, path: 'dir/12345678', layout: 'rooted-v1', get,
    query: async q => ({ ...await query(q), traversal: { results: [
      { present: true, target: { '/': parent } }, { present: true, target: { '/': 'bafkqaayaaeba' } }
    ] } })
  })
  const check = async parent => verifyAuthenticatedContent({
    expectedRoot: root, expectedPath: 'dir/12345678', layout: 'rooted-v1', provider, payload: await nested(parent)
  })
  await expect(check(list)).rejects.toThrow('direct Map')
  await expect(check(root)).resolves.toMatchObject({ payloadBound: true })
  const projected = async q => ({ resolved: q.steps.length === 1 ? root : 'bafkqaaa' })
  await expect(readAuthenticatedContent({ root, path, query: projected, get })).rejects.toThrow('direct Map')
})

it('reconstructs the app graph from verified Map entries without persisting duplicate blocks', async () => {
  const reader = () => ({ ...authenticationWriter(), terminate() {} })
  const target = 'bafkqaayaaeba'
  async function fixture(name) {
    const state = candidateShape('', [{ label: label(name), target }]).state
    const { root } = decode(await reader().prepareAuthentication('kzg', encode(state)))
    return { root, layout: 'flat-v1', sets: { [root]: state }, blocks: {} }
  }
  const path = 'data/item.json'
  const source = await fixture(path)
  const request = { root: source.root, layout: source.layout, path }
  const cache = createAppGraph({ storage: { available: false }, fetchGraph: async () => source, createReader: reader })
  const graph = await cache.load(request, request)
  const get = vi.fn()
  const payload = await readAuthenticatedContent({ ...request, local: graph.resolve(request), get })
  expect(payload.bytes).toEqual(Uint8Array.of(0, 1, 2))
  expect(graph.blocks.size).toBe(0)
  cache.accept(request, { ...request, objects: graph.objects }, get)
  expect(get).not.toHaveBeenCalled()
  expect(cache.get(request).resolve(request).payload).toBe(target)
  const duplicate = { ...source, blocks: { [target]: 'AAEC' } }
  await expect(verifyGraph(duplicate, request, reader)).rejects.toThrow('Unlinked snapshot block')
  const reserved = await fixture('@payload')
  await expect(verifyGraph(reserved, reserved, reader)).rejects.toThrow('directory payload')
})
