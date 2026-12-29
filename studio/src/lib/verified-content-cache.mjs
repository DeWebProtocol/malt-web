import { normalizeUnixFSLayout, unixFSLayoutFlatV1 } from './unixfs-layout.mjs'

// Product-local, memory-only verified snapshots. Never restore trust from an
// HTTP-cache hit or the UI's persisted verification badges. A new Console /
// verifier version gets a new cache; account/Bucket changes clear the instance.
export function createVerifiedContentCache({ version, resolveBinding, maxBytes = 64 * 1024 * 1024, maxEntries = 256 } = {}) {
  const records = new Map()
  // Newly uploaded files and manifests may be needed immediately under a
  // different root. These are only byte sources. checkedBlock rehashes them
  // against the current binding before any path can be verified.
  const uploads = new Map()
  const uploadLimit = Math.min(maxBytes, 4 * 1024 * 1024)
  const uploadKey = ({ baseURL, bucketID }, cid) => JSON.stringify([baseURL, bucketID, cid])
  let uploadBytes = 0
  let bindings = new WeakMap(), used = 0, generation = 0
  const keyFor = (q, layout) => JSON.stringify([version || 'development', q.baseURL, q.bucketID || '', q.root, layout, q.path || '', q.range || ''])
  const remove = (key) => { const value = records.get(key); if (value) used -= value.size; records.delete(key) }
  return {
    clear() {
      generation++; records.clear(); bindings = new WeakMap(); used = 0
      uploads.clear(); uploadBytes = 0
    },
    captureUploads(scope) {
      const epoch = generation
      return (cid, bytes) => {
        if (epoch !== generation || bytes.byteLength > uploadLimit || maxEntries <= 0) return
        const key = uploadKey(scope, cid)
        if (uploads.has(key)) return
        while (uploads.size && (uploads.size >= maxEntries || uploadBytes + bytes.byteLength > uploadLimit)) {
          const oldest = uploads.keys().next().value
          uploadBytes -= uploads.get(oldest).byteLength
          uploads.delete(oldest)
        }
        uploads.set(key, new Uint8Array(bytes))
        uploadBytes += bytes.byteLength
      }
    },
    uploadedBlock(scope) {
      return uploads.get(uploadKey(scope, scope.cid))?.slice()
    },
    async load({ layout = unixFSLayoutFlatV1, ...request }, fetchContent) {
      request.signal?.throwIfAborted()
      layout = normalizeUnixFSLayout(layout)
      const key = keyFor(request, layout), epoch = generation
      let payload, local
      if (records.has(key)) {
        const record = records.get(key)
        records.delete(key); records.set(key, record)
        payload = copy(record.payload)
        local = record.local
      } else {
        local = await resolveBinding?.({ ...request, layout })
        request.signal?.throwIfAborted()
        if (epoch !== generation) throw new Error('content scope changed during binding lookup')
        payload = await fetchContent(local)
      }
      request.signal?.throwIfAborted()
      if (epoch === generation) bindings.set(payload, { key, root: request.root, layout, path: request.path || '', local, epoch })
      return payload
    },
    alias(source, target) {
      const binding = bindings.get(source)
      if (binding) bindings.set(target, binding)
      return target
    },
    async verify({ root, path, layout = unixFSLayoutFlatV1, payload }, verify) {
      layout = normalizeUnixFSLayout(layout)
      const binding = bindings.get(payload)
      if (!binding || binding.epoch !== generation) return verify(payload)
      if (layout !== binding.layout || root !== binding.root || (path || '') !== binding.path) throw new Error('verified cache snapshot mismatch')
      const candidate = copy(payload)
      const record = records.get(binding.key)
      if (record && await equal(record.payload, candidate)) {
        if (binding.epoch !== generation || !await equal(payload, candidate)) throw new Error('content changed during cache verification')
        return copy(record.verification)
      }
      // Verify our private copy, then ensure the caller's display bytes/evidence
      // did not change while WASM was running. No caller can mutate the record.
      const verification = await verify(candidate, binding.local)
      if (!await equal(payload, candidate)) throw new Error('content changed during local verification')
      if (verification?.valid && verification?.payloadBound && binding.epoch === generation) {
        const size = byteSize(candidate)
        if (size <= maxBytes && maxEntries > 0) {
          remove(binding.key)
          while (records.size && (records.size >= maxEntries || used + size > maxBytes)) remove(records.keys().next().value)
          records.set(binding.key, { payload: candidate, local: binding.local, verification: copy(verification), size })
          used += size
        }
      }
      return verification
    }
  }
}

function copy(value) {
  if (value == null || typeof value !== 'object') return value
  if (value instanceof Uint8Array) return value.slice()
  if (value instanceof Blob) return value.slice(0, value.size, value.type)
  if (value instanceof Map) return new Map([...value].map(([k, v]) => [k, copy(v)]))
  if (Array.isArray(value)) return value.map(copy)
  return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, copy(v)]))
}

async function equal(a, b) {
  if (a === b) return true
  if (a == null || b == null || typeof a !== 'object' || typeof b !== 'object') return false
  if (a instanceof Uint8Array || b instanceof Uint8Array) {
    return a instanceof Uint8Array && b instanceof Uint8Array && a.length === b.length && a.every((value, i) => value === b[i])
  }
  if (a instanceof Blob || b instanceof Blob) {
    return a instanceof Blob && b instanceof Blob && a.type === b.type && a.size === b.size &&
      equal(new Uint8Array(await a.arrayBuffer()), new Uint8Array(await b.arrayBuffer()))
  }
  if (a instanceof Map || b instanceof Map) {
    if (!(a instanceof Map && b instanceof Map) || a.size !== b.size) return false
    for (const [key, value] of a) if (!b.has(key) || !await equal(value, b.get(key))) return false
    return true
  }
  if (Array.isArray(a) !== Array.isArray(b)) return false
  const keys = Object.keys(a)
  if (keys.length !== Object.keys(b).length) return false
  for (const key of keys) if (!Object.hasOwn(b, key) || !await equal(a[key], b[key])) return false
  return true
}

function byteSize(value) {
  if (typeof value === 'string') return value.length * 2
  if (value instanceof Uint8Array) return value.byteLength
  if (value instanceof Blob) return value.size
  if (value instanceof Map) return [...value].reduce((sum, [key, item]) => sum + byteSize(key) + byteSize(item), 0)
  if (value && typeof value === 'object') return Object.entries(value).reduce((sum, [key, item]) => sum + key.length * 2 + byteSize(item), 0)
  return 8
}
