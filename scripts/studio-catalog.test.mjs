import { strict as assert } from 'node:assert'
import { createHash } from 'node:crypto'
import { readFileSync, writeFileSync } from 'node:fs'
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { mergeCatalog, publishCatalog, stageCatalog } from './studio-catalog.mjs'

const destination = 's3://private-test/releases'
const index = 'releases/catalog.json'

// Stand-in identifiers for transport-only tests; the local staging test
// below uses a real writer to check the MALT directory and content.
function release(version, root) {
  const manifest = { id: 'test.app', api: 1, name: 'Counter', entry: 'index.html', version,
    description: 'A compact example.', dataVersion: 1 }
  const files = { 'manifest.json': JSON.stringify(manifest), 'index.html': '<p>Counter</p>' }
  const bytes = JSON.stringify({ files })
  const sha256 = createHash('sha256').update(bytes).digest('hex')
  return { bytes, files, entry: { manifest, file: root + '.studio.json', root, sha256,
    tagIds: [], releaseNotes: '', publisherId: 'demo', status: 'published' } }
}

const old = release('0.0.2', 'b' + 'a'.repeat(36))
const added = release('0.0.10', 'b' + 'b'.repeat(36))

test('catalog retains pins, owners and revoked status, including concurrent builds of a release', () => {
  const revoked = { ...old.entry, status: 'revoked' }
  const merged = mergeCatalog([old.entry, added.entry], [revoked])
  assert.deepEqual(merged.apps, [added.entry, revoked])
  assert.deepEqual(mergeCatalog([revoked], [old.entry]).apps, [revoked])
  assert.throws(() => mergeCatalog([{ ...old.entry, publisherId: 'someone-else' }], [old.entry]))
  assert.throws(() => mergeCatalog([{ ...old.entry, file: '../bad' }], []))
  assert.throws(() => mergeCatalog([{ ...old.entry, sha256: '0'.repeat(64) }], [old.entry]))
  assert.throws(() => mergeCatalog([release('0.0.2', added.entry.root).entry], [old.entry]))
})

test('a missing icon may be attached once without changing the package, status or an older binding', () => {
  const withIcon = { ...added.entry, iconSha256: 'a'.repeat(64) }
  const hidden = { ...added.entry, status: 'unlisted' }
  const expected = [{ ...withIcon, status: 'unlisted' }, old.entry]
  assert.deepEqual(mergeCatalog([withIcon], [old.entry, hidden]).apps, expected)
  assert.deepEqual(mergeCatalog([added.entry], expected).apps, expected)
  assert.throws(() => mergeCatalog([{ ...withIcon, iconSha256: 'b'.repeat(64) }], expected))
  assert.throws(() => mergeCatalog([{ ...added.entry, iconSha256: '../icon.svg' }], []))
})

test('retiring the Studio counter preserves bindings without enabling withdrawn releases', () => {
  const counter = { ...old.entry, publisherId: 'studio', manifest: { ...old.entry.manifest, id: 'example.counter' } }
  for (const status of ['published', 'unlisted', 'revoked']) {
    const prior = { ...counter, status }
    const { apps } = mergeCatalog([added.entry], [prior])
    assert.deepEqual(apps.find(app => app.root === prior.root),
      { ...prior, status: status === 'published' ? 'unlisted' : status })
  }
})

async function workspace(t) {
  const temp = await mkdtemp(join(tmpdir(), 'studio-catalog-'))
  t.after(() => rm(temp, { recursive: true, force: true }))
  return temp
}

async function emit(folder, { entry, bytes }) {
  await mkdir(folder)
  await writeFile(join(folder, entry.file), bytes)
  await writeFile(join(folder, 'catalog.json'), JSON.stringify({ api: 1, apps: [entry] }))
}

test('conditional publication stages immutable bytes before advancing a previously observed index', async t => {
  const temp = await workspace(t)
  const payload = join(temp, 'payload')
  await emit(payload, added)
  const calls = []
  const aws = (op, ...args) => {
    const value = key => args[args.indexOf(key) + 1]
    const key = value('--key')
    calls.push([op, key])
    if (op === 'get-object' && key === index) {
      writeFileSync(args.at(-1), JSON.stringify({ api: 1, apps: [old.entry] }))
      return { ETag: '"seen"' }
    }
    if (op === 'put-object' && key !== index) {
      assert.equal(value('--if-none-match'), '*')
      throw Object.assign(new Error('Already present'), { stderr: '(PreconditionFailed)' })
    }
    if (op === 'get-object') return writeFileSync(args.at(-1), added.bytes)
    assert.equal(value('--if-match'), '"seen"')
    assert.deepEqual(JSON.parse(readFileSync(value('--body'))).apps, [added.entry, old.entry])
  }
  await publishCatalog(payload, destination, temp, aws)
  const key = 'releases/' + added.entry.file
  assert.deepEqual(calls, [['get-object', index], ['put-object', key], ['get-object', key], ['put-object', index]])
})

test('denied reads and corrupted artifacts cannot replace the live index', async t => {
  const temp = await workspace(t)
  const payload = join(temp, 'payload')
  await emit(payload, added)
  const denied = () => { throw new Error('Access denied') }
  await assert.rejects(publishCatalog(payload, destination, temp, denied), /Access denied/)
  await writeFile(join(payload, added.entry.file), 'different bytes')
  await assert.rejects(publishCatalog(payload, destination, temp, denied), /digest mismatch/)
})

test('only a missing object permits conditional creation of a catalog', async t => {
  const temp = await workspace(t)
  const payload = join(temp, 'payload')
  await emit(payload, added)
  const writes = []
  const aws = (op, ...args) => {
    if (op === 'get-object') throw Object.assign(new Error('Missing'), { stderr: '(NoSuchKey)' })
    assert.equal(args[args.indexOf('--if-none-match') + 1], '*')
    writes.push(args[args.indexOf('--key') + 1])
  }
  await publishCatalog(payload, destination, temp, aws)
  assert.deepEqual(writes, ['releases/' + added.entry.file, index])
})

test('local release staging retains prior Roots, verifies bytes and never promotes an embedded digest', async t => {
  const { releaseRoot } = await import('../studio-apps/tools/release-root.mjs')
  const temp = await workspace(t)
  const previous = join(temp, 'history')
  const current = join(temp, 'current')
  const prior = release(old.entry.manifest.version, await releaseRoot(old.files))
  const next = release(added.entry.manifest.version, await releaseRoot(added.files))
  await emit(previous, prior)
  await emit(current, next)
  const out = join(temp, 'out')
  await stageCatalog(current, out, previous)
  assert.deepEqual(JSON.parse(readFileSync(join(out, 'catalog.json'))).apps, [next.entry, prior.entry])
  assert.equal(readFileSync(join(out, prior.entry.file), 'utf8'), prior.bytes)
  await writeFile(join(previous, 'catalog.json'), JSON.stringify({ api: 1, apps: [{
    manifest: old.entry.manifest, sha256: old.entry.sha256, file: old.entry.sha256 + '.studio.json'
  }] }))
  const transition = join(temp, 'transition')
  await stageCatalog(current, transition, previous)
  assert.deepEqual(JSON.parse(readFileSync(join(transition, 'catalog.json'))).apps, [next.entry])
  const wrong = join(temp, 'wrong-root')
  await emit(wrong, added)
  await assert.rejects(stageCatalog(wrong, join(temp, 'invalid')), /Root mismatch/)
})
