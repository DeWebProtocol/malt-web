// Shared by Studio and the Node packager. No app-specific dependencies.
export const packageLimit = 2 * 1024 * 1024
export const recordLimit = 64 * 1024
export const dataLimit = 4 * 1024 * 1024
export const recordCount = 512
export const catalogLimit = 256 * 1024
const encoder = new TextEncoder()
const digestPattern = /^[a-f0-9]{64}$/
const idPattern = /^[a-z][a-z0-9-]*(?:\.[a-z][a-z0-9-]*)+$/
const versionPattern = /^(?:0|[1-9]\d*)\.(?:0|[1-9]\d*)\.(?:0|[1-9]\d*)$/

export function byteLength(text) {
  return encoder.encode(text).byteLength
}

function object(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false
  const proto = Object.getPrototypeOf(value)
  return proto === Object.prototype || proto === null
}

export function hasFields(value, fields) {
  return object(value) && Object.keys(value).length === fields.length &&
    fields.every(key => Object.hasOwn(value, key))
}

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

export function validatePath(path) {
  if (typeof path !== 'string' || !/^(?:[a-z0-9_-]{1,64}\/){0,3}[a-z0-9_-]{1,64}\.json$/.test(path)) {
    throw new Error('Expected a relative JSON path inside data/')
  }
}

export function encodeRecord(value) {
  // The port can also carry non-JSON types. Never coerce them to other data.
  // Bound work even for a structured clone with many repeated references.
  // JSON.stringify handles cycles while allowing shared acyclic subobjects.
  let budget = recordLimit
  const text = JSON.stringify(value, function (key, item) {
    const raw = this[key]
    budget -= (Array.isArray(this) ? 0 : key.length) + (typeof item === 'string' ? item.length + 2 : 1)
    if (budget < 0) throw new Error('Record exceeds 64 KiB')
    if (item !== raw || (typeof item === 'number' && !Number.isFinite(item)) ||
        typeof item === 'undefined' || (item && typeof item === 'object' &&
        !Array.isArray(item) && !object(item))) {
      throw new Error('Expected JSON data')
    }
    return item
  })
  if (byteLength(text) > recordLimit) throw new Error('Record exceeds 64 KiB')
  return text
}

export function validateRecords(records) {
  if (!object(records) || Object.keys(records).length > recordCount) throw new Error('Expected up to 512 records')
  let total = 0
  for (const [path, value] of Object.entries(records)) {
    validatePath(path)
    total += byteLength(encodeRecord(value))
    if (total > dataLimit) throw new Error('App data exceeds 4 MiB')
  }
  return records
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
  const bytes = encoder.encode(JSON.stringify(pkg))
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

export function validateCatalog(catalog) {
  if (!hasFields(catalog, ['api', 'apps']) || catalog.api !== 1 || !Array.isArray(catalog.apps) ||
      catalog.apps.length > 128 || byteLength(JSON.stringify(catalog)) > catalogLimit) {
    throw new Error('Invalid Studio catalog')
  }
  const versions = new Set()
  const roots = new Set()
  const publishers = new Map()
  for (const entry of catalog.apps) {
    if (!hasFields(entry, ['manifest', 'root', 'sha256', 'file', 'publisherId', 'tagIds', 'releaseNotes', 'status']) ||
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
