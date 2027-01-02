// @vitest-environment node
import { afterEach, expect, it, vi } from 'vitest'
import { authenticationWriter, receiptShape } from './helpers/authentication.mjs'
import { signPush } from '../src/lib/commit-signing.mjs'
import { createBucketScope, pushBucketRoot, unixFSLayoutFlatV1 } from '../src/lib/malt-client.mjs'
import { createPublication } from '../src/workspace/publication.js'
import { createUploads } from '../src/workspace/uploads.js'

afterEach(() => vi.unstubAllGlobals())

it.each(['conflict', 'wrong id', 'wrong revision', 'wrong root', 'wrong cursor'])('binds the transaction decision to the local signature (%s)', async mode => {
  const keys = await crypto.subtle.generateKey('Ed25519', true, ['sign', 'verify'])
  const root = 'bafkqaaa'
  const update = { r0: root, r1: root, delta: { transaction_id: 'tx' } }
  vi.stubGlobal('fetch', vi.fn(async (_, options) => {
    const { id } = JSON.parse(options.body).push.signed_commit
    const receipt = { transaction_id: 'tx', root, base: root }
    const head = { bucket_id: 'bk', name: 'main', kind: 'main', state: 'open', revision: 1, root, commit_id: 'other' }
    const branch = { ...head, name: 'conflicts/alice/test', kind: 'conflict', commit_id: id }
    if (mode === 'conflict') return Response.json({ status: 'branched', commit_id: id, refs_revision: 3,
      receipt, head, branch, merge_base: '', conflicts: [{ coordinate: '@head-advanced' }] }, { status: 409 })
    if (mode === 'wrong root') receipt.root = 'wrong'
    return Response.json({ status: 'fast_forward', commit_id: mode === 'wrong id' ? 'other' : id,
      refs_revision: mode === 'wrong cursor' ? -1 : 3, revision: mode === 'wrong revision' ? 2 : 1,
      updated_at: new Date().toISOString(), receipt }, { status: 201 })
  }))
  const result = pushBucketRoot({ baseURL: 'https://example.org/api', bucketID: 'bk', transaction: { update },
    transactionAuthor: 'alice', mergePolicy: 'preserve', candidateRoot: root, pushID: 'tx',
    kms: { sign: (url, bucket, author, request, created) => signPush(url, bucket, author, request, created, keys) } })
  if (mode === 'conflict') await expect(result).resolves.toMatchObject({ status: 'branched',
    head: { commit_id: 'other' }, branch: { name: 'conflicts/alice/test' } })
  else await expect(result).rejects.toThrow(/transaction/i)
})

