import { webcrypto } from 'node:crypto'
import { describe, expect, it } from 'vitest'

import {
  createBrowserWriterSnapshotCache,
  createIndexedDBWriterSnapshotStorage,
  writerSnapshotCacheProfile
} from '../src/lib/malt-writer-snapshot-cache.mjs'

function quotaError() {
  const error = new Error('simulated storage quota exhaustion')
  error.name = 'QuotaExceededError'
  return error
}

function memoryStorage({ maxRecords = Number.POSITIVE_INFINITY, rejectWrite = () => false } = {}) {
  let key
  const snapshots = new Map()
  const storage = {
    snapshots,
    replaceAttempts: 0,
    async readKey() { return key },
    async writeKey(value) { key = value },
    async readSnapshot(id) { return snapshots.get(id) },
    async replaceSnapshot(record, selectStale) {
      storage.replaceAttempts += 1
      const next = new Map(snapshots)
      for (const id of selectStale([...next.values()])) next.delete(id)
      if (rejectWrite(record) || (!next.has(record.id) && next.size >= maxRecords)) {
        throw quotaError()
      }
      next.set(record.id, record)
      snapshots.clear()
      for (const [id, value] of next) snapshots.set(id, value)
    },
    async deleteSnapshot(id) { snapshots.delete(id) }
  }
  return storage
}

function identity(overrides = {}) {
  return {
    profile: 'tenant/alice',
    baseURL: 'https://gateway.example/v1',
    bucketID: 'bkt_snapshot',
    layout: 'flat-v1',
    root: 'bafy-root-one',
    backend: 'kzg',
    writerRelease: 'writer-release-one',
    consoleRelease: 'console-release-one',
    ipaPreference: 'auto',
    ...overrides
  }
}

function identityKey(value) {
  const selected = {}
  for (const field of [
    'profile',
    'baseURL',
    'bucketID',
    'layout',
    'root',
    'backend',
    'writerRelease',
    'consoleRelease',
    'ipaPreference'
  ]) selected[field] = String(value[field] || '').trim()
  return JSON.stringify(selected)
}

