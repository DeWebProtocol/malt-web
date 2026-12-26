export const writerSnapshotCacheProfile = 'malt.console.writer-snapshot-cache/v1'

const databaseName = 'malt-console-writer-snapshots-v1'
const databaseVersion = 1
const metadataStoreName = 'metadata'
const snapshotStoreName = 'snapshots'
const encryptionKeyID = 'aes-gcm-key'
const checkpointSecretBytes = 32
const initializationVectorBytes = 12
const authenticationTagBytes = 16
const maxSnapshotBytes = 64 << 20
const defaultMaxEntries = 8
const defaultMaxEntriesPerScope = 2
const defaultMaxCacheBytes = 2 * (
  maxSnapshotBytes + checkpointSecretBytes + authenticationTagBytes + initializationVectorBytes
)
const identityFields = Object.freeze([
  'profile',
  'baseURL',
  'bucketID',
  'layout',
  'root',
  'backend',
  'writerRelease',
  'consoleRelease',
  'ipaPreference'
])
const scopeIdentityFields = Object.freeze(identityFields.filter((field) => field !== 'root'))

function requestResult(request) {
  return new Promise((resolve, reject) => {
    request.addEventListener('success', () => resolve(request.result), { once: true })
    request.addEventListener('error', () => reject(request.error || new Error('IndexedDB request failed')), { once: true })
  })
}

function transactionDone(transaction) {
  return new Promise((resolve, reject) => {
    transaction.addEventListener('complete', () => resolve(), { once: true })
    transaction.addEventListener('abort', () => reject(transaction.error || new Error('IndexedDB transaction aborted')), { once: true })
    transaction.addEventListener('error', () => reject(transaction.error || new Error('IndexedDB transaction failed')), { once: true })
  })
}

function openDatabase(indexedDBLike) {
  if (!indexedDBLike || typeof indexedDBLike.open !== 'function') return Promise.resolve(null)
  return new Promise((resolve, reject) => {
    const request = indexedDBLike.open(databaseName, databaseVersion)
    request.addEventListener('upgradeneeded', () => {
      const database = request.result
      if (!database.objectStoreNames.contains(metadataStoreName)) {
        database.createObjectStore(metadataStoreName, { keyPath: 'id' })
      }
      if (!database.objectStoreNames.contains(snapshotStoreName)) {
        database.createObjectStore(snapshotStoreName, { keyPath: 'id' })
      }
    })
    request.addEventListener('success', () => resolve(request.result), { once: true })
    request.addEventListener('error', () => reject(request.error || new Error('open writer snapshot database failed')), { once: true })
  })
}

export function createIndexedDBWriterSnapshotStorage(indexedDBLike = globalThis.indexedDB) {
  const available = Boolean(indexedDBLike && typeof indexedDBLike.open === 'function')
  let databasePromise
  const database = () => {
    if (!databasePromise) databasePromise = openDatabase(indexedDBLike)
    return databasePromise
  }
  async function transact(storeName, mode, task) {
    const opened = await database()
    if (!opened) return undefined
    const transaction = opened.transaction(storeName, mode)
    const done = transactionDone(transaction)
    let result
    try {
      result = await task(transaction.objectStore(storeName))
    } catch (error) {
      // Observe a matching abort/error event before preserving the original
      // request failure. Otherwise this eagerly attached promise can reject as
      // an unhandled transaction failure.
      await done.catch(() => {})
      throw error
    }
    await done
    return result
  }
  return Object.freeze({
    available,
    async readKey() {
      return transact(metadataStoreName, 'readonly', async (store) => (await requestResult(store.get(encryptionKeyID)))?.key)
    },
    async writeKey(key) {
      return transact(metadataStoreName, 'readwrite', async (store) => {
        await requestResult(store.put({ id: encryptionKeyID, key }))
      })
    },
    async readSnapshot(id) {
      return transact(snapshotStoreName, 'readonly', (store) => requestResult(store.get(id)))
    },
    async replaceSnapshot(record, selectStale) {
      if (typeof selectStale !== 'function') {
        throw new Error('writer snapshot stale-record selector must be a function')
      }
      // IndexedDB commits these deletions and the replacement together. A
      // failed put therefore cannot strand the cache without its old records.
      return transact(snapshotStoreName, 'readwrite', async (store) => {
        const records = await requestResult(store.getAll())
        const staleIDs = selectStale(records)
        if (!Array.isArray(staleIDs)) {
          throw new Error('writer snapshot stale-record selector must return an array')
        }
        const selected = new Set()
        for (const id of staleIDs) {
          if (typeof id !== 'string' || !id || id === record.id || selected.has(id)) continue
          selected.add(id)
          await requestResult(store.delete(id))
        }
        await requestResult(store.put(record))
        return selected.size
      })
    },
    async deleteSnapshot(id) {
      return transact(snapshotStoreName, 'readwrite', async (store) => {
        await requestResult(store.delete(id))
      })
    }
  })
}

