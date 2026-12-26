// One set of JSON limits for package validation, the development host and Studio.
function limit(message) {
  return Object.assign(new Error(message), { code: 'LIMIT_EXCEEDED' })
}

export const recordLimit = 64 * 1024
export const dataLimit = 4 * 1024 * 1024
export const recordCount = 512
const encoder = new TextEncoder()
export function byteLength(text) {
  return encoder.encode(text).byteLength
}

export function object(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false
  const proto = Object.getPrototypeOf(value)
  return proto === Object.prototype || proto === null
}

export function hasFields(value, fields) {
  return (
    object(value) &&
    Object.keys(value).length === fields.length &&
    fields.every((key) => Object.hasOwn(value, key))
  )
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
    if (budget < 0) throw limit('Record exceeds 64 KiB')
    if (
      item !== raw ||
      (typeof item === 'number' && !Number.isFinite(item)) ||
      typeof item === 'undefined' ||
      (item && typeof item === 'object' && !Array.isArray(item) && !object(item))
    ) {
      throw new Error('Expected JSON data')
    }
    return item
  })
  if (byteLength(text) > recordLimit) throw limit('Record exceeds 64 KiB')
  return text
}

export function validateRecords(records) {
  if (!object(records) || Object.keys(records).length > recordCount) throw limit('Expected up to 512 records')
  let total = 0
  for (const [path, value] of Object.entries(records)) {
    validatePath(path)
    total += byteLength(encodeRecord(value))
    if (total > dataLimit) throw limit('App data exceeds 4 MiB')
  }
  return records
}

export function validateChanges(changes) {
  if (!Array.isArray(changes) || !changes.length || changes.length > recordCount)
    throw new Error('Invalid edit count')
  const paths = new Set()
  let total = 0
  for (const edit of changes) {
    validatePath(edit?.path)
    if (paths.has(edit.path)) throw new Error('Duplicate app edit')
    paths.add(edit.path)
    if (hasFields(edit, ['path', 'delete']) && edit.delete === true) continue
    if (!hasFields(edit, ['path', 'value'])) throw new Error('Unknown app edit')
    total += byteLength(encodeRecord(edit.value))
    if (total > dataLimit) throw limit('App data exceeds 4 MiB')
  }
}
