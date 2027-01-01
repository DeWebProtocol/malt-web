import {
  catalogLimit, compareVersions, iconLimit, iconPath, packageDigest, packageLimit, validateCatalog, validateIcon, validatePackage
} from '../../../studio-apps/format.mjs'

import { parseRelease, transportLimit } from '../../../studio-apps/release.mjs'
import { isReleaseRoot, releaseRoot } from './release-root.mjs'

const decode = bytes => new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(bytes)

export async function inspectPackage(bytes, expected) {
  if (bytes.byteLength > packageLimit) throw new Error('Studio package exceeds 2 MiB')
  const source = decode(bytes)
  const pkg = validatePackage(JSON.parse(source))
  if (source !== JSON.stringify(pkg)) throw new Error('Use the Studio packager to produce a compact JSON package.')
  const sha256 = await packageDigest(pkg)
  if (expected && sha256 !== expected) throw new Error('The app package does not match the expected digest.')
  return { pkg, sha256 }
}

async function download(url, limit, signal, cache = 'no-store') {
  if (url.username || url.password || !(url.protocol === 'https:' ||
      (url.protocol === 'http:' && ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname)))) {
    throw new Error('Use an HTTPS app catalog or a local development server.')
  }
  const res = await fetch(url, {
    credentials: 'omit', redirect: 'error', cache, referrerPolicy: 'no-referrer',
    signal: AbortSignal.any([signal, AbortSignal.timeout(15000)])
  })
  if (!res.ok || !res.body) throw new Error('App download failed')
  const stream = res.body.getReader()
  const output = new Uint8Array(limit)
  let length = 0
  try {
    for (;;) {
      const { value, done } = await stream.read()
      if (done) return output.subarray(0, length)
      if (value.byteLength + length > limit) throw new Error('App download exceeds size limit')
      output.set(value, length)
      length += value.byteLength
    }
  } finally {
    await stream.cancel().catch(() => {})
  }
}

function catalogURL() {
  return new URL(import.meta.env.VITE_STUDIO_APP_CATALOG || '/studio-apps/catalog.json', location.origin)
}

export async function getIcon(sha256, signal) {
  const bytes = await download(new URL(iconPath(sha256), catalogURL()), iconLimit, signal, 'force-cache')
  const digest = await crypto.subtle.digest('SHA-256', bytes)
  if (Array.from(new Uint8Array(digest), b => b.toString(16).padStart(2, '0')).join('') !== sha256) {
    throw new Error('Studio icon digest mismatch')
  }
  validateIcon(bytes)
  return new Blob([bytes], { type: 'image/png' })
}

export async function getCatalog(signal = new AbortController().signal) {
  const bytes = await download(catalogURL(), catalogLimit, signal)
  const entries = validateCatalog(JSON.parse(decode(bytes))).apps
  if (!entries.every(item => isReleaseRoot(item.root))) throw new Error('Unsupported Studio release root')
  return entries.sort((a, b) => a.manifest.id.localeCompare(b.manifest.id) ||
    compareVersions(b.manifest.version, a.manifest.version))
}

// getCatalog orders each app's releases newest first. Installed bindings
// still need the full catalog, including unlisted versions.
export function pickerReleases(entries, current) {
  const seen = new Set()
  return entries.filter(({ status, manifest, publisherId }) => {
    if (status !== 'published') return false
    if (current) return current.pkg.manifest.id === manifest.id && current.publisherId === publisherId
    if (seen.has(manifest.id)) return false
    seen.add(manifest.id)
    return true
  })
}

export function findRelease(entries, lock) {
  const entry = entries.find(item => item.manifest.id === lock.id && item.manifest.version === lock.version)
  if (!entry || entry.root !== lock.root) throw new Error('The installed release is unavailable or its root has changed.')
  if (entry.status === 'revoked') throw new Error('This release was withdrawn. Your data is still available in Files.')
  return entry
}

