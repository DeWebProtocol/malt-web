// Run on reviewed artifacts only. The S3 publisher checks out this helper and
// the shared format definitions; no project scripts or WASM run with credentials.
import { createHash } from 'node:crypto'
import { execFileSync } from 'node:child_process'
import { lstat, mkdir, readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { isDeepStrictEqual } from 'node:util'
import { catalogLimit, compareVersions, hasFields, iconLimit, iconPath, validateCatalog, validateIcon } from '../studio-apps/format.mjs'
import { parseRelease, transportLimit } from '../studio-apps/release.mjs'

const index = 'catalog.json'
const digest = bytes => createHash('sha256').update(bytes).digest('hex')
const decoder = new TextDecoder('utf8', { fatal: true })

async function regular(path, limit) {
  const file = await lstat(path)
  if (!file.isFile() || file.size > limit) throw new Error('Invalid or oversized Studio file ' + path)
  return readFile(path)
}

async function readIndex(path, previous = false) {
  const catalog = JSON.parse(decoder.decode(await regular(path, catalogLimit)))
  // Pre-store installations carry the complete package in their own Bucket.
  // A checksum is never a directory Root, nor evidence of store approval.
  if (previous && catalog?.api === 1 && Array.isArray(catalog.apps) && catalog.apps.every(a =>
    hasFields(a, ['manifest', 'sha256', 'file']) && /^[0-9a-f]{64}$/.test(a.sha256) &&
    a.file === a.sha256 + '.studio.json')) return []
  return validateCatalog(catalog).apps
}

export function mergeCatalog(fresh, history) {
  validateCatalog({ api: 1, apps: fresh })
  validateCatalog({ api: 1, apps: history })
  if (!fresh.length) throw new Error('Refusing to publish an empty catalog')
  // Keep existing Counter bindings readable after retiring the sample.
  const apps = history.map(entry =>
    entry.manifest.id === 'example.counter' && entry.publisherId === 'studio' && entry.status === 'published'
      ? { ...entry, status: 'unlisted' }
      : entry)
  for (const entry of fresh) {
    const { id, version } = entry.manifest
    const prior = apps.find(a => a.manifest.id === id && a.manifest.version === version)
    if (!prior) {
      apps.push(entry)
    } else if (prior.root !== entry.root || prior.sha256 !== entry.sha256 ||
               (prior.iconSha256 && entry.iconSha256 && prior.iconSha256 !== entry.iconSha256) ||
               prior.publisherId !== entry.publisherId || !isDeepStrictEqual(prior.manifest, entry.manifest)) {
      throw new Error('Release changed for ' + id + '@' + version + '. Restore its published bytes or bump the version.')
    } else {
      // Allow a first reviewed icon for an unchanged, previously iconless
      // package. Never drop an existing digest or restore a withdrawn release.
      const next = { ...prior }
      if (entry.iconSha256) next.iconSha256 = entry.iconSha256
      if (entry.status === 'revoked' || (entry.status === 'unlisted' && prior.status === 'published')) {
        next.status = entry.status
      }
      apps[apps.indexOf(prior)] = next
    }
  }
  apps.sort((a, b) => a.manifest.id.localeCompare(b.manifest.id) ||
    compareVersions(b.manifest.version, a.manifest.version))
  return validateCatalog({ api: 1, apps })
}

async function readArtifact(dir, entry) {
  const bytes = await regular(join(dir, entry.file), transportLimit)
  if (digest(bytes) !== entry.sha256) throw new Error('Studio digest mismatch for ' + entry.file)
  const { pkg, files } = parseRelease(bytes)
  if (!isDeepStrictEqual(pkg.manifest, entry.manifest)) throw new Error('Studio manifest mismatch for ' + entry.file)
  return { files, bytes }
}

async function readIcon(dir, hash) {
  if (!(await lstat(join(dir, 'icons'))).isDirectory()) throw new Error('Invalid Studio icon directory')
  const png = await regular(join(dir, iconPath(hash)), iconLimit)
  if (digest(png) !== hash) throw new Error('Studio icon digest mismatch')
  validateIcon(png)
  return png
}

export async function stageCatalog(source, output, previous) {
  const fresh = await readIndex(join(source, index))
  const history = previous ? await readIndex(join(previous, index), true) : []
  const catalog = mergeCatalog(fresh, history)
  const { createReleaseWriter, releaseRoot } = await import('../studio-apps/tools/release-root.mjs')
  const writer = await createReleaseWriter()
  try {
    await mkdir(output)
    const icons = new Set()
    for (const entry of catalog.apps) {
      const dir = fresh.some(a => a.root === entry.root) ? source : previous
      const { files, bytes } = await readArtifact(dir, entry)
      if (await releaseRoot(files, writer) !== entry.root) throw new Error('Studio Root mismatch for ' + entry.file)
      await writeFile(join(output, entry.file), bytes, { flag: 'wx' })
      const hash = entry.iconSha256
      if (hash && !icons.has(hash)) {
        const iconDir = fresh.some(item => item.iconSha256 === hash) ? source : previous
        const png = await readIcon(iconDir, hash)
        if (!icons.size) await mkdir(join(output, 'icons'))
        await writeFile(join(output, iconPath(hash)), png, { flag: 'wx' })
        icons.add(hash)
      }
    }
    await writeFile(join(output, index), JSON.stringify(catalog), { flag: 'wx' })
  } finally {
    writer.terminate()
  }
}

// Distinguish a first publication from denied access or a transient failure.
// Conditions on every object prevent concurrent runs from replacing a package
// or dropping a recently added entry, even if another publisher is active.
export async function publishCatalog(source, destination, scratch, aws = callS3) {
  const match = /^s3:\/\/([a-z0-9.-]+)\/([A-Za-z0-9._-]+(?:\/[A-Za-z0-9._-]+)*)$/.exec(destination)
  if (!match || match[2].split('/').some(s => s === '.' || s === '..')) throw new Error('Invalid Studio destination')
  const [, bucket, prefix] = match
  const location = file => ['--bucket', bucket, '--key', prefix + '/' + file]
  const fresh = await readIndex(join(source, index))
  const icons = new Set(fresh.map(entry => entry.iconSha256).filter(Boolean))
  for (const hash of icons) await readIcon(source, hash)
  for (const entry of fresh) await readArtifact(source, entry)
  const prior = join(scratch, 'previous.json')
  let history = []
  let guard = ['--if-none-match', '*']
  try {
    const { ETag } = aws('get-object', ...location(index), '--range', 'bytes=0-' + catalogLimit, prior)
    if (!ETag) throw new Error('Missing Studio catalog ETag')
    history = await readIndex(prior, true)
    guard = ['--if-match', ETag]
  } catch (error) {
    if (!String(error.stderr).includes('(NoSuchKey)')) throw error
  }
  const catalog = mergeCatalog(fresh, history)
  const put = (file, path, cache, ...condition) => aws('put-object', ...location(file), '--body', path,
    '--content-type', file.endsWith('.png') ? 'image/png' : 'application/json', '--cache-control', cache, ...condition)
  const assets = [...fresh, ...Array.from(icons, sha256 => ({ file: iconPath(sha256), sha256 }))]
  for (const { file, sha256 } of assets) {
    try {
      put(file, join(source, file), 'public,max-age=31536000,immutable', '--if-none-match', '*',
        '--checksum-sha256', Buffer.from(sha256, 'hex').toString('base64'))
    } catch (error) {
      if (!String(error.stderr).includes('(PreconditionFailed)')) throw error
      const limit = file.endsWith('.png') ? iconLimit : transportLimit
      const existing = join(scratch, file.replace('/', '-'))
      aws('get-object', ...location(file), '--range', 'bytes=0-' + limit, existing)
      if (digest(await regular(existing, limit)) !== sha256) throw new Error('Existing Studio artifact differs')
    }
  }
  const pending = join(scratch, index)
  await writeFile(pending, JSON.stringify(catalog), { flag: 'wx' })
  put(index, pending, 'no-cache', ...guard)
}

function callS3(...args) {
  return JSON.parse(execFileSync('aws', ['s3api', ...args, '--output', 'json', '--no-cli-pager'],
    { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }))
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const args = process.argv.slice(2)
  if (args[0] === '--publish-s3' && args.length === 4) {
    await publishCatalog(...args.slice(1))
  } else if (args.length === 2 || args.length === 3) {
    await stageCatalog(...args)
  } else {
    throw new Error('Usage: studio-catalog.mjs INPUT NEW_DIRECTORY [ACTIVE_DIRECTORY] or --publish-s3 INPUT S3_URI EMPTY_SCRATCH')
  }
}
