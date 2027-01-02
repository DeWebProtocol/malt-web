import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  packageDigest, validateCatalog, validateLock, validateManifest, validatePackage
} from '../../studio-apps/format.mjs'
import { parseRelease } from '../../studio-apps/release.mjs'
import { dataChanges, hasAppLayout, installation, readApplication } from '../src/apps/bucket.mjs'
import {
  approvalIdentity, availableUpdate, checkInstall, createApprovals, findRelease,
  getCatalog, getIcon, getPackage, inspectPackage, inspectRelease, pickerReleases
} from '../src/apps/packages.mjs'
import { migrationPlan, prepareMigration } from '../src/apps/migration.mjs'
import { releaseRoot } from '../src/apps/release-root.mjs'

// Only the directory writer is stubbed. tests/wasm/studio-release.mjs checks real roots.
vi.mock('../src/apps/release-root.mjs', () => ({
  isReleaseRoot: value => /^b[a-z]{32}$/.test(value),
  releaseRoot: vi.fn()
}))

const bytes = object => new TextEncoder().encode(JSON.stringify(object))
const manifest = {
  id: 'example.books', version: '0.0.1', api: 1, name: 'Books', description: 'Reading list',
  entry: 'index.html', dataVersion: 1
}
const initial = { 'books/today.json': ['Dune'] }
const files = {
  'manifest.json': JSON.stringify(manifest),
  'index.html': '<link rel="stylesheet" href="./assets/main.css"><p>Read</p><script type="module" src="assets/main.js"></script>',
  'assets/main.css': 'p { color: teal }',
  'assets/main.js': 'document.title = "Books"',
  'initial.json': JSON.stringify(initial)
}
const root = 'b' + 'a'.repeat(32)
const otherRoot = 'b' + 'b'.repeat(32)
const entry = {
  manifest, root, sha256: await packageDigest({ files }), file: root + '.studio.json',
  publisherId: 'example', tagIds: ['reading'], releaseNotes: 'First release', status: 'published'
}
const lock = { id: manifest.id, version: manifest.version, root }
const pkg = parseRelease(bytes({ files })).pkg
const snapshot = {
  pkg, source: 'store', publisherId: entry.publisherId, release: root, sha256: entry.sha256,
  root: 'chosen', records: initial
}
const oldFields = { ...manifest }
delete oldFields.dataVersion
const embedded = { manifest: { ...oldFields, permissions: ['data.read', 'data.write'] }, html: '<p>Read</p>', initial }
const oldDigest = await packageDigest(embedded)
const commit = (...changes) => ({ type: 'commit', root: 'chosen', id: '1', changes })
const catalog = (...apps) => ({ api: 1, apps })
const newer = {
  ...entry, manifest: { ...manifest, version: '0.0.10' }, root: otherRoot, file: otherRoot + '.studio.json'
}

function downloads(...objects) {
  const fetch = vi.spyOn(globalThis, 'fetch').mockRejectedValue(new Error('Unexpected network request'))
  for (const object of objects) fetch.mockResolvedValueOnce(new Response(bytes(object)))
  return fetch
}

function reader(binding, oldPackage) {
  const entries = [{ name: 'app.json', kind: 'file' }, { name: 'data', kind: 'dir' }]
  if (oldPackage) entries.push({ name: 'app', kind: 'dir' })
  const storage = {
    'app.json': bytes(binding),
    'data/books/today.json': bytes(['Foundation'])
  }
  if (oldPackage) storage['app/package.json'] = bytes(oldPackage)
  return {
    entries,
    readDirectory: path => path === 'data' ? [{ name: 'books', kind: 'dir' }] : [{ name: 'today.json', kind: 'file' }],
    readFile: vi.fn(path => storage[path])
  }
}

afterEach(() => {
  vi.unstubAllEnvs()
  releaseRoot.mockReset()
})

