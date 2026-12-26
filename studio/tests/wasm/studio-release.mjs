// Exercise the real malt-ts Worker and independently compare the normal
// rooted-v1 Bucket writer with the full-release verification path.
import assert from 'node:assert/strict'
import { CID } from 'multiformats/cid'
import { sha256 } from 'multiformats/hashes/sha2'
import { createReleaseWriter, releaseRoot } from '../../../studio-apps/tools/release-root.mjs'
import { isReleaseRoot } from '../../src/apps/release-root.mjs'
import { encodeDirectoryManifest, maltManifestCodecV2 } from '../../src/lib/malt-client.mjs'
import { materializeUnixFSWithWriter } from '../../src/lib/unixfs-writer.mjs'

const files = {
  'index.html': '<script src="./assets/entry.js"></script>',
  'manifest.json': '{"id":"studio.todo"}',
  'initial.json': '{}',
  'assets/entry.js': 'document.title="任务"',
  'assets/logo.png': Uint8Array.of(0x89, 0x50, 0x4e, 0x47)
}

async function cid(bytes, codec = 0x55) {
  return CID.createV1(codec, await sha256.digest(bytes)).toString()
}

const writer = await createReleaseWriter()
try {
  const root = await releaseRoot(files, writer)
  assert(isReleaseRoot(root))
  assert(!isReleaseRoot(await cid(files['assets/logo.png'])))
  assert(!isReleaseRoot(root.toUpperCase()))
  assert.equal(await releaseRoot(new Map(Object.entries(files).reverse()), writer), root)
  assert.notEqual(await releaseRoot({ ...files, 'assets/entry.js': 'modified' }, writer), root)
  assert.notEqual(await releaseRoot({ ...files, 'initial.json': '[]' }, writer), root)
  const { 'assets/logo.png': logo, ...remainder } = files
  assert.notEqual(await releaseRoot(remainder, writer), root)
  assert.notEqual(await releaseRoot({ ...remainder, 'logo.png': logo }, writer), root)
  for (const path of ['../asset', '/asset', 'assets//asset', 'assets/..', 'assets/@payload', 'assets', 'index.html/js']) {
    await assert.rejects(releaseRoot({ ...files, [path]: '' }, writer), /path/)
  }
  await assert.rejects(releaseRoot({ 'index.html': new Uint8Array(8 * 1024 * 1024 + 1) }, writer), /8 MiB/)
  await assert.rejects(releaseRoot(Object.fromEntries(Array.from({ length: 129 }, (_, i) => [i, ''])), writer), /Too many/)
  const dir = () => ({ kind: 'dir', children: new Map() })
  const node = dir()
  node.children.set('assets', dir())
  for (const [path, content] of Object.entries(files)) {
    const bytes = typeof content === 'string' ? new TextEncoder().encode(content) : content
    const parent = path.startsWith('assets/') ? node.children.get('assets') : node
    parent.children.set(path.split('/').at(-1), { kind: 'file', cid: await cid(bytes) })
  }
  const actual = await materializeUnixFSWithWriter({
    oldRoot: '', node, layout: 'rooted-v1', writer,
    candidateURL: value => '/authentication/candidates/' + value,
    fetchCandidate: () => assert.fail('New release should not depend on existing Bucket contents'),
    stageManifest: entries => cid(encodeDirectoryManifest(entries), maltManifestCodecV2),
    persistManifests: async () => {},
    comparePaths: (a, b) => Buffer.compare(Buffer.from(a), Buffer.from(b)),
    submitBatch: async (batch, _changes, digest) => ({
      status: 201, endpoint: '/authentication/batches',
      receipt: {
        profile: 'malt.authentication-receipt/3', transaction_id: batch.transaction_id,
        base: batch.base, root: batch.root, digest, durable_boundary: 'test-kv-atomic/0'
      }
    })
  })
  assert.equal(actual.cid, root)
  console.log('Studio release matches the rooted-v1 Bucket writer:', root)
} finally {
  writer.terminate()
}
