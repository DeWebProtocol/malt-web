import assert from 'node:assert/strict'
import {
  buildCASURL, createBucket, fetchBuckets, materializeUnixFSWriteIntents,
  pushBucketRoot, fetchBucketRefs, fetchBranchCommit, createBucketBranch,
  loadWriterBinding, preloadUnixFSWriterSession, readContent, uploadUnixFSPayloads, UnixFSWriteConflict
} from '../../src/lib/malt-client.mjs'
import { createVerifiedContentCache } from '../../src/lib/verified-content-cache.mjs'
import { verifyAuthenticatedContent, verifyAuthenticatedStat } from '../../src/lib/authenticated-unixfs.mjs'
import { branchChanges } from '../../src/lib/branch-changes.mjs'
import { loadVerifier, loadWriter } from './runtime.mjs'

const baseURL = process.env.TEST_GATEWAY_URL
const apiKey = process.env.TEST_GATEWAY_API_KEY
const http = globalThis.fetch

async function exerciseLayout(requested, writer, provider) {
  const bucket = await createBucket({ baseURL, apiKey, name: requested, layout: requested })
  assert.equal(bucket.quota_bytes, 0)
  const bucketID = bucket.id
  const access = { baseURL, apiKey, bucketID }
  const route = `/v1/buckets/${bucketID}/authentication/`
  const batches = []
  const reads = []
  const refreshed = []
  let loseResponse = false
  let lostReceipt
  let inspecting = false
  let browsing = false
  globalThis.fetch = async (input, options) => {
    const url = new URL(input)
    assert.equal(url.origin, baseURL)
    if (browsing) assert.ok(url.pathname.startsWith(route + 'updates/') || url.pathname.startsWith('/v1/cas/'),
      'ArcSet browsing must not fetch individual path proofs')
    if (inspecting) assert.ok(url.pathname.startsWith(route + 'updates/'), 'version delta must not walk file paths')
    // The standalone binary has no public CAS edge. Read the same immutable
    // bytes through its authenticated Bucket route. Forward all other requests.
    if ((options?.method ?? 'GET') === 'GET' && url.pathname.startsWith('/v1/cas/')) {
      return http(buildCASURL(baseURL, url.pathname.split('/').at(-1), bucketID), {
        ...options, headers: { Authorization: `Bearer ${apiKey}` }
      })
    }
    if (url.pathname.startsWith(route + 'updates/')) {
      const selected = url.pathname.split('/').at(-1)
      reads.push(selected)
      if (url.searchParams.has('base')) {
        const response = await http(input, options)
        assert.equal(response.status, 200)
        const update = await response.clone().json()
        assert.equal(update.r0, url.searchParams.get('base'))
        assert.equal(update.r1, selected)
        if (!inspecting) assert.equal(update.delta.changes.length, 1)
        refreshed.push(update)
        return response
      }
    }
    if (url.pathname === route + 'update-batches') {
      assert.doesNotMatch(options.body, /"(nodes|cells|state|candidates)":/)
      batches.push(options.body)
      if (loseResponse) {
        loseResponse = false
        // Let Gateway commit the delta, then hide its receipt from the client.
        const response = await http(input, options)
        assert.equal(response.status, 201)
        lostReceipt = await response.json()
        throw new TypeError('response lost after commit')
      }
    }
    return http(input, options)
  }

  const [a, b] = await uploadUnixFSPayloads({ ...access, files: [
    { path: 'a', file: new Blob(['original']) }, { path: 'b', file: new Blob(['replacement']) }
  ] })
  const put = (path, payloadCID) => ({ id: path, kind: 'put-file', path, payloadCID })
  const first = await materializeUnixFSWriteIntents({
    ...access, writer, layout: bucket.layout, writerSession: {},
    intents: [put('keep.txt', a.payloadCID), put('dir/edit.txt', a.payloadCID)]
  })
  assert.equal(first.status, 201)
  assert.equal(batches.length, 1)
  await writer.closeAuthentication('kzg')

  const { layout } = (await fetchBuckets(access)).find(value => value.id === bucketID)
  assert.equal(layout, requested)
  const root = first.newRoot
  const options = { ...access, root, writer, layout, writerSession: {}, lazy: true }
  browsing = true
  await preloadUnixFSWriterSession(options)
  assert.deepEqual(reads, [root])
  assert.equal(options.writerSession.layout, layout)
  const contentCache = createVerifiedContentCache({
    resolveBinding: request => loadWriterBinding({ ...options, ...request })
  })
  for (const path of ['', 'keep.txt', 'dir', 'dir/edit.txt']) {
    const payload = await readContent({ ...access, root, layout, path, contentCache })
    assert.equal(payload.authentication.source, 'Writer ArcSet')
    const result = await contentCache.verify({ root, path, layout, payload }, (candidate, local) =>
      verifyAuthenticatedContent({ expectedRoot: root, expectedPath: path, layout, payload: candidate, local }))
    assert.ok(result.valid && result.payloadBound)
    if (path.endsWith('.txt')) assert.equal(payload.body, 'original')
  }
  assert.equal(reads.length, layout === 'flat-v1' ? 1 : 2)
  browsing = false

  const proof = { provider, layout, expectedRoot: root }
  const checks = {
    verifyExistingContent: (expectedPath, payload) => verifyAuthenticatedContent({ ...proof, expectedPath, payload }),
    verifyExistingResolve: (expectedPath, stat) => verifyAuthenticatedStat({ ...proof, expectedPath, stat })
  }
  for (const intent of [put('dir', b.payloadCID), put('keep.txt/child', b.payloadCID)]) {
    await assert.rejects(materializeUnixFSWriteIntents({ ...options, ...checks, intents: [intent] }), UnixFSWriteConflict)
  }
  assert.equal(batches.length, 1)
  loseResponse = true
  const next = await materializeUnixFSWriteIntents({
    ...options, ...checks, intents: [put('dir/edit.txt', b.payloadCID)]
  })
  assert.equal(next.status, 201)
  assert.notEqual(next.newRoot, root)
  assert.equal(batches.length, 3)
  assert.equal(batches[2], batches[1])
  assert.deepEqual(next.response.receipt, lostReceipt)
  const { r0, r1, delta } = JSON.parse(batches[1])
  assert.equal(delta.transaction_id, lostReceipt.transaction_id)
  assert.equal(delta.digest, lostReceipt.digest)
  assert.equal(r0, root)
  assert.equal(r1, next.newRoot)
  const changesSent = delta.updates.flatMap(update => update.delta.changes)
  assert.ok(changesSent.some(change => change.before === a.payloadCID && change.after === b.payloadCID))
  assert.ok(!changesSent.some(change => change.label === btoa('keep.txt')))

  await writer.closeAuthentication('kzg')

  // A different client at the first Root should synchronize only the changed
  // binding of each affected ArcSet and verify every resulting Root locally.
  const follower = { ...options, lazy: false, writerSession: {} }
  await preloadUnixFSWriterSession(follower)
  await preloadUnixFSWriterSession({ ...follower, root: next.newRoot })
  assert.equal(follower.writerSession.root, next.newRoot)
  assert.equal(refreshed.length, layout === 'flat-v1' ? 1 : 2)
  assert.equal(refreshed[0].r0, root)
  assert.equal(refreshed.at(-1).delta.changes[0].after, b.payloadCID)
  await writer.closeAuthentication('kzg')

  for (const [path, expected] of [['dir/edit.txt', 'replacement'], ['keep.txt', 'original']]) {
    const payload = await readContent({ ...access, root: next.newRoot, layout, path })
    await verifyAuthenticatedContent({ provider, layout, expectedRoot: next.newRoot, expectedPath: path, payload })
    assert.equal(payload.body, expected)
  }
  const push = (pushID, candidateRoot, base) => pushBucketRoot({
    ...access, pushID, candidateRoot, baseCommit: base?.commit_id, baseRoot: base?.root,
    baseRevision: base?.revision, message: pushID
  })
  const initial = await push('initial', root)
  assert.equal(initial.status, 'fast_forward')
  assert.equal(initial.bucket_head.default_branch, 'main')
  assert.equal(initial.bucket_head.branches.find(ref => ref.name === 'main').commit_id, initial.commit.id)
  const edit = async (path, payloadCID) => {
    await writer.closeAuthentication('kzg')
    const candidate = await materializeUnixFSWriteIntents({
      ...options, ...checks, writerSession: {}, intents: [put(path, payloadCID)]
    })
    return candidate.newRoot
  }
  const left = await edit('dir/left.txt', a.payloadCID)
  const right = await edit('dir/right.txt', b.payloadCID)
  const main = await push('left', left, initial.head)
  assert.equal(main.status, 'fast_forward')
  const merged = await push('right', right, initial.head)
  assert.equal(merged.status, 'merged')
  assert.equal(merged.commit.signer, 'gateway')
  assert.equal(merged.candidate.signer, 'client')
  assert.notEqual(merged.commit.public_key, merged.candidate.public_key)
  assert.deepEqual(merged.commit.parents, [main.commit.id, merged.candidate.id])
  const diff = async (before, after) => {
    const start = reads.length
    inspecting = true
    try {
      const changes = await branchChanges({ ...access, layout }, before, after, writer)
      assert.equal(reads.length - start, layout === 'flat-v1' ? 2 : 4)
      return changes
    } finally {
      inspecting = false
    }
  }
  const combined = await diff(root, merged.head.root)
  assert.deepEqual(combined.map(row => [row.path, row.to]), [
    ['dir/left.txt', a.payloadCID], ['dir/right.txt', b.payloadCID]
  ])
  const before = merged.bucket_head
  assert.deepEqual(before, await fetchBucketRefs(access))
  assert.equal(before.branches.find(ref => ref.name === 'main').commit_id, merged.head.commit_id)
  assert.deepEqual(await fetchBucketRefs({ ...access, since: before.revision }), {
    revision: before.revision, unchanged: true
  })
  const conflictRoot = await edit('dir/left.txt', b.payloadCID)
  const conflict = await push('conflict', conflictRoot, initial.head)
  assert.equal(conflict.status, 'branched')
  assert.equal(conflict.head.commit_id, merged.head.commit_id)
  const { branches: refs, revision } = await fetchBucketRefs({ ...access, since: before.revision })
  assert.equal(conflict.bucket_head.revision, revision)
  assert.equal(conflict.bucket_head.branches.find(ref => ref.name === conflict.branch.name).commit_id, conflict.candidate.id)
  assert.ok(revision > before.revision)
  assert.equal(refs.find(ref => ref.name === 'main').commit_id, merged.head.commit_id)
  const branch = refs.find(ref => ref.name === conflict.branch.name)
  const commit = await fetchBranchCommit(access, branch)
  assert.equal(commit.root, conflictRoot)
  assert.equal(commit.format, 'ed25519')
  assert.equal(commit.signing_device.method, 'api_key')
  assert.match(commit.signing_device.key_id, /^key_[A-Za-z0-9_-]{43}$/)
  assert.ok(commit.signing_device.name)
  const rows = await diff(commit.base_root, commit.root)
  assert.deepEqual(rows.map(row => [row.path, row.status]), [['dir/left.txt', 'Added']])
  const named = await createBucketBranch(access, branch, 'review')
  assert.equal(named.commit_id, commit.id)
  const { branches: afterNaming } = await fetchBucketRefs({ ...access, since: revision })
  assert.equal(afterNaming.find(ref => ref.name === 'heads/review').commit_id, commit.id)
  assert.equal(afterNaming.find(ref => ref.name === branch.name).commit_id, commit.id)
  assert.equal(afterNaming.find(ref => ref.name === 'main').commit_id, merged.commit.id)
  console.log(`PASS ${layout}: cold preload, path conflicts, incremental update, receipt replay, merge, branch diff and naming`)
}

const writer = await loadWriter('kzg')
let provider
try {
  provider = await loadVerifier()
  for (const layout of ['flat-v1', 'rooted-v1']) {
    try { await exerciseLayout(layout, writer, provider) }
    finally { globalThis.fetch = http }
  }
} finally {
  writer.terminate()
  provider?.terminate()
}
