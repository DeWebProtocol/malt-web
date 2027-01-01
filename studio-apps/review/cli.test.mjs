import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { test } from 'node:test'
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { run } from './cli.mjs'
import { outputFiles } from './build.mjs'

async function fixture(t) {
  const dir = await mkdtemp(join(tmpdir(), 'studio-intake-'))
  t.after(() => rm(dir, { recursive: true, force: true }))
  const queue = join(dir, 'private')
  const source = join(dir, 'source')
  const listing = join(dir, 'listing.json')
  const output = join(dir, 'public')
  await mkdir(source)
  await mkdir(output)
  const command = (...args) => run([queue, ...args])
  await command('init', 'admin', 'terms-1', 'books,productivity')
  const manifest = {
    id: 'alice.books', version: '0.0.1', name: 'Books', description: 'Book tracker',
    api: 1, entry: 'index.html', dataVersion: 1
  }
  await writeFile(join(source, 'manifest.json'), JSON.stringify(manifest))
  await writeFile(join(source, 'index.html'), '<script src="./counter.js"></script>')
  await writeFile(join(source, 'counter.js'), 'document.title="Books"')
  await writeFile(join(source, 'README.md'), 'review only')
  await writeFile(listing, JSON.stringify({ tagIds: ['books'] }))
  const submit = (who = 'alice') => command('submit', who, 'terms-1', source, listing)
  return { command, submit, source, listing, queue, output, manifest }
}

test('every starter uses the same listing contract as source intake', async t => {
  for (const template of ['js', 'ts', 'vue', 'react']) {
    const { command, source } = await fixture(t)
    const path = join(source, 'reading')
    execFileSync(process.execPath, [fileURLToPath(new URL('../templates/create.mjs', import.meta.url)), path, template])
    await rm(join(path, '.gitignore'))
    // This is a source-intake check. The isolated builder validates npm's lock.
    await writeFile(join(path, 'package-lock.json'), '{"lockfileVersion":3}')
    const job = await command('submit', 'alice', 'terms-1', path, join(path, 'listing.json'))
    assert.equal(job.status, 'submitted')
    assert.deepEqual(job.listing.tagIds, ['productivity'])
  }
})

test('approved static releases publish the reviewed bytes and no private inputs', async t => {
  const { command, submit, source, queue, output } = await fixture(t)
  await writeFile(join(source, 'icon.svg'), await readFile(new URL('../todo/icon.svg', import.meta.url)))
  const { submissionId: id } = await submit()
  await assert.rejects(submit('mallory'), /already claimed/)
  await assert.rejects(submit(), /pending/)
  await writeFile(join(source, 'index.html'), 'later edit')
  const review = await command('build', id)
  await assert.rejects(command('publish', id, output), /Only approved/)
  await assert.rejects(command('approve', id, 'wrong', 'ok'), /reviewed digest/)
  const iconPath = join(queue, id, 'candidate.png')
  const icon = await readFile(iconPath)
  await writeFile(iconPath, 'changed')
  await assert.rejects(command('approve', id, review.reviewDigest, 'ok'), /icon changed/)
  await writeFile(iconPath, icon)
  await command('approve', id, review.reviewDigest, 'Checked source and preview')
  await writeFile(iconPath, 'changed')
  await assert.rejects(command('publish', id, output), /icon changed/)
  await writeFile(iconPath, icon)
  const candidate = join(queue, id, 'candidate.studio.json')
  const original = await readFile(candidate)
  await writeFile(candidate, '{}')
  await assert.rejects(command('publish', id, output), /bytes changed/)
  await writeFile(candidate, original)
  await assert.rejects(command('publish', id, queue), /separate/)
  const job = await command('publish', id, output)
  assert.equal(job.status, 'published')
  const { apps: [release] } = JSON.parse(await readFile(join(output, 'catalog.json')))
  assert.equal(release.root, review.build.entry.root)
  assert.equal(release.publisherId, 'alice')
  assert.deepEqual(await readFile(join(output, 'icons', release.iconSha256 + '.png')), icon)
  assert.deepEqual(release.tagIds, ['books'])
  assert.deepEqual(await readFile(join(output, release.file)), original)
  const { files } = JSON.parse(original)
  assert.deepEqual(Object.keys(files).sort(), ['counter.js', 'index.html', 'manifest.json'])
  assert.match(files['index.html'], /counter\.js/)
  await assert.rejects(command('reject', id, 'too late'))
})

test('submission validates terms, tags, ID, data version, ownership and frozen input', async t => {
  const { command, submit, queue, source, listing, manifest } = await fixture(t)
  await assert.rejects(command('submit', 'alice', 'old-terms', source, listing), /terms/)
  await writeFile(listing, '{"tagIds":["unknown"]}')
  await assert.rejects(submit(), /tag/)
  await writeFile(listing, '{"tagIds":[]}')
  for (const patch of [{ id: 'studio.todo' }, { dataVersion: 0 }, { permissions: ['data.read'] }]) {
    await writeFile(join(source, 'manifest.json'), JSON.stringify({ ...manifest, ...patch }))
    await assert.rejects(submit(), /Reserved|manifest/)
  }
  await writeFile(join(source, 'manifest.json'), JSON.stringify(manifest))
  const { submissionId: id } = await submit()
  await writeFile(join(queue, id, 'listing.json'), '{"tagIds":["books"]}')
  await assert.rejects(command('build', id), /inputs changed/)
  await command('reject', id, 'Metadata changed')
  await assert.rejects(submit('other'), /claimed/)
  assert.notEqual((await submit()).submissionId, id)
})

test('self-review cannot approve a candidate', async t => {
  const { command, submit } = await fixture(t)
  const { submissionId: id } = await submit('admin')
  const review = await command('build', id)
  await assert.rejects(command('approve', id, review.reviewDigest, 'ok'), /Self-review/)
})

test('no npm fallback on host and no unsafe output paths', async t => {
  const { command, submit, source } = await fixture(t)
  await writeFile(join(source, 'package.json'), '{"scripts":{"build":"exit 1"}}')
  await assert.rejects(submit(), /lockfile/)
  await writeFile(join(source, 'package-lock.json'), '{}')
  const { submissionId: id } = await submit()
  await assert.rejects(command('build', id), /isolated builder/)
  for (const path of ['../item.js', 'a/../../out', 'C:/a', 'index.html', 'Index.html', 'bad\\name', 'AUX.js']) {
    assert.throws(() => outputFiles([['index.html', ''], [path, '']]), /path/)
  }
})