it.each([[false, false], [true, false], [false, true], [true, true]])(
  'signs a multi-file app edit once (bad first receipt %s, raw identity %s)', async (retry, inlineRaw) => {
  vi.stubGlobal('window', { setTimeout: vi.fn(), clearTimeout: vi.fn() })
  const scope = createBucketScope({ profile: 'alice', baseURL: 'https://example.org/api', bucketID: 'bk' })
  const lifetime = { componentActive: true, publicationGeneration: 0 }
  const state = {
    appMode: { value: true },
    writeQueues: new Map(), pendingPushes: new Map(), identity: { value: { principal_id: 'alice' } },
    selectedBucket: { value: { id: 'bk', inline_raw: inlineRaw, atomic_transactions: true, layout: unixFSLayoutFlatV1 } },
    bucketHeadScope: { value: scope }, bucketConfigured: { value: true }, canWriteBucket: { value: true }
  }
  for (const key of ['uploadSuccessToast', 'apiKey', 'uploadStatus', 'writeIngressStatus', 'writeOperationPending',
    'queuedWriteIntentCount', 'failedWriteIntents', 'writeTransactionStatus', 'providerChoice', 'uploadResult',
    'busy', 'writeActivityPending', 'interactionBusy', 'pendingPush', 'error']) state[key] = { value: '' }
  const writer = authenticationWriter()
  const keys = await crypto.subtle.generateKey('Ed25519', true, ['sign', 'verify'])
  const sign = vi.fn((url, bucket, author, request, created) => signPush(url, bucket, author, request, created, keys))
  const actions = {
    signingClient: () => ({ sign }), currentBucketScope: () => scope, bucketScopeIsCurrent: () => true,
    withDaemonTimeout: (_, fn) => fn(new AbortController().signal), requireSession: vi.fn(),
    unixFSWriteOptions: (access, root) => ({ ...access, root }),
    ensureBrowserWriterSession: () => ({ writer, writerSession: {}, binding: {} }),
    ensureBrowserWriterBackend: () => writer
  }
  for (const key of ['cancelSelectedWriterSessionWarmup', 'reportWriterTransactionTiming', 'advanceBrowserWriterSession',
    'confirmBrowserWriterSession', 'acceptBrowserWriterSessionHead', 'invalidateBrowserWriterSession',
    'reconcileBrowserWriterSession', 'recordObservedBucketHead', 'persistProfile', 'selectPublishedHead', 'syncBucketRefs']) {
    actions[key] = vi.fn()
  }
  const newer = { revision: 2, root: 'bafkqaaa', commit_id: 'later' }
  actions.recordObservedBucketHead.mockImplementation(head => retry ? newer : head)
  Object.assign(actions, createPublication(state, actions, lifetime), createUploads(state, actions, lifetime))
  const requests = []
  vi.stubGlobal('fetch', vi.fn(async (url, options) => {
    requests.push(options.body)
    expect(new URL(url).pathname).toBe('/api/v1/buckets/bk/transactions')
    expect(new Headers(options.headers).get('X-Malt-Bucket-Layout')).toBe(unixFSLayoutFlatV1)
    expect(new Headers(options.headers).get('Prefer')).toBe('return=minimal')
    const { cas, update, push } = JSON.parse(options.body)
    const commit = push.signed_commit
    expect(cas.blocks.filter(block => block.codec === 85)).toHaveLength(inlineRaw ? 0 : 2)
    expect(cas.blocks.length).toBeGreaterThan(inlineRaw ? 0 : 2)
    expect(update.delta.transaction_id).toBe(commit.push_id)
    expect(update.r1).toBe(commit.root)
    expect(commit.merge_policy).toBe('preserve')
    const receipt = receiptShape({ transaction_id: commit.push_id, root: commit.root, base: update.r0 })
    receipt.digest = retry && requests.length === 1 ? 'invalid' : update.delta.digest
    return new Response(JSON.stringify({ status: 'fast_forward', revision: 1, refs_revision: 2,
      updated_at: new Date().toISOString(), commit_id: commit.id, receipt }), { status: 201 })
  }))
  const context = actions.writeUploadContextForHead(scope, { bucket_id: 'bk' })
  await actions.uploadWriteIntents({ ...context, atomic: true }, ['a', 'b'].map(id => ({
    path: 'data/' + id + '.json', file: new Blob([id])
  })))
  if (retry) {
    await expect(lifetime.writeIntentDrainPromise).rejects.toThrow('receipt changed exact batch')
    expect(actions.recordObservedBucketHead).not.toHaveBeenCalled()
    state.pendingPush.value = [...state.pendingPushes.values()][0]
    await actions.retryPendingPush()
    expect(requests).toHaveLength(2)
    expect(requests[1]).toBe(requests[0])
    expect(actions.selectPublishedHead.mock.calls[0][0].observedHead).toEqual(newer)
  } else {
    await lifetime.writeIntentDrainPromise
    expect(requests).toHaveLength(1)
  }
  expect(sign).toHaveBeenCalledOnce()
  expect(actions.recordObservedBucketHead).toHaveBeenCalledOnce()
  expect(actions.selectPublishedHead).toHaveBeenCalledOnce()
  expect(state.uploadSuccessToast.value).toBe('')
  expect(state.pendingPushes.size).toBe(0)
  expect(state.writeQueues.size).toBe(0)
})