describe('authenticated browser writer snapshot cache', () => {
  it('encrypts and restores an exact checkpoint secret and snapshot', async () => {
    const storage = memoryStorage()
    const cache = createBrowserWriterSnapshotCache({ crypto: webcrypto, storage })
    const secret = new Uint8Array(32).fill(7)
    const snapshot = JSON.stringify({ profile: 'snapshot/v1', materialization: 'private-state' })

    await expect(cache.write(identity(), { secret, snapshot })).resolves.toBe(true)

    const record = storage.snapshots.get(identityKey(identity()))
    expect(record).toMatchObject({
      id: identityKey(identity()),
      profile: writerSnapshotCacheProfile,
      iv: expect.any(ArrayBuffer),
      ciphertext: expect.any(ArrayBuffer)
    })
    expect(new TextDecoder().decode(record.ciphertext)).not.toContain('private-state')
    await expect(cache.read(identity())).resolves.toMatchObject({
      secret,
      snapshot
    })
  })

  it('fails closed and deletes a ciphertext that was modified', async () => {
    const storage = memoryStorage()
    const cache = createBrowserWriterSnapshotCache({ crypto: webcrypto, storage })
    await cache.write(identity(), {
      secret: new Uint8Array(32).fill(3),
      snapshot: '{"profile":"snapshot/v1"}'
    })
    const key = identityKey(identity())
    const record = storage.snapshots.get(key)
    const changed = new Uint8Array(record.ciphertext.slice(0))
    changed[changed.byteLength - 1] ^= 0xff
    storage.snapshots.set(key, { ...record, ciphertext: changed.buffer })

    await expect(cache.read(identity())).resolves.toBeNull()
    expect(storage.snapshots.has(key)).toBe(false)
  })

  it('binds encrypted state to root, Bucket, layout, profile, and releases', async () => {
    const storage = memoryStorage()
    const cache = createBrowserWriterSnapshotCache({ crypto: webcrypto, storage })
    const original = identity()
    const other = identity({ root: 'bafy-root-two' })
    await cache.write(original, {
      secret: new Uint8Array(32).fill(5),
      snapshot: '{"profile":"snapshot/v1"}'
    })
    const record = storage.snapshots.get(identityKey(original))
    storage.snapshots.set(identityKey(other), { ...record, id: identityKey(other) })

    await expect(cache.read(other)).resolves.toBeNull()
    expect(storage.snapshots.has(identityKey(other))).toBe(false)
    await expect(cache.read(original)).resolves.toMatchObject({
      snapshot: '{"profile":"snapshot/v1"}'
    })
  })

  it('keeps only the newest bounded set of encrypted snapshots', async () => {
    const storage = memoryStorage()
    let timestamp = 0
    const cache = createBrowserWriterSnapshotCache({
      crypto: webcrypto,
      storage,
      maxEntries: 2,
      now: () => ++timestamp
    })
    for (const root of ['bafy-one', 'bafy-two', 'bafy-three']) {
      await cache.write(identity({ root }), {
        secret: new Uint8Array(32).fill(timestamp + 1),
        snapshot: JSON.stringify({ root })
      })
    }

    expect([...storage.snapshots.keys()].sort()).toEqual([
      identityKey(identity({ root: 'bafy-three' })),
      identityKey(identity({ root: 'bafy-two' }))
    ].sort())
  })

  it('keeps only the current and previous root for one Bucket cache scope', async () => {
    const storage = memoryStorage()
    let timestamp = 0
    const cache = createBrowserWriterSnapshotCache({
      crypto: webcrypto,
      storage,
      now: () => ++timestamp
    })
    for (const root of ['bafy-one', 'bafy-two', 'bafy-three']) {
      await cache.write(identity({ root }), {
        secret: new Uint8Array(32).fill(timestamp + 1),
        snapshot: JSON.stringify({ root })
      })
    }

    expect([...storage.snapshots.keys()].sort()).toEqual([
      identityKey(identity({ root: 'bafy-three' })),
      identityKey(identity({ root: 'bafy-two' }))
    ].sort())
  })

  it('evicts the oldest roots across Buckets to stay within the byte budget', async () => {
    const storage = memoryStorage()
    let timestamp = 0
    const cache = createBrowserWriterSnapshotCache({
      crypto: webcrypto,
      storage,
      maxBytes: 160,
      now: () => ++timestamp
    })
    for (const index of [1, 2, 3]) {
      await cache.write(identity({ bucketID: `bucket-${index}`, root: `bafy-${index}` }), {
        secret: new Uint8Array(32).fill(index),
        snapshot: '{}'
      })
    }

    expect([...storage.snapshots.keys()].sort()).toEqual([
      identityKey(identity({ bucketID: 'bucket-2', root: 'bafy-2' })),
      identityKey(identity({ bucketID: 'bucket-3', root: 'bafy-3' }))
    ].sort())
  })

  it('atomically evicts stale records and retries once after quota exhaustion', async () => {
    const storage = memoryStorage({ maxRecords: 2 })
    let timestamp = 0
    const cache = createBrowserWriterSnapshotCache({
      crypto: webcrypto,
      storage,
      now: () => ++timestamp
    })
    for (const index of [1, 2]) {
      await cache.write(identity({ bucketID: `bucket-${index}`, root: `bafy-${index}` }), {
        secret: new Uint8Array(32).fill(index),
        snapshot: '{}'
      })
    }

    await expect(cache.write(
      identity({ bucketID: 'bucket-3', root: 'bafy-3' }),
      { secret: new Uint8Array(32).fill(3), snapshot: '{}' }
    )).resolves.toBe(true)

    expect(storage.replaceAttempts).toBe(4)
    expect([...storage.snapshots.keys()]).toEqual([
      identityKey(identity({ bucketID: 'bucket-3', root: 'bafy-3' }))
    ])
  })

  it('preserves the last good records when both atomic quota attempts fail', async () => {
    const rejectedID = identityKey(identity({ bucketID: 'bucket-3', root: 'bafy-3' }))
    const storage = memoryStorage({ rejectWrite: (record) => record.id === rejectedID })
    const cache = createBrowserWriterSnapshotCache({ crypto: webcrypto, storage })
    for (const index of [1, 2]) {
      await cache.write(identity({ bucketID: `bucket-${index}`, root: `bafy-${index}` }), {
        secret: new Uint8Array(32).fill(index),
        snapshot: '{}'
      })
    }
    const before = [...storage.snapshots.keys()].sort()

    await expect(cache.write(
      identity({ bucketID: 'bucket-3', root: 'bafy-3' }),
      { secret: new Uint8Array(32).fill(3), snapshot: '{}' }
    )).rejects.toMatchObject({ name: 'QuotaExceededError' })

    expect([...storage.snapshots.keys()].sort()).toEqual(before)
    expect(storage.replaceAttempts).toBe(4)
  })

  it('reports unavailable instead of pretending to persist without IndexedDB', async () => {
    const cache = createBrowserWriterSnapshotCache({
      crypto: webcrypto,
      storage: createIndexedDBWriterSnapshotStorage(null)
    })

    expect(cache.available).toBe(false)
    await expect(cache.write(identity(), {
      secret: new Uint8Array(32),
      snapshot: '{}'
    })).resolves.toBe(false)
    await expect(cache.read(identity())).resolves.toBeNull()
  })

  it('stays unavailable without Web Crypto or persistence', async () => {
    const cache = createBrowserWriterSnapshotCache({ crypto: null, storage: null })
    expect(cache.available).toBe(false)
    await expect(cache.read(identity())).resolves.toBeNull()
    await expect(cache.write(identity(), {
      secret: new Uint8Array(32),
      snapshot: '{}'
    })).resolves.toBe(false)
  })
})
