// Product regression over the real Core writer, independent of Vitest's SDK double.
import assert from 'node:assert/strict'
import { webcrypto } from 'node:crypto'
import { CID } from 'multiformats/cid'
import { sha256 } from 'multiformats/hashes/sha2'
import { encodeDirectoryManifest, preloadUnixFSWriterSession } from '../../src/lib/malt-client.mjs'
import {
  authenticationDirectoryEntries, materializeUnixFSWithWriter,
  restoreUnixFSWriterSession, snapshotUnixFSWriterSession
} from '../../src/lib/unixfs-writer.mjs'
import { loadWriter } from './runtime.mjs'

const backend = process.argv[2]
assert.ok(['kzg', 'ipa'].includes(backend), 'usage: node tests/wasm/unixfs-writer-reuse.mjs kzg|ipa')
const writer = await loadWriter(backend)
const text = new TextEncoder()
const encode = (value) => text.encode(JSON.stringify(value))
const rawCID = async (bytes, codec = 0x55) => CID.createV1(codec, await sha256.digest(bytes)).toString()
const dir = (children = [], root = '') => ({ kind: 'dir', root, children: new Map(children) })
const file = (cid) => ({ kind: 'file', cid })
const comparePaths = (a, b) => Buffer.compare(Buffer.from(a), Buffer.from(b))
const x = await rawCID(text.encode('X')), y = await rawCID(text.encode('Y'))

async function setup(layout) {
  await writer.closeAuthentication(backend)
  const seed = JSON.parse(await writer.prepareAuthentication(backend, encode({
    descriptor: { version: 0, layout: 1, derivation_profile: 2, vc_profile: backend === 'ipa' ? 2 : 1 }, entries: []
  })))
  const remote = new Map([[seed.root, seed]]), session = {}, batches = []
  const args = { layout, writer, writerSession: session, comparePaths,
    candidateURL: (root) => `/authentication/candidates/${root}`,
    fetchCandidate: async (root) => {
      assert.ok(remote.has(root), 'referenced candidate was never persisted')
      return structuredClone(remote.get(root))
    },
    stageManifest: async (entries) => rawCID(encodeDirectoryManifest(entries), 0x310002),
    persistManifests: async () => {},
    submitBatch: async (batch) => {
      // Core must validate the complete lineage ordering before any persistence.
      const digest = await writer.validateAuthenticationBatch(backend, encode(batch))
      for (const candidate of batch.candidates) remote.set(candidate.root, structuredClone(candidate))
      batches.push(structuredClone(batch))
      return { status: 201, endpoint: '/authentication/batches', receipt: {
        profile: 'malt.authentication-receipt/3', transaction_id: batch.transaction_id,
        base: batch.base, root: batch.root, digest, durable_boundary: 'test-kv-atomic/0'
      } }
    }
  }
  return { args, remote, session, batches, seed: seed.root }
}