function normalizedIdentity(identity) {
  if (!identity || typeof identity !== 'object') throw new Error('writer snapshot identity is required')
  const selected = {}
  for (const field of identityFields) {
    const value = String(identity[field] || '').trim()
    if (!value && field !== 'ipaPreference') {
      throw new Error(`writer snapshot identity is missing ${field}`)
    }
    selected[field] = value
  }
  return Object.freeze({
    ...selected,
    key: JSON.stringify(selected)
  })
}

function recordScopeKey(record) {
  if (typeof record?.id !== 'string' || !record.id) return ''
  try {
    const identity = JSON.parse(record.id)
    const scope = {}
    for (const field of scopeIdentityFields) {
      const value = String(identity?.[field] || '').trim()
      if (!value && field !== 'ipaPreference') return ''
      scope[field] = value
    }
    return JSON.stringify(scope)
  } catch {
    return ''
  }
}

function recordStorageBytes(record) {
  if (!(record?.iv instanceof ArrayBuffer) || !(record?.ciphertext instanceof ArrayBuffer)) return 0
  return record.iv.byteLength + record.ciphertext.byteLength
}

function recordTimestamp(record) {
  const value = Number(record?.updatedAt || 0)
  return Number.isFinite(value) ? value : 0
}

function selectStaleSnapshotIDs(
  records,
  current,
  { maxEntries, maxEntriesPerScope, maxBytes, aggressive = false }
) {
  const stale = new Set()
  const candidates = []
  for (const record of Array.isArray(records) ? records : []) {
    if (typeof record?.id !== 'string' || !record.id || record.id === current.id) continue
    if (aggressive) {
      stale.add(record.id)
      continue
    }
    const bytes = recordStorageBytes(record)
    const scopeKey = recordScopeKey(record)
    if (record.profile !== writerSnapshotCacheProfile || bytes === 0 || !scopeKey) {
      stale.add(record.id)
      continue
    }
    candidates.push({ id: record.id, bytes, scopeKey, updatedAt: recordTimestamp(record) })
  }

  const currentScopeKey = recordScopeKey(current)
  const sameScope = candidates
    .filter((record) => record.scopeKey === currentScopeKey)
    .sort((left, right) => right.updatedAt - left.updatedAt || left.id.localeCompare(right.id))
  for (const record of sameScope.slice(Math.max(0, maxEntriesPerScope - 1))) {
    stale.add(record.id)
  }

  const retained = candidates.filter((record) => !stale.has(record.id))
  let retainedEntries = retained.length + 1
  let retainedBytes = recordStorageBytes(current) + retained.reduce((total, record) => total + record.bytes, 0)
  for (const record of retained.sort(
    (left, right) => left.updatedAt - right.updatedAt || left.id.localeCompare(right.id)
  )) {
    if (retainedEntries <= maxEntries && retainedBytes <= maxBytes) break
    stale.add(record.id)
    retainedEntries -= 1
    retainedBytes -= record.bytes
  }
  return [...stale]
}

function quotaExceeded(error) {
  let current = error
  for (let depth = 0; current && depth < 4; depth += 1) {
    if (current.name === 'QuotaExceededError') return true
    current = current.cause
  }
  return false
}

function exactBytes(value, label, length) {
  if (!(value instanceof Uint8Array) || value.byteLength !== length) {
    throw new Error(`${label} must be a ${length}-byte Uint8Array`)
  }
  return new Uint8Array(value)
}

function cryptoAvailable(cryptoLike) {
  return Boolean(
    cryptoLike &&
    typeof cryptoLike.getRandomValues === 'function' &&
    typeof cryptoLike.subtle?.generateKey === 'function' &&
    typeof cryptoLike.subtle?.encrypt === 'function' &&
    typeof cryptoLike.subtle?.decrypt === 'function'
  )
}

