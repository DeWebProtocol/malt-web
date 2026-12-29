// @vitest-environment node
import { afterEach, expect, it, vi } from 'vitest'
import { authenticationWriter, receiptShape } from './helpers/authentication.mjs'
import { signPush } from '../src/lib/commit-signing.mjs'
import { createBucketScope, unixFSLayoutFlatV1 } from '../src/lib/malt-client.mjs'
import { createPublication } from '../src/workspace/publication.js'
import { createUploads } from '../src/workspace/uploads.js'

afterEach(() => vi.unstubAllGlobals())

it.each([false, true])('signs a multi-file app edit once and verifies its version and batch (bad first receipt %s)', async (retry) => {
  vi.stubGlobal('window', { setTimeout: vi.fn(), clearTimeout: vi.fn() })
  const scope = createBucketScope({ profile: 'alice', baseURL: 'https://example.org/api', bucketID: 'bk' })
  const lifetime = { componentActive: true, publicationGeneration: 0 }
  const state = {
    writeQueues: new Map(), pendingPushes: new Map(), identity: { value: { principal_id: 'alice' } },
    selectedBucket: { value: { atomic_transactions: true, layout: unixFSLayoutFlatV1 } },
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
  Object.assign(actions, createPublication(state, actions, lifetime), createUploads(state, actions, lifetime))
  const requests = []
  vi.stubGlobal('fetch', vi.fn(async (url, options) => {
    requests.push(options.body)
    expect(new URL(url).pathname).toBe('/api/v1/buckets/bk/transactions')
    expect(new Headers(options.headers).get('X-Malt-Bucket-Layout')).toBe(unixFSLayoutFlatV1)
    const { cas, update, push } = JSON.parse(options.body)
    const commit = push.signed_commit
    expect(cas.blocks.filter(block => block.codec === 85)).toHaveLength(2)
    expect(cas.blocks.length).toBeGreaterThan(2)
    expect(update.delta.transaction_id).toBe(commit.push_id)
    expect(update.r1).toBe(commit.root)
    expect(commit.merge_policy).toBe('preserve')
    const receipt = receiptShape({ transaction_id: commit.push_id, root: commit.root, base: update.r0 })
    receipt.digest = retry && requests.length === 1 ? 'invalid' : update.delta.digest
    const head = { bucket_id: 'bk', name: 'main', kind: 'main', state: 'open', revision: 1, root: commit.root, commit_id: commit.id }
    return new Response(JSON.stringify({ status: 'fast_forward', head, candidate: commit, commit, receipt }), { status: 201 })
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
  } else {
    await lifetime.writeIntentDrainPromise
    expect(requests).toHaveLength(1)
  }
  expect(sign).toHaveBeenCalledOnce()
  expect(actions.recordObservedBucketHead).toHaveBeenCalledOnce()
  expect(actions.selectPublishedHead).toHaveBeenCalledOnce()
  expect(state.pendingPushes.size).toBe(0)
  expect(state.writeQueues.size).toBe(0)
})
