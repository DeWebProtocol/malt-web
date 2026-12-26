import { lstat, mkdir, readFile, readdir, rename, unlink, writeFile } from 'node:fs/promises'
import { createHash, randomUUID } from 'node:crypto'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { compareVersions, validateCatalog } from '../format.mjs'
import { parseRelease, releaseLimit, transportLimit, unpackRelease } from '../release.mjs'
import { releaseRoot } from './release-root.mjs'

const decoder = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true })
const digest = bytes => createHash('sha256').update(bytes).digest('hex')

async function text(path, limit, optional = false) {
  let stat
  try { stat = await lstat(path) } catch (err) {
    if (optional && err.code === 'ENOENT') return
    throw err
  }
  if (!stat.isFile() || stat.size > limit) throw new Error('Invalid or oversized file ' + path)
  return decoder.decode(await readFile(path))
}

export async function pack(directory) {
  const files = Object.create(null)
  let remaining = releaseLimit
  const add = (path, value) => {
    remaining -= Buffer.byteLength(value)
    if (remaining < 0 || Object.keys(files).length >= 128) throw new Error('Studio release too large')
    files[path] = value.replaceAll('\r\n', '\n')
  }
  add('manifest.json', await text(join(directory, 'manifest.json'), 256 * 1024))
  const initial = await text(join(directory, 'initial.json'), remaining, true)
  if (initial !== undefined) add('initial.json', initial)
  let visited = 0
  async function collect(folder, prefix) {
    if (++visited > 128 || !(await lstat(folder)).isDirectory()) throw new Error('Invalid release directory')
    for (const name of (await readdir(folder)).sort()) {
      const path = join(folder, name)
      const key = prefix + name
      if (!prefix && name.endsWith('.studio.json')) continue
      if ((await lstat(path)).isDirectory()) {
        await collect(path, key + '/')
      } else if (key === 'manifest.json' || key === 'initial.json') {
        if (files[key] !== (await text(path, releaseLimit)).replaceAll('\r\n', '\n')) throw new Error('Build changed ' + key)
      } else {
        add(key, await text(path, remaining))
      }
    }
  }
  await collect(join(directory, 'dist'), '')
  const { manifest } = unpackRelease({ files })
  const listing = JSON.parse(await text(join(directory, 'listing.json'), 65536, true) ?? '{}')
  const bytes = JSON.stringify({ files })
  if (Buffer.byteLength(bytes) > transportLimit) throw new Error('Transport exceeds the release limit')
  const root = await releaseRoot(files)
  const entry = { manifest, root, file: root + '.studio.json', sha256: digest(bytes),
    publisherId: 'studio', tagIds: listing.tagIds ?? [], releaseNotes: listing.releaseNotes ?? '', status: 'published' }
  validateCatalog({ api: 1, apps: [entry] })
  return { bytes, entry }
}

export async function publishReleases(releases, output) {
  await mkdir(output, { recursive: true })
  const lock = join(output, '.publishing')
  await writeFile(lock, '', { flag: 'wx' })
  try {
    const path = join(output, 'catalog.json')
    const old = await text(path, 256 * 1024, true)
    const catalog = old === undefined ? { api: 1, apps: [] } : validateCatalog(JSON.parse(old))
    const batch = new Set()
    for (const { entry, bytes } of releases) {
      validateCatalog({ api: 1, apps: [entry] })
      const { id, version } = entry.manifest
      if (batch.has(id + '@' + version)) throw new Error('Duplicate app version')
      batch.add(id + '@' + version)
      const existing = catalog.apps.find(a => a.manifest.id === id && a.manifest.version === version)
      if (existing && JSON.stringify(existing) !== JSON.stringify(entry)) throw new Error('Published versions are immutable')
      const { pkg, files } = parseRelease(Buffer.from(bytes))
      if (digest(bytes) !== entry.sha256 || JSON.stringify(pkg.manifest) !== JSON.stringify(entry.manifest) ||
          await releaseRoot(files) !== entry.root) throw new Error('Invalid release bytes or root')
      if (!existing) catalog.apps.push(entry)
    }
    validateCatalog(catalog)
    catalog.apps.sort((a, b) => a.manifest.id.localeCompare(b.manifest.id) ||
      compareVersions(b.manifest.version, a.manifest.version))
    // Never expose a new index until all immutable files exist. Never replace
    // an old release, even if a prior publication stopped before switching.
    for (const { entry, bytes } of releases) {
      const file = join(output, entry.file)
      const previous = await text(file, transportLimit, true)
      if (previous !== undefined) {
        if (digest(previous) !== entry.sha256) throw new Error('Existing release content differs')
        continue
      }
      const pending = join(output, '.' + randomUUID())
      await writeFile(pending, bytes, { flag: 'wx' })
      await rename(pending, file)
    }
    for (const entry of catalog.apps) {
      if (digest(await text(join(output, entry.file), transportLimit)) !== entry.sha256) {
        throw new Error('Published release unavailable')
      }
    }
    const pending = join(output, '.' + randomUUID())
    await writeFile(pending, JSON.stringify(catalog), { flag: 'wx' })
    await rename(pending, path)
    return catalog
  } finally {
    await unlink(lock)
  }
}

export async function writeCatalog(directories, output) {
  const releases = []
  for (const directory of directories) releases.push(await pack(directory))
  return publishReleases(releases, output)
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const [directory, output, ...extra] = process.argv.slice(2)
  if (!directory || extra.length || (output && !output.endsWith('.studio.json'))) {
    throw new Error('Usage: node tools/pack.mjs <app-directory> [output.studio.json]')
  }
  const { bytes, entry } = await pack(directory)
  const file = output || join(directory, entry.manifest.id + '.studio.json')
  await mkdir(dirname(file), { recursive: true })
  await writeFile(file, bytes)
  console.log(entry.root, file)
}
