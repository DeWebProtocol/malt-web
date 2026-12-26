import { strict as assert } from 'node:assert'
import { createHash } from 'node:crypto'
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { test } from 'node:test'
import { pack, writeCatalog } from './pack.mjs'

async function fixture(t) {
  const tmp = resolve(tmpdir())
  const app = await mkdtemp(join(tmp, 'studio-pack-'))
  t.after(async () => {
    if (dirname(app) === tmp) await rm(app, { recursive: true, force: true })
  })
  await mkdir(join(app, 'dist'))
  await writeFile(join(app, 'dist/index.html'), '<h1>未完成</h1>')
  await writeFile(join(app, 'manifest.json'), JSON.stringify({
    id: 'example.reading', version: '0.0.1', name: 'Reading', description: 'Books',
    api: 1, entry: 'index.html', dataVersion: 1
  }))
  await writeFile(join(app, 'initial.json'), JSON.stringify({ 'items/a.json': 0 }))
  return app
}

test('the catalog pins a real version root and covers the exact UTF-8 directory transport', async t => {
  const app = await fixture(t)
  const output = join(app, 'catalog')
  const expected = await writeCatalog([app], output)
  const index = JSON.parse(await readFile(join(output, 'catalog.json'), 'utf8'))
  assert.deepEqual(index, expected)
  const [entry] = index.apps
  const bytes = await readFile(join(output, entry.file))
  const hash = createHash('sha256').update(bytes).digest('hex')
  assert.equal(entry.sha256, hash)
  assert.match(entry.root, /^b[a-z2-7]+$/)
  assert.equal(entry.file, entry.root + '.studio.json')
  const { files } = JSON.parse(bytes)
  assert.deepEqual(JSON.parse(files['manifest.json']), entry.manifest)
  assert.equal(files['index.html'], '<h1>未完成</h1>')
  assert.deepEqual(JSON.parse(files['initial.json']), { 'items/a.json': 0 })
  assert.deepEqual(await pack(app), { entry, bytes: bytes.toString() })
})

test('invalid data or duplicate IDs never replace a published catalog', async t => {
  const app = await fixture(t)
  const output = join(app, 'catalog')
  const expected = await writeCatalog([app], output)
  await assert.rejects(writeCatalog([app, app], output), /Duplicate/)
  await writeFile(join(app, 'initial.json'), '{"../app.json":{}}')
  await assert.rejects(writeCatalog([app], output), /path/)
  assert.deepEqual(JSON.parse(await readFile(join(output, 'catalog.json'), 'utf8')), expected)
})

test('retains old versions and rejects changed bytes under a released version', async t => {
  const app = await fixture(t)
  const output = join(app, 'catalog')
  const first = (await writeCatalog([app], output)).apps[0]
  const html = join(app, 'dist/index.html')
  await writeFile(html, '<script type="module" src="./assets/main.js"></script>')
  await assert.rejects(pack(app), /Missing local/)
  await mkdir(join(app, 'dist/assets'))
  await writeFile(join(app, 'dist/assets/main.js'), 'document.title="Reader"')
  await assert.rejects(writeCatalog([app], output), /immutable/)
  await writeFile(join(app, 'manifest.json'), JSON.stringify({ ...first.manifest, version: '0.0.10' }))
  const next = await writeCatalog([app], output)
  assert.deepEqual(next.apps.map(a => a.manifest.version), ['0.0.10', '0.0.1'])
  assert.notEqual(next.apps[0].root, first.root)
  assert.deepEqual(next.apps[1], first)
  await writeFile(html, '<script src="https://other.example/main.js"></script>')
  await assert.rejects(pack(app), /relative/)
})
