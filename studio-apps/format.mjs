// Shared by Studio and the Node packager. No app-specific dependencies.
export const packageLimit = 2 * 1024 * 1024
import { byteLength, hasFields, object, validateRecords } from './dev/records.js'
export { byteLength, hasFields, validateRecords, validatePath, recordLimit, dataLimit, recordCount, encodeRecord } from './dev/records.js'
export const catalogLimit = 256 * 1024
const digestPattern = /^[a-f0-9]{64}$/
const idPattern = /^[a-z][a-z0-9-]*(?:\.[a-z][a-z0-9-]*)+$/
const versionPattern = /^(?:0|[1-9]\d*)\.(?:0|[1-9]\d*)\.(?:0|[1-9]\d*)$/

function label(value, max) {
  return typeof value === 'string' && value.length > 0 && value.length <= max &&
    value === value.trim() && !/[\x00-\x1f\x7f\u202a-\u202e\u2066-\u2069]/.test(value)
}

function validRelease({ id, version }) {
  return label(id, 96) && idPattern.test(id) && label(version, 32) && versionPattern.test(version)
}

export function validateEmbeddedLock(lock) {
  if (!hasFields(lock, ['id', 'version', 'sha256']) || !validRelease(lock) ||
      typeof lock.sha256 !== 'string' || !digestPattern.test(lock.sha256)) {
    throw new Error('Invalid Studio app lock')
  }
  return lock
}

function validateEmbeddedManifest(manifest) {
  if (!hasFields(manifest, ['api', 'id', 'version', 'name', 'description', 'entry', 'permissions']) ||
      manifest.api !== 1 || manifest.entry !== 'index.html' || !validRelease(manifest) ||
      !label(manifest.name, 64) || !label(manifest.description, 240)) {
    throw new Error('Invalid manifest or unsupported Studio API')
  }
  const permissions = manifest.permissions
  if (!Array.isArray(permissions) || !permissions.includes('data.read') ||
      new Set(permissions).size !== permissions.length ||
      permissions.some(p => p !== 'data.read' && p !== 'data.write')) {
    throw new Error('Invalid Studio app permissions')
  }
  return manifest
}

// Existing self-contained installations remain readable. Never use this
// format for new releases or to infer a store publisher.
export function validatePackage(pkg) {
  if (!hasFields(pkg, ['manifest', 'html', 'initial']) ||
      typeof pkg.html !== 'string' || !pkg.html.trim()) throw new Error('Invalid Studio package')
  validateEmbeddedManifest(pkg.manifest)
  validateRecords(pkg.initial)
  if (byteLength(JSON.stringify(pkg)) > packageLimit) throw new Error('Studio package exceeds 2 MiB')
  return pkg
}

export async function packageDigest(pkg) {
  const bytes = new TextEncoder().encode(JSON.stringify(pkg))
  const digest = await crypto.subtle.digest('SHA-256', bytes)
  return Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, '0')).join('')
}

export function validateManifest(manifest) {
  if (object(manifest) && !Object.hasOwn(manifest, 'dataVersion')) manifest = { ...manifest, dataVersion: 1 }
  if (!hasFields(manifest, ['api', 'id', 'version', 'name', 'description', 'entry', 'dataVersion']) ||
      manifest.api !== 1 || manifest.entry !== 'index.html' || !validRelease(manifest) ||
      !Number.isSafeInteger(manifest.dataVersion) || manifest.dataVersion < 1 ||
      !label(manifest.name, 64) || !label(manifest.description, 240)) {
    throw new Error('Invalid Studio manifest or data version')
  }
  return manifest
}

export function validateLock(lock) {
  if (!hasFields(lock, ['id', 'version', 'root']) || !validRelease(lock) ||
      typeof lock.root !== 'string' || !/^b[a-z2-7]{15,127}$/.test(lock.root)) {
    throw new Error('Invalid Studio app binding')
  }
  return lock
}

export function compareVersions(left, right) {
  const other = right.split('.')
  for (const [i, n] of left.split('.').entries()) {
    const m = other[i]
    if (n !== m) return n.length - m.length || (n > m ? 1 : -1)
  }
  return 0
}

export const iconLimit = 320 * 1024

export function iconPath(sha256) {
  if (typeof sha256 !== 'string' || !digestPattern.test(sha256)) throw new Error('Invalid Studio icon digest')
  return 'icons/' + sha256 + '.png'
}

// The release builder emits static, square RGBA PNGs. Never infer the type
// from the server's Content-Type or accept a publisher-supplied URL.
export function validateIcon(bytes) {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  if (bytes.length < 45 || bytes.length > iconLimit || view.getUint32(0) !== 0x89504e47 ||
      view.getUint32(4) !== 0x0d0a1a0a || view.getUint32(8) !== 13 || view.getUint32(12) !== 0x49484452 ||
      view.getUint32(16) !== 256 || view.getUint32(20) !== 256 || view.getUint16(24) !== 0x0806) {
    throw new Error('Expected a 256px Studio PNG icon')
  }
  let offset = 33
  while (offset + 12 <= bytes.length && view.getUint32(offset + 4) === 0x49444154) {
    offset += view.getUint32(offset) + 12
  }
  if (offset === 33 || offset + 12 !== bytes.length || view.getUint32(offset) !== 0 ||
      view.getUint32(offset + 4) !== 0x49454e44) throw new Error('Invalid Studio PNG chunks')
}

export function validateCatalog(catalog) {
  if (!hasFields(catalog, ['api', 'apps']) || catalog.api !== 1 || !Array.isArray(catalog.apps) ||
      catalog.apps.length > 128 || byteLength(JSON.stringify(catalog)) > catalogLimit) {
    throw new Error('Invalid Studio catalog')
  }
  const versions = new Set()
  const roots = new Set()
  const publishers = new Map()
  for (const entry of catalog.apps) {
    const fields = ['manifest', 'root', 'sha256', 'file', 'publisherId', 'tagIds', 'releaseNotes', 'status']
    if (entry && Object.hasOwn(entry, 'iconSha256')) {
      iconPath(entry.iconSha256)
      fields.push('iconSha256')
    }
    if (!hasFields(entry, fields) ||
        typeof entry.sha256 !== 'string' || !digestPattern.test(entry.sha256) ||
        entry.file !== entry.root + '.studio.json' || !label(entry.publisherId, 96) ||
        !Array.isArray(entry.tagIds) || entry.tagIds.length > 12 || new Set(entry.tagIds).size !== entry.tagIds.length ||
        entry.tagIds.some(tag => typeof tag !== 'string' || !/^[a-z][a-z0-9-]{0,31}$/.test(tag)) ||
        typeof entry.releaseNotes !== 'string' || entry.releaseNotes.length > 1200 ||
        !['published', 'unlisted', 'revoked'].includes(entry.status)) throw new Error('Invalid Studio release')
    const normalized = validateManifest(entry.manifest)
    if (entry.manifest !== normalized) throw new Error('Catalog must include the normalized data version')
    const { id, version } = normalized
    validateLock({ id, version, root: entry.root })
    if (versions.has(id + '@' + version) || roots.has(entry.root)) throw new Error('Duplicate Studio release')
    if (publishers.has(id) && publishers.get(id) !== entry.publisherId) throw new Error('Inconsistent publisher')
    publishers.set(id, entry.publisherId)
    versions.add(id + '@' + version)
    roots.add(entry.root)
  }
  return catalog
}