async function swapAndConverge(layout, mode) {
  const { args, remote, session, batches, seed } = await setup(layout)
  const fillers = []
  if (mode === 'evicted') for (let i = 0; i < 17; i++) {
    fillers.push([`z${i}`, dir([['file', file(await rawCID(text.encode(`filler-${i}`))) ]])])
  }
  const original = await materializeUnixFSWithWriter({ ...args, oldRoot: seed,
    node: dir([['a', dir([['file', file(x)]])], ['b', dir([['file', file(y)]])], ...fillers], seed) })
  const before = authenticationDirectoryEntries(remote.get(original.cid)), a = before.get('a').cid, b = before.get('b').cid
  const oldA = structuredClone(remote.get(a)), oldB = structuredClone(remote.get(b))
  if (mode === 'evicted') assert.equal(session.objects.get(a).handle, '', 'fixture must evict a reused handle')
  if (mode === 'reload') {
    await writer.closeAuthentication(backend)
    args.writerSession = {}
  } else if (mode === 'snapshot') {
    const secret = webcrypto.getRandomValues(new Uint8Array(32))
    const snapshot = await snapshotUnixFSWriterSession({ writerSession: session, secret })
    await writer.closeAuthentication(backend)
    args.writerSession = {}
    await restoreUnixFSWriterSession({ ...args, root: original.cid, snapshot, secret })
    args.fetchCandidate = async () => { throw new Error('snapshot must contain every reused candidate') }
  }
  const untouched = fillers.map(([name]) => [name, { kind: 'dir-ref', cid: before.get(name).cid }])
  const swapped = dir([['a', dir([['file', file(y)]], a)], ['b', dir([['file', file(x)]], b)], ...untouched], original.cid)
  const submit = args.submitBatch
  args.submitBatch = async (batch) => {
    await writer.validateAuthenticationBatch(backend, encode(batch))
    throw new Error('submission failed')
  }
  await assert.rejects(materializeUnixFSWithWriter({ ...args, oldRoot: original.cid, node: swapped }), /submission failed/)
  if (layout !== 'flat-v1') {
    assert.deepEqual(args.writerSession.objects.get(a).candidate, oldA)
    assert.deepEqual(args.writerSession.objects.get(b).candidate, oldB)
  }
  args.submitBatch = submit
  const result = await materializeUnixFSWithWriter({ ...args, oldRoot: original.cid, node: swapped })
  assert.deepEqual(batches.at(-1).candidates.map((c) => c.root), [result.cid])
  const next = authenticationDirectoryEntries(remote.get(result.cid))
  if (layout !== 'flat-v1') {
    assert.equal(next.get('a').cid, b); assert.equal(next.get('b').cid, a)
    assert.deepEqual(remote.get(a), oldA); assert.deepEqual(remote.get(b), oldB)
  } else {
    assert.equal(next.get('a/file').cid, y); assert.equal(next.get('b/file').cid, x)
  }
  const converged = await materializeUnixFSWithWriter({ ...args, oldRoot: result.cid,
    node: dir([['a', dir([['file', file(y)]], b)], ['b', dir([['file', file(y)]], a)], ...untouched], result.cid) })
  assert.deepEqual(batches.at(-1).candidates.map((c) => c.root), [converged.cid])
  const shared = authenticationDirectoryEntries(remote.get(converged.cid))
  assert.equal(shared.get('a').cid, shared.get('b').cid)
  if (layout !== 'flat-v1') { assert.equal(shared.get('a').cid, b); assert.deepEqual(remote.get(b), oldB) }
  console.log(`PASS ${backend}/${layout}/${mode}: swap, failed submission retry, and shared persisted state`)
}

async function finalRootReuse(layout) {
  const { args, remote, batches, seed } = await setup(layout)
  const original = await materializeUnixFSWithWriter({ ...args, oldRoot: seed,
    node: dir([['a', dir([['file', file(x)]])]], seed) })
  const child = authenticationDirectoryEntries(remote.get(original.cid)).get('a').cid
  const persisted = structuredClone(remote.get(child))
  const result = await materializeUnixFSWithWriter({ ...args, oldRoot: original.cid, node: dir([['file', file(x)]], original.cid) })
  assert.equal(result.cid, child)
  assert.deepEqual(batches.at(-1).candidates, [persisted])
  assert.equal(result.receipt.root, child)
  console.log(`PASS ${backend}/${layout}: exact receipt for reused final Root`)
}

async function followHead() {
  await writer.closeAuthentication(backend)
  const label = btoa('file')
  const rootFor = async cid => JSON.parse(await writer.prepareAuthentication(backend, encode({
    descriptor: { version: 0, layout: 1, derivation_profile: 2, vc_profile: backend === 'ipa' ? 2 : 1 },
    entries: [{ label, target: { '/': cid } }]
  }))).root
  const first = await rootFor(x), second = await rootFor(y)
  const wrong = await rawCID(text.encode('wrong target'))
  const writerSession = {}, fetch = globalThis.fetch
  const preload = root => preloadUnixFSWriterSession({
    baseURL: 'https://gateway.invalid', bucketID: 'bkt_sync', root, writer, writerSession
  })
  let tamper = true
  try {
    globalThis.fetch = async input => {
      const url = new URL(input), r1 = url.pathname.split('/').at(-1)
      const r0 = url.searchParams.get('base') || ''
      assert.equal(r0, r1 === first ? '' : first)
      const change = r0 ? { label, before: x, after: tamper ? wrong : y } : { label, after: x }
      return Response.json({ r0, r1, delta: { profile: 'malt.authentication-delta/2', changes: [change] } })
    }
    await preload(first)
    await assert.rejects(preload(second), /changed selected Root/)
    assert.equal(writerSession.root, first)
    tamper = false
    await preload(second)
    assert.equal(writerSession.root, second)
    assert.equal(authenticationDirectoryEntries(writerSession.objects.get(second).candidate).get('file').cid, y)
    console.log('PASS', backend, 'verified cold start, rejected substituted delta and advanced the retained Writer')
  } finally {
    globalThis.fetch = fetch
  }
}

try {
  await followHead()
  for (const mode of ['retained', 'reload', 'snapshot', 'evicted']) await swapAndConverge('rooted-v1', mode)
  await finalRootReuse('rooted-v1')
  await swapAndConverge('flat-v1', 'retained')
  await writer.closeAuthentication(backend)
} finally {
  writer.terminate()
}
