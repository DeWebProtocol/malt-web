// @vitest-environment node
import { afterEach, expect, it, vi } from 'vitest'
import { signPush, verifyCommit } from '../src/lib/commit-signing.mjs'
import { createConsoleKMS } from '../src/lib/key-provider.mjs'
import { pushBucketRoot } from '../src/lib/malt-client.mjs'

const gateway = 'https://example.org/api'
const account = { gateway, tenantId: 'team', principalId: 'alice' }
const bucket = { id: 'app', tenant_id: 'team', role: 'writer', state: 'active' }
const push = {
  baseURL: gateway, bucketID: bucket.id, candidateRoot: 'bafkqaaa',
  createdAt: '2026-12-20T08:00:00.000Z', pushID: 'save-tasks', mergePolicy: 'preserve'
}

// A custom signer exercises the same host/session checks as the built-in KMS.
async function provider(transform = x => x) {
  const keys = await crypto.subtle.generateKey('Ed25519', false, ['sign', 'verify'])
  const public_key = Buffer.from(await crypto.subtle.exportKey('raw', keys.publicKey)).toString('base64url')
  const signCommit = vi.fn((scope, request, date) =>
    signPush(scope.gateway, scope.bucketId, scope.principalId, transform(request), date, keys))
  const kms = createConsoleKMS({
    account, choice: 'custom', current: () => true, lookup: () => bucket,
    factory: () => ({ publicKey: async () => ({ public_key, format: 'ed25519' }), signCommit })
  })
  return { kms, signCommit }
}

function respond(publish) {
  const post = vi.fn(publish)
  vi.stubGlobal('fetch', vi.fn(async (url, options) => {
    if (new URL(url).pathname.endsWith('/signing-info')) return Response.json({author: 'alice', merge_key: 'merge'})
    return post(JSON.parse(options.body))
  }))
  return post
}

function result(commit) {
  const head = { bucket_id: bucket.id, name: 'main', kind: 'main', state: 'open',
    root: commit.root, revision: 1, commit_id: commit.id }
  return { status: 'fast_forward', commit, candidate: commit, head }
}

afterEach(() => vi.unstubAllGlobals())

it('replays identical signed bytes without repeating the one-shot approval after a lost response', async () => {
  const { kms, signCommit } = await provider()
  const beforePush = vi.fn()
  const beforeDelivery = vi.fn()
  const bodies = []
  vi.stubGlobal('fetch', vi.fn(async (url, options) => {
    if (url.pathname.endsWith('/signing-info')) return Response.json({ author: 'alice', merge_key: 'merge' })
    bodies.push(options.body)
    if (bodies.length === 1) throw new TypeError('Lost response')
    return Response.json(result(JSON.parse(options.body).signed_commit), { status: 201 })
  }))
  await expect(pushBucketRoot({ ...push, kms, beforePush, beforeDelivery })).resolves.toMatchObject({ status: 'fast_forward' })
  expect(bodies).toHaveLength(2)
  expect(bodies[1]).toBe(bodies[0])
  expect(beforeDelivery).toHaveBeenCalledTimes(2)
  expect(beforePush).toHaveBeenCalledOnce()
  expect(signCommit).toHaveBeenCalledOnce()
})

it('signs the preserve policy and keeps it bound to a pending publication', async () => {
  const { kms, signCommit } = await provider()
  const retryState = {}
  const post = respond(req => Response.json(result(req.signed_commit), {status: 201}))
  post.mockRejectedValueOnce(new Error('response lost'))
  const request = { ...push, kms, retryState }
  await expect(pushBucketRoot(request)).rejects.toThrow('response lost')
  await expect(pushBucketRoot({ ...request, mergePolicy: undefined })).rejects.toThrow('different Bucket push')
  const receipt = await pushBucketRoot(request)
  expect(post).toHaveBeenCalledTimes(2)
  expect(post.mock.calls[0]).toEqual(post.mock.calls[1])
  expect(signCommit).toHaveBeenCalledOnce()
  expect(post.mock.calls[0][0].merge_policy).toBe('preserve')
  expect(receipt.commit.merge_policy).toBe('preserve')
  await expect(verifyCommit({ ...receipt.commit, merge_policy: '' })).rejects.toThrow()
})

it('keeps the original policy on a stale candidate preserved as a conflict branch', async () => {
  const { kms } = await provider()
  respond(({signed_commit}) => {
    const value = result(signed_commit)
    const branch = { ...value.head, kind: 'conflict', name: 'conflicts/alice/other' }
    return Response.json({
      ...value, status: 'branched', head: { ...value.head, commit_id: 'other', revision: 2 },
      branch, merge_base: signed_commit.base_root, conflicts: [{ coordinate: '@head-advanced' }]
    }, {status: 409})
  })
  const receipt = await pushBucketRoot({ ...push, kms, baseCommit: 'base', baseRevision: 1, baseRoot: 'bafkqaaii' })
  expect(receipt.status).toBe('branched')
  expect(receipt.commit.merge_policy).toBe('preserve')
})

it('does not POST a downgraded application signature or a changed Files signature', async () => {
  const { kms } = await provider(request => ({
    ...request, merge_policy: request.merge_policy ? undefined : 'preserve'
  }))
  const post = respond()
  await expect(pushBucketRoot({ ...push, kms })).rejects.toThrow('different commit')
  await expect(pushBucketRoot({ ...push, kms, mergePolicy: undefined })).rejects.toThrow('different commit')
  await expect(pushBucketRoot({ ...push, kms, mergePolicy: 'other' })).rejects.toThrow('Unsupported')
  expect(post).not.toHaveBeenCalled()
})

it('rejects inconsistent policy fields and automatic merges in the publication receipt', async () => {
  const { kms } = await provider()
  const post = respond()
  for (const field of ['candidate', 'commit']) {
    post.mockImplementationOnce(({signed_commit}) => Response.json({
      ...result(signed_commit), [field]: { ...signed_commit, merge_policy: '' }
    }, {status: 201}))
    await expect(pushBucketRoot({ ...push, kms })).rejects.toThrow('different merge policy')
  }
  post.mockImplementationOnce(({signed_commit}) => Response.json({
    ...result(signed_commit), status: 'merged'
  }, {status: 201}))
  await expect(pushBucketRoot({ ...push, kms })).rejects.toThrow('required conflict preservation')
})

it('does not send a merge policy for Files pushes', async () => {
  const { kms } = await provider()
  const post = respond(req => Response.json(result(req.signed_commit), {status: 201}))
  await pushBucketRoot({ ...push, kms, mergePolicy: undefined })
  expect(post.mock.calls[0][0]).not.toHaveProperty('merge_policy')
  expect(post.mock.calls[0][0].signed_commit).not.toHaveProperty('merge_policy')
})
