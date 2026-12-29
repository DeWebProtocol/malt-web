import { strict as assert } from 'node:assert'
import { createHash } from 'node:crypto'
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { test } from 'node:test'
import { publishCatalog, stageCatalog } from '../../scripts/studio-catalog.mjs'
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

test('a root SVG or PNG becomes one verified, independently published PNG, outside the package', async t => {
  const app = await fixture(t)
  const output = join(app, 'catalog')
  const original = await pack(app)
  const svg = join(app, 'icon.svg')
  await writeFile(svg, await readFile(new URL('../todo/icon.svg', import.meta.url)))
  const [entry] = (await writeCatalog([app], output)).apps
  assert.equal(entry.root, original.entry.root)
  assert.equal(entry.sha256, original.entry.sha256)
  const path = 'icons/' + entry.iconSha256 + '.png'
  const icon = await readFile(join(output, path))
  assert.equal(createHash('sha256').update(icon).digest('hex'), entry.iconSha256)
  assert.equal(icon.readUInt32BE(16), 256)
  assert.equal(icon.readUInt32BE(20), 256)
  await writeFile(join(app, 'icon.png'), icon)
  await assert.rejects(pack(app), /only one/)
  await rm(svg)
  const png = await pack(app)
  assert.equal(png.entry.iconSha256, entry.iconSha256)
  await writeFile(join(app, 'icon.png'), 'invalid')
  await assert.rejects(pack(app), /Cannot render/)
  await rm(join(app, 'icon.png'))
  await writeFile(svg, await readFile(new URL('../examples/counter/icon.svg', import.meta.url)))
  await assert.rejects(writeCatalog([app], output), /immutable/)
  const staged = join(app, 'staged')
  await stageCatalog(output, staged)
  assert.deepEqual(await readFile(join(staged, path)), icon)
  const published = []
  const aws = (op, ...args) => {
    const value = key => args[args.indexOf(key) + 1]
    if (op === 'get-object') throw Object.assign(new Error('Missing'), { stderr: '(NoSuchKey)' })
    if (value('--key').endsWith('.png')) {
      assert.equal(value('--content-type'), 'image/png')
      assert.equal(value('--checksum-sha256'), Buffer.from(entry.iconSha256, 'hex').toString('base64'))
    }
    published.push(value('--key'))
  }
  const scratch = join(app, 'scratch')
  await mkdir(scratch)
  await publishCatalog(staged, 's3://test/apps', scratch, aws)
  assert.deepEqual(published, ['apps/' + entry.file, 'apps/' + path, 'apps/catalog.json'])
  await writeFile(join(staged, path), 'changed')
  await assert.rejects(publishCatalog(staged, 's3://test/apps', scratch, aws), /icon digest/)
  await assert.rejects(stageCatalog(staged, join(app, 'broken')), /icon digest/)
})

test('rejects active, external, oversized and malformed artwork', async t => {
  const app = await fixture(t)
  for (const markup of ['<script/>', '<image href="https://example.com/icon.png"/>',
    '<rect fill="url(https://example.com)"/>', '<path onclick="click()"/>', '<foreignObject/>']) {
    await writeFile(join(app, 'icon.svg'), '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 40 40">' + markup + '</svg>')
    await assert.rejects(pack(app), /static SVG/)
  }
  await writeFile(join(app, 'icon.svg'), 'x'.repeat(128 * 1024 + 1))
  await assert.rejects(pack(app), /oversized/)
})