export function availableUpdate(entries, current) {
  if (current.source !== 'store') return
  const { id, version, dataVersion } = current.pkg.manifest
  return entries.filter(item => item.status === 'published' && item.publisherId === current.publisherId &&
    item.manifest.id === id && item.manifest.dataVersion === dataVersion &&
    compareVersions(item.manifest.version, version) > 0)
    .sort((a, b) => compareVersions(b.manifest.version, a.manifest.version))[0]
}

export async function inspectRelease(bytes, entry) {
  const { files, pkg } = parseRelease(bytes)
  const sha256 = await packageDigest({ files })
  if (entry && (sha256 !== entry.sha256 || JSON.stringify(pkg.manifest) !== JSON.stringify(entry.manifest))) {
    throw new Error('Release metadata or transport digest differs from the catalog')
  }
  const release = await releaseRoot(files)
  if (entry && release !== entry.root) throw new Error('Release directory differs from the pinned root')
  return { pkg, sha256, release, source: entry ? 'store' : 'local', publisherId: entry?.publisherId,
    iconSha256: entry?.iconSha256, releaseNotes: entry?.releaseNotes }
}

// Only immutable verified code is cached. Each opening still checks the
// catalog for revocation and ownership. Never cache user records here.
const releases = new Map()
export async function getPackage(entry, signal = new AbortController().signal) {
  if (entry.status === 'revoked') throw new Error('Release withdrawn')
  const key = JSON.stringify(entry)
  signal.throwIfAborted()
  if (releases.has(key)) return releases.get(key)
  const bytes = await download(new URL(entry.file, catalogURL()), transportLimit, signal, 'default')
  const app = await inspectRelease(bytes, entry)
  signal.throwIfAborted()
  if (releases.size >= 4) releases.delete(releases.keys().next().value)
  releases.set(key, app)
  return app
}

export async function resolveBinding(lock, signal, catalog) {
  const entries = (await catalog) ?? await getCatalog(signal)
  signal?.throwIfAborted()
  const entry = findRelease(entries, lock)
  const app = await getPackage(entry, signal)
  return { ...app, update: availableUpdate(entries, app) }
}

export async function checkInstall(release, signal) {
  if (release.source !== 'store') throw new Error('Local applications cannot replace the store binding')
  const { id, version } = release.pkg.manifest
  const entry = findRelease(await getCatalog(signal), { id, version, root: release.release })
  if (entry.status !== 'published' || entry.publisherId !== release.publisherId ||
      release.sha256 !== entry.sha256) throw new Error('Recheck the selected release')
  return getPackage(entry, signal)
}

export function approvalIdentity(app) {
  if (app.source === 'embedded') return app.sha256
  return JSON.stringify([app.source, app.publisherId, app.pkg.manifest.id, app.release, app.sha256])
}

// A local launch decision is scoped to an account, a Bucket and an exact
// package digest. It grants no Gateway access and never replaces verification.
export function createApprovals() {
  const session = new Set()
  const blocked = new Set()
  const bucket = ({ baseURL, profile, bucketID }) =>
    'studio.app:' + JSON.stringify([baseURL, profile, bucketID]).slice(0, -1) + ','
  function key(scope, digest) {
    return 'studio.app:' + JSON.stringify([scope.baseURL, scope.profile, scope.bucketID, digest])
  }
  return {
    has(scope, digest) {
      const id = key(scope, digest)
      if (session.has(id)) return true
      if (blocked.has(bucket(scope))) return false
      try { return localStorage.getItem(id) === 'approved' } catch { return false }
    },
    grant(scope, digest) {
      const id = key(scope, digest)
      try {
        localStorage.setItem(id, 'approved')
        if (blocked.has(bucket(scope))) session.add(id)
      } catch { session.add(id) }
    },
    revoke(scope) {
      const prefix = bucket(scope)
      for (const id of session) if (id.startsWith(prefix)) session.delete(id)
      try {
        for (const id of Object.keys(localStorage)) if (id.startsWith(prefix)) localStorage.removeItem(id)
        blocked.delete(prefix)
        return true
      } catch {
        blocked.add(prefix)
        return false
      }
    }
  }
}