describe('Studio releases', () => {
  it('limits icon requests to a catalog-relative digest path and rejects mismatched or non-PNG bytes', async () => {
    vi.stubEnv('VITE_STUDIO_APP_CATALOG', 'https://apps.example/releases/catalog.json')
    const svg = '<svg/>'
    const icon = await packageDigest(svg)
    const fetch = downloads(svg, svg)
    const signal = new AbortController().signal
    await expect(getIcon('https://example.com/icon.png', signal)).rejects.toThrow(/digest/)
    expect(fetch).not.toHaveBeenCalled()
    await expect(getIcon('0'.repeat(64), signal)).rejects.toThrow(/digest mismatch/)
    await expect(getIcon(icon, signal)).rejects.toThrow(/PNG/)
    const [url, options] = fetch.mock.calls[1]
    expect(url.href).toBe('https://apps.example/releases/icons/' + icon + '.png')
    expect(options).toMatchObject({ credentials: 'omit', redirect: 'error', referrerPolicy: 'no-referrer' })
    expect(() => validateCatalog(catalog({ ...entry, iconSha256: '../icon.png' }))).toThrow()
    expect(() => validateCatalog(catalog({ ...entry, iconUrl: 'https://example.com/image.svg' }))).toThrow()
  })

  it.each(['', 'https://apps.example/apps/catalog.json'])('downloads verified code without account credentials (%j)', async setting => {
    vi.stubEnv('VITE_STUDIO_APP_CATALOG', setting)
    const url = setting || location.origin + '/studio-apps/catalog.json'
    // Distinct immutable releases exercise both locations even with the verified-code cache.
    const selected = setting ? newer : entry
    const content = { files: { ...files, 'manifest.json': JSON.stringify(selected.manifest) } }
    const release = { ...selected, iconSha256: 'f'.repeat(64), releaseNotes: 'Verified download', sha256: await packageDigest(content) }
    const fetch = downloads(catalog(release), content, catalog(release), catalog({ ...release, status: 'revoked' }))
    releaseRoot.mockResolvedValueOnce(selected.root)
    const [item] = await getCatalog()
    const app = await getPackage(item)
    expect(app).toMatchObject({ source: 'store', publisherId: 'example', release: selected.root, sha256: release.sha256 })
    expect(app.iconSha256).toBe(release.iconSha256)
    expect(app.pkg.html).toContain('<style>p { color: teal }</style>')
    expect(app.pkg.html).toContain('<script type="module">document.title = "Books"</script>')
    expect(releaseRoot).toHaveBeenCalledWith(content.files)
    expect(fetch.mock.calls.map(([url]) => url.href)).toEqual([url, new URL(release.file, url).href])
    expect((await checkInstall(app)).release).toBe(selected.root)
    await expect(checkInstall(app)).rejects.toThrow(/withdrawn/)
    for (const [request, options] of fetch.mock.calls) {
      expect(options).toMatchObject({ credentials: 'omit', redirect: 'error', referrerPolicy: 'no-referrer' })
      expect(options.cache).toBe(request.href === url ? 'no-store' : 'default')
    }
  })

  it('orders versions numerically and restricts updates to compatible releases by the original publisher', async () => {
    const v9 = { ...entry, root: 'b' + 'c'.repeat(32), manifest: { ...manifest, version: '0.0.9' } }
    v9.file = v9.root + '.studio.json'
    downloads(catalog(entry, v9, newer))
    const entries = await getCatalog()
    expect(entries).toEqual([newer, v9, entry])
    expect(pickerReleases(entries)).toEqual([newer])
    expect(pickerReleases(entries, snapshot)).toEqual(entries)
    const another = { ...entry, manifest: { ...manifest, id: 'other.books' } }
    expect(pickerReleases([{ ...newer, status: 'unlisted' }, v9, entry, another])).toEqual([v9, another])
    expect(pickerReleases([{ ...newer, status: 'revoked' }, entry])).toEqual([entry])
    expect(availableUpdate([v9, newer, entry], snapshot)).toBe(newer)
    for (const candidate of [
      entry, { ...newer, status: 'unlisted' }, { ...newer, status: 'revoked' },
      { ...newer, publisherId: 'other' }, { ...newer, manifest: { ...newer.manifest, dataVersion: 2 } },
      { ...newer, manifest: { ...newer.manifest, id: 'example.other' } }
    ]) expect(availableUpdate([candidate], snapshot)).toBeUndefined()
    for (const source of ['local', 'embedded']) {
      expect(availableUpdate([newer], { ...snapshot, source })).toBeUndefined()
    }
    expect(findRelease([entry, newer], lock)).toBe(entry)
    expect(findRelease([{ ...entry, status: 'unlisted' }], lock).status).toBe('unlisted')
    expect(() => findRelease([entry], { ...lock, root: otherRoot })).toThrow(/changed/)
    expect(() => findRelease([{ ...entry, status: 'revoked' }], lock)).toThrow(/withdrawn/)
    await expect(getPackage({ ...entry, status: 'revoked' })).rejects.toThrow(/withdrawn/)
  })

  it('rejects duplicate versions, reused roots, foreign URLs, invalid tags and publisher changes', async () => {
    for (const item of [
      { ...newer, manifest }, { ...newer, root, file: entry.file },
      { ...newer, file: 'https://foreign.example/other' }, { ...newer, publisherId: 'another' },
      { ...newer, tagIds: ['reading', 'reading'] }, { ...newer, tagIds: ['bad/name'] },
      { ...newer, status: 'draft' }
    ]) expect(() => validateCatalog(catalog(entry, item))).toThrow()
    const unsupported = 'b' + '2'.repeat(32)
    downloads(catalog({ ...entry, root: unsupported, file: unsupported + '.studio.json' }))
    await expect(getCatalog()).rejects.toThrow(/Unsupported/)
  })

  it('verifies release bytes, manifest and immutable root independently', async () => {
    const payload = bytes({ files })
    await expect(inspectRelease(bytes({ files: { ...files, 'assets/main.js': 'unexpected' } }), entry)).rejects.toThrow(/digest/)
    await expect(inspectRelease(payload, { ...entry, manifest: newer.manifest })).rejects.toThrow(/metadata/)
    expect(releaseRoot).not.toHaveBeenCalled()
    releaseRoot.mockResolvedValueOnce(otherRoot)
    await expect(inspectRelease(payload, entry)).rejects.toThrow(/pinned root/)
    const unlisted = { ...entry, status: 'unlisted' }
    downloads(catalog(unlisted), catalog(entry), catalog(entry))
    await expect(checkInstall(snapshot)).rejects.toThrow(/Recheck/)
    await expect(checkInstall({ ...snapshot, publisherId: 'other' })).rejects.toThrow(/Recheck/)
    await expect(checkInstall({ ...snapshot, sha256: oldDigest })).rejects.toThrow(/Recheck/)
  })

  it('requires bounded local resources and a manifest with no application-level permissions', () => {
    const minimal = { 'manifest.json': JSON.stringify(manifest), 'index.html': '<p>Hello</p>' }
    expect(parseRelease(bytes({ files: minimal })).pkg.initial).toEqual({})
    for (const patch of [
      { entry: '../file' }, { api: 2 }, { permissions: ['data.read'] }, { dataVersion: 0 },
      { dataVersion: 1.5 }, { version: '0.01.2' }, { id: 'x/y' }
    ]) expect(() => validateManifest({ ...manifest, ...patch })).toThrow()
    for (const change of [
      { '../foo.js': 'alert(0)' }, { 'initial.json': '{"../app.json":false}' },
      { 'index.html': '<script src="https://other.example/entry.js"></script>' },
      { 'index.html': '<script src="../entry.js"></script>' },
      { 'index.html': '<script src="assets/missing.js"></script>' },
      { 'assets/main.css': '@import "other.css";' }, { 'next.html': '<p>Other</p>' }
    ]) expect(() => parseRelease(bytes({ files: { ...files, ...change } }))).toThrow()
    expect(() => parseRelease(new Uint8Array([239, 187, 191, ...bytes({ files })]))).toThrow()
    expect(() => parseRelease(new TextEncoder().encode(JSON.stringify({ files }, null, 2)))).toThrow(/canonical/)
  })

  it('scopes launch approvals to origin, profile, Bucket, source, publisher and exact code', () => {
    const scope = { baseURL: 'https://studio.example/api', profile: 't/alice', bucketID: 'one' }
    const approvals = createApprovals()
    localStorage.clear()
    const id = approvalIdentity(snapshot)
    expect(approvals.has(scope, id)).toBe(false)
    approvals.grant(scope, id)
    expect(createApprovals().has(scope, id)).toBe(true)
    for (const patch of [{ source: 'local' }, { publisherId: 'other' }, { release: otherRoot }, { sha256: oldDigest }]) {
      expect(approvals.has(scope, approvalIdentity({ ...snapshot, ...patch }))).toBe(false)
    }
    for (const key of Object.keys(scope)) expect(approvals.has({ ...scope, [key]: 'other' }, id)).toBe(false)
    expect(approvalIdentity({ source: 'embedded', sha256: oldDigest })).toBe(oldDigest)
    const other = { ...scope, bucketID: 'two' }
    approvals.grant(other, id)
    approvals.grant(scope, oldDigest)
    expect(createApprovals().revoke(scope)).toBe(true)
    expect(approvals.has(scope, id)).toBe(false)
    expect(approvals.has(scope, oldDigest)).toBe(false)
    expect(approvals.has(other, id)).toBe(true)
  })
})