export function createBrowserWriterSnapshotCache({
  crypto: cryptoLike = globalThis.crypto,
  storage = createIndexedDBWriterSnapshotStorage(),
  maxEntries = defaultMaxEntries,
  maxEntriesPerScope = Math.min(defaultMaxEntriesPerScope, maxEntries),
  maxBytes = defaultMaxCacheBytes,
  now = () => Date.now()
} = {}) {
  if (!Number.isSafeInteger(maxEntries) || maxEntries < 1) {
    throw new Error('writer snapshot cache maxEntries must be a positive integer')
  }
  if (!Number.isSafeInteger(maxEntriesPerScope) || maxEntriesPerScope < 1 || maxEntriesPerScope > maxEntries) {
    throw new Error('writer snapshot cache maxEntriesPerScope must be within maxEntries')
  }
  if (!Number.isSafeInteger(maxBytes) || maxBytes < 1) {
    throw new Error('writer snapshot cache maxBytes must be a positive integer')
  }
  let keyPromise
  const available = cryptoAvailable(cryptoLike) &&
    storage &&
    storage.available !== false &&
    ['readKey', 'writeKey', 'readSnapshot', 'replaceSnapshot', 'deleteSnapshot']
      .every((method) => typeof storage[method] === 'function')

  async function encryptionKey() {
    if (!available) return null
    if (!keyPromise) {
      keyPromise = (async () => {
        const existing = await storage.readKey()
        if (existing) return existing
        const generated = await cryptoLike.subtle.generateKey(
          { name: 'AES-GCM', length: 256 },
          false,
          ['encrypt', 'decrypt']
        )
        await storage.writeKey(generated)
        return generated
      })().catch((error) => {
        keyPromise = null
        throw error
      })
    }
    return keyPromise
  }

  async function remove(identity) {
    if (!available) return
    const target = normalizedIdentity(identity)
    await storage.deleteSnapshot(target.key)
  }

  async function read(identity) {
    if (!available) return null
    const target = normalizedIdentity(identity)
    const record = await storage.readSnapshot(target.key)
    if (
      !record ||
      record.profile !== writerSnapshotCacheProfile ||
      record.id !== target.key ||
      !(record.iv instanceof ArrayBuffer) ||
      !(record.ciphertext instanceof ArrayBuffer)
    ) {
      if (record) await storage.deleteSnapshot(target.key)
      return null
    }
    try {
      const key = await encryptionKey()
      const plaintext = await cryptoLike.subtle.decrypt(
        {
          name: 'AES-GCM',
          iv: new Uint8Array(record.iv),
          additionalData: new TextEncoder().encode(target.key),
          tagLength: 128
        },
        key,
        record.ciphertext
      )
      const bytes = new Uint8Array(plaintext)
      try {
        if (bytes.byteLength <= checkpointSecretBytes || bytes.byteLength > maxSnapshotBytes + checkpointSecretBytes) {
          throw new Error('writer snapshot cache payload has an invalid length')
        }
        return Object.freeze({
          secret: bytes.slice(0, checkpointSecretBytes),
          snapshot: new TextDecoder('utf-8', { fatal: true }).decode(bytes.subarray(checkpointSecretBytes)),
          updatedAt: Number(record.updatedAt || 0)
        })
      } finally {
        bytes.fill(0)
      }
    } catch {
      await storage.deleteSnapshot(target.key)
      return null
    }
  }

  async function write(identity, { secret, snapshot }) {
    if (!available) return false
    const target = normalizedIdentity(identity)
    const selectedSecret = exactBytes(secret, 'writer checkpoint secret', checkpointSecretBytes)
    const snapshotBytes = new TextEncoder().encode(String(snapshot || ''))
    if (snapshotBytes.byteLength === 0 || snapshotBytes.byteLength > maxSnapshotBytes) {
      throw new Error(`writer snapshot must contain at most ${maxSnapshotBytes} bytes`)
    }
    const plaintext = new Uint8Array(checkpointSecretBytes + snapshotBytes.byteLength)
    plaintext.set(selectedSecret)
    plaintext.set(snapshotBytes, checkpointSecretBytes)
    const iv = new Uint8Array(initializationVectorBytes)
    cryptoLike.getRandomValues(iv)
    const key = await encryptionKey()
    let ciphertext
    try {
      ciphertext = await cryptoLike.subtle.encrypt(
        {
          name: 'AES-GCM',
          iv,
          additionalData: new TextEncoder().encode(target.key),
          tagLength: 128
        },
        key,
        plaintext
      )
    } finally {
      plaintext.fill(0)
      selectedSecret.fill(0)
    }
    const record = {
      id: target.key,
      profile: writerSnapshotCacheProfile,
      iv: iv.buffer.slice(0),
      ciphertext,
      updatedAt: Number(now())
    }
    if (recordStorageBytes(record) > maxBytes) {
      throw new Error(`encrypted writer snapshot exceeds the ${maxBytes}-byte cache budget`)
    }
    const replace = (aggressive) => storage.replaceSnapshot(
      record,
      (records) => selectStaleSnapshotIDs(records, record, {
        maxEntries,
        maxEntriesPerScope,
        maxBytes,
        aggressive
      })
    )
    try {
      await replace(false)
    } catch (error) {
      if (!quotaExceeded(error)) throw error
      // The browser quota may be lower than our logical byte budget. Retry
      // once with every older snapshot selected for atomic replacement.
      await replace(true)
    }
    return true
  }

  function createSecret() {
    if (!cryptoAvailable(cryptoLike)) throw new Error('Web Crypto is unavailable for writer snapshots')
    const secret = new Uint8Array(checkpointSecretBytes)
    cryptoLike.getRandomValues(secret)
    return secret
  }

  return Object.freeze({ available, createSecret, read, write, remove })
}