describe('Studio application data', () => {
  it('overlaps host data reads with the catalog check but never opens a revoked release', async () => {
    const view = reader(lock)
    const response = Promise.withResolvers()
    vi.spyOn(globalThis, 'fetch').mockReturnValueOnce(response.promise)
    const opening = readApplication(view)
    await vi.waitFor(() => expect(view.readFile).toHaveBeenCalledWith('data/books/today.json'))
    response.resolve(Response.json(catalog({ ...entry, status: 'revoked' })))
    await expect(opening).rejects.toThrow(/withdrawn/)
  })

  it('installs only a three-field binding and initial records, reopening from the pinned store release', async () => {
    const install = installation(snapshot)
    expect(install.files.map(file => file.path)).toEqual(['app.json', 'data/books/today.json'])
    expect(JSON.parse(await install.files[0].file.text())).toEqual(lock)
    expect(JSON.parse(await install.files[1].file.text())).toEqual(['Dune'])
    expect(install.deletions).toEqual([])
    expect(hasAppLayout([{ name: 'app.json', kind: 'file' }])).toBe(true)
    const view = reader(lock)
    downloads(catalog(entry, newer), { files })
    releaseRoot.mockResolvedValue(root)
    const app = await readApplication(view)
    expect(app).toMatchObject({ source: 'store', release: root, pkg, update: newer,
      records: { 'books/today.json': ['Foundation'] }, directories: new Set(['books']) })
    expect(view.readFile.mock.calls).toEqual([['app.json'], ['data/books/today.json']])
  })

  it('treats unrelated files as data and rejects malformed bindings before loading code', async () => {
    expect(hasAppLayout([{ name: 'app.json', kind: 'dir' }])).toBe(false)
    expect(await readApplication(reader({ name: 'personal' }))).toBeNull()
    for (const patch of [{ id: 'x/y' }, { version: '3' }, { root: 'https://other.example' }, { permissions: [] }]) {
      const invalid = { ...lock, ...patch }
      expect(() => validateLock(invalid)).toThrow()
      await expect(readApplication(reader(invalid))).rejects.toThrow(/binding/)
    }
    const invalidData = { ...reader(lock), readDirectory: () => [{ name: '../app.json', kind: 'file' }] }
    downloads(catalog(entry), { files })
    releaseRoot.mockResolvedValue(root)
    await expect(readApplication(invalidData)).rejects.toThrow(/relative/)
  })

  it('changes only the binding for an update and rejects other apps, publishers, formats or sources', async () => {
    const candidate = { ...snapshot, pkg: { ...pkg, manifest: newer.manifest, initial: { 'books/today.json': [] } }, release: otherRoot }
    const update = installation(candidate, snapshot)
    expect(update.files.map(f => f.path)).toEqual(['app.json'])
    expect(JSON.parse(await update.files[0].file.text())).toEqual({ ...lock, version: '0.0.10', root: otherRoot })
    expect(update.deletions).toEqual([])
    for (const replacement of [
      snapshot, { ...candidate, source: 'local' }, { ...candidate, publisherId: 'other' },
      { ...candidate, pkg: { ...pkg, manifest: { ...newer.manifest, id: 'example.other' } } },
      { ...candidate, pkg: { ...pkg, manifest: { ...newer.manifest, dataVersion: 2 } } }
    ]) expect(() => installation(replacement, snapshot)).toThrow()
    expect(() => installation(candidate, { ...snapshot, source: 'embedded' })).toThrow()
  })

  it('checks each format step and commits migrated records and the new binding against one snapshot', async () => {
    expect(validateManifest(oldFields)).toEqual(manifest)
    const target = { ...snapshot, release: otherRoot, pkg: parseRelease(bytes({ files: {
      ...files, 'manifest.json': JSON.stringify({ ...newer.manifest, dataVersion: 3 }),
      'migrations/1-2.js': 'first', 'migrations/2-3.js': 'second'
    } })).pkg }
    const calls = []
    const migration = await prepareMigration(snapshot, target, ({ draft, from, to, code }) => {
      calls.push([from, to, code])
      draft['books/today.json'].push(code)
      draft['books/added.json'] = to
      return draft
    })
    expect(calls).toEqual([[1, 2, 'first'], [2, 3, 'second']])
    expect(snapshot.records['books/today.json']).toEqual(['Dune'])
    const { files: updates } = installation(target, snapshot, migration)
    expect(updates.map(item => item.path)).toEqual(['app.json', 'data/books/today.json', 'data/books/added.json'])
    expect(JSON.parse(await updates[1].file.text())).toEqual(['Dune', 'first', 'second'])
    expect(() => installation(target, { ...snapshot, root: 'moved' }, migration)).toThrow(/snapshot/)
    expect(installation(target).files).toHaveLength(2)
    expect(await prepareMigration(target, target)).toBeUndefined()
    expect(() => migrationPlan(target, snapshot)).toThrow(/downgrade/)
    await expect(prepareMigration(snapshot, target, () => ({ '../app.json': false }))).rejects.toThrow(/relative/)
    delete target.pkg.migrations['2-3']
    expect(() => migrationPlan(snapshot, target)).toThrow(/Missing/)
    target.pkg.migrations['1-3'] = 'direct'
    expect(migrationPlan(snapshot, target)).toEqual([{ from: 1, to: 3, code: 'direct' }])
    expect(() => migrationPlan(snapshot, { ...target, source: 'local' })).toThrow()
    expect(() => parseRelease(bytes({ files: { ...files, 'migrations/2-1.js': 'downgrade' } }))).toThrow()
  })

  it('keeps a local preview scoped to a matching store binding or a clean data-only test Bucket', async () => {
    releaseRoot.mockResolvedValue(otherRoot)
    const local = await inspectRelease(bytes({ files }))
    expect(local.source).toBe('local')
    await expect(checkInstall(local)).rejects.toThrow(/Local/)
    expect(() => installation(local)).toThrow(/catalog/)
    const test = { ...reader(null), entries: [{ name: 'data', kind: 'dir' }], local }
    expect(await readApplication(test)).toMatchObject({ source: 'local', records: { 'books/today.json': ['Foundation'] } })
    await expect(readApplication({ ...test, entries: [...test.entries, { name: 'notes', kind: 'dir' }] })).rejects.toThrow(/preview/)
    // Always consult the store, even for local builds and previously cached releases.
    const fetch = vi.spyOn(globalThis, 'fetch').mockImplementation(async url =>
      new Response(bytes(url.pathname.endsWith('catalog.json') ? catalog(entry) : { files })))
    releaseRoot.mockResolvedValue(root)
    const attached = { ...local, boundRoot: root }
    expect(await readApplication({ ...reader(lock), local: attached })).toMatchObject({ source: 'local', release: otherRoot })
    for (const mismatch of [
      { ...attached, boundRoot: otherRoot },
      { ...attached, pkg: { ...pkg, manifest: { ...manifest, id: 'example.other' } } },
      { ...attached, pkg: { ...pkg, manifest: { ...manifest, dataVersion: 2 } } }
    ]) await expect(readApplication({ ...reader(lock), local: mismatch })).rejects.toThrow(/preview/)
    fetch.mockResolvedValueOnce(new Response(bytes(catalog({ ...entry, status: 'revoked' }))))
    await expect(readApplication({ ...reader(lock), local: attached })).rejects.toThrow(/withdrawn/)
  })

  it('retains verified embedded installations without conferring store identity', async () => {
    const binding = { id: manifest.id, version: manifest.version, sha256: oldDigest }
    const app = await readApplication(reader(binding, embedded))
    expect(app).toMatchObject({ source: 'embedded', pkg: embedded, sha256: oldDigest, records: { 'books/today.json': ['Foundation'] } })
    const changed = { ...embedded, html: 'replacement' }
    await expect(readApplication(reader(binding, changed))).rejects.toThrow(/digest/)
    await expect(readApplication(reader({ ...binding, id: 'example.other' }, embedded))).rejects.toThrow(/lock/)
    await expect(inspectPackage(new Uint8Array([239, 187, 191, ...bytes(embedded)]), oldDigest)).rejects.toThrow()
    for (const permissions of [['data.write'], ['data.read', 'sign'], ['data.read', 'data.read']]) {
      expect(() => validatePackage({ ...embedded, manifest: { ...oldFields, permissions } })).toThrow()
    }
    expect(() => validatePackage({ ...embedded, initial: { '../app.json': null } })).toThrow()
    expect(() => validatePackage({ ...embedded, html: 'x'.repeat(2 * 1024 ** 2) })).toThrow()
    const edit = commit({ path: 'one.json', value: 1 })
    const first = dataChanges({ ...app, root: 'chosen' }, edit)
    const second = dataChanges({ ...app, root: 'chosen' }, edit)
    expect(first.files.map(f => f.path)).toEqual(['data/one.json', 'app/revision.json'])
    expect(await first.files[1].file.text()).not.toBe(await second.files[1].file.text())
    expect(() => dataChanges({ ...app, root: 'chosen', pkg: { manifest: { permissions: ['data.read'] } } }, edit)).toThrow(/Read-only/)
  })

  it('handles repeated references, rejects cycles and counts retained empty directories', () => {
    const shared = { x: 1 }
    const update = value => commit({ path: 'folder/file.json', value })
    expect(dataChanges(snapshot, update([shared, shared])).files[0].path).toBe('data/folder/file.json')
    shared.self = shared
    expect(() => dataChanges(snapshot, update(shared))).toThrow()
    const directories = new Set(Array.from({ length: 1536 }, (_, i) => String(i)))
    expect(() => dataChanges({ ...snapshot, directories }, update(42))).toThrow(/directories/)
  })

  it('limits edits to the current data snapshot, with no revision marker or binding writes', () => {
    const msg = commit({ path: 'books/today.json', delete: true }, { path: 'count.json', value: 2 })
    expect(dataChanges(snapshot, msg)).toMatchObject({
      files: [{ path: 'data/count.json' }],
      deletions: [{ path: 'data/books/today.json', kind: 'delete-path', expectedKind: 'file' }]
    })
    expect(dataChanges(snapshot, commit({ path: 'app.json', value: 2 })).files.map(f => f.path)).toEqual(['data/app.json'])
    expect(dataChanges(snapshot, commit({ path: 'books/today.json', value: ['Dune'] }))).toEqual({ files: [], deletions: [] })
    expect(() => dataChanges(snapshot, { ...msg, root })).toThrow(/stale/)
    expect(() => dataChanges(snapshot, { ...msg, bucket: 'other' })).toThrow()
    for (const path of ['../app.json', '/app.json', 'foo\\bad.json', 'a/b/c/d/e.json', 'x%2fy.json', '@hidden.json']) {
      expect(() => dataChanges(snapshot, commit({ path, value: 2 }))).toThrow()
    }
    for (const value of [new Date(), Infinity, undefined, new Map(), 'x'.repeat(65536)]) {
      expect(() => dataChanges(snapshot, commit({ path: 'b.json', value }))).toThrow()
    }
    expect(() => dataChanges(snapshot, commit(...msg.changes, ...msg.changes))).toThrow()
    expect(() => dataChanges(snapshot, commit({ path: 'a.json', value: 1, delete: true }))).toThrow()
    expect(() => dataChanges(snapshot, commit(...Array.from({ length: 512 }, (_, i) => ({ path: i + '.json', value: 0 }))))).toThrow()
  })
})
