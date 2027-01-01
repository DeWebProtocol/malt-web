import { describe, expect, it, vi } from 'vitest'
import { createVerifiedContentCache } from '../src/lib/verified-content-cache.mjs'
import { readContent, uploadUnixFSPayloads } from '../src/lib/malt-client.mjs'
import { CID } from 'multiformats/cid'
import { sha256 } from 'multiformats/hashes/sha2'

const request = { baseURL: 'https://gateway.example/api', bucketID: 'bkt_one', root: 'root-one', layout: 'flat-v1', path: 'file', range: '' }
const content = () => ({ bytes: new Uint8Array([1, 2, 3]), proofList: { root: 'root-one', steps: [{ target: 'cid' }] }, evidenceBlocks: new Map([['cid', new Uint8Array([1, 2, 3])]]) })
const verify = (cache, payload, verifier, q = request) => cache.verify({ root: q.root, path: q.path, layout: q.layout, payload }, verifier)
const accepted = () => ({ valid: true, payloadBound: true })

describe('verified content cache', () => {
  it('reads a confirmed upload under a new binding without another GET and checks the CID', async () => {
    const bytes = Uint8Array.of(1, 2, 3)
    const cid = CID.createV1(0x55, await sha256.digest(bytes)).toString()
    const cache = createVerifiedContentCache({ resolveBinding: () => ({ key: cid, payload: cid, payloadKind: 'raw' }) })
    const fetch = vi.spyOn(globalThis, 'fetch').mockResolvedValue(Response.json({ cid }, { status: 201 }))
    try {
      await uploadUnixFSPayloads({ ...request, contentCache: cache, files: [{ path: 'file', file: new Blob([bytes]) }] })
      const next = { ...request, root: 'root-two', contentCache: cache }
      expect((await readContent(next)).bytes).toEqual(bytes)
      expect(fetch).toHaveBeenCalledTimes(1)
      cache.clear()
      cache.captureUploads(request)(cid, Uint8Array.of(7))
      await expect(readContent(next)).rejects.toThrow(/CID mismatch/)
    } finally {
      fetch.mockRestore()
    }
  })

  it('bounds upload bytes and ignores late completions after clearing a scope', () => {
    const cache = createVerifiedContentCache({ maxBytes: 2 })
    const put = cache.captureUploads(request)
    const get = (cid, bucketID = request.bucketID) => cache.uploadedBlock({ ...request, bucketID, cid })
    const bytes = Uint8Array.of(3)
    put('a', bytes)
    bytes[0] = 9
    get('a')[0] = 4
    expect(get('a')[0]).toBe(3)
    expect(get('a', 'other')).toBeUndefined()
    put('b', Uint8Array.of(1, 2))
    expect(get('a')).toBeUndefined()
    cache.clear()
    put('c', bytes)
    expect(get('b')).toBeUndefined()
    expect(get('c')).toBeUndefined()
  })

  it('reuses complete verified evidence and bytes without network or proof verification', async () => {
    const cache = createVerifiedContentCache({ version: 'one' }), fetch = vi.fn(content), verifier = vi.fn(accepted)
    const first = await cache.load(request, fetch)
    await verify(cache, first, verifier)
    first.bytes[0] = 99; first.evidenceBlocks.get('cid')[0] = 99; first.proofList.steps[0].target = 'changed'
    const second = await cache.load(request, fetch)
    expect(second).toEqual(content())
    await verify(cache, second, verifier)
    expect(fetch).toHaveBeenCalledTimes(1)
    expect(verifier).toHaveBeenCalledTimes(1)
  })

  it('does not trust a cache-hit marker, failed verification, or a mutated returned buffer', async () => {
    const cache = createVerifiedContentCache(), fetch = vi.fn(content)
    const verifier = vi.fn(async (payload) => {
      if (payload.bytes[0] !== 1) throw new Error('CID mismatch')
      return accepted()
    })
    await verify(cache, { ...content(), verified: true }, verifier)
    expect(await cache.load(request, fetch)).toEqual(content())
    await verify(cache, await cache.load(request, fetch), verifier)
    const cached = await cache.load(request, fetch); cached.bytes[0] = 7
    await expect(verify(cache, cached, verifier)).rejects.toThrow('CID mismatch')
    const valid = await cache.load(request, fetch)
    expect(valid.bytes[0]).toBe(1)
    await verify(cache, valid, verifier)
    expect(verifier).toHaveBeenCalledTimes(3)
  })

  it('rejects a returned buffer changed while a cached record is being matched', async () => {
    const cache = createVerifiedContentCache()
    await verify(cache, await cache.load(request, content), accepted)
    const cached = await cache.load(request, content)
    const checking = verify(cache, cached, () => { throw new Error('must not reverify') })
    cached.bytes[0] = 42
    await expect(checking).rejects.toThrow('changed during cache verification')
  })

  it('binds every request selector and clears trust on account/Bucket/verifier changes', async () => {
    const cache = createVerifiedContentCache({ version: 'one' }), fetch = vi.fn(content), verifier = vi.fn(accepted)
    await verify(cache, await cache.load(request, fetch), verifier)
    for (const variant of [{ root: 'two' }, { path: 'two' }, { range: 'bytes=0-1' }, { bucketID: 'bkt_two' }, { baseURL: 'https://other.example' }]) {
      await cache.load({ ...request, ...variant }, fetch)
    }
    expect(fetch).toHaveBeenCalledTimes(6)
    const wrong = await cache.load(request, fetch)
    await expect(verify(cache, wrong, verifier, { ...request, root: 'wrong' })).rejects.toThrow('snapshot mismatch')
    cache.clear()
    await cache.load(request, fetch)
    await createVerifiedContentCache({ version: 'two' }).load(request, fetch)
    expect(fetch).toHaveBeenCalledTimes(8)
  })

  it('does not retain oversized content, failed proofs, or work completed after logout', async () => {
    const cache = createVerifiedContentCache({ maxBytes: 1 }), fetch = vi.fn(content)
    await verify(cache, await cache.load(request, fetch), accepted)
    await cache.load(request, fetch)
    expect(fetch).toHaveBeenCalledTimes(2)
    const normal = createVerifiedContentCache()
    await expect(verify(normal, await normal.load(request, fetch), () => { throw new Error('bad proof') })).rejects.toThrow('bad proof')
    const next = await normal.load(request, fetch)
    await verify(normal, next, async () => { normal.clear(); return accepted() })
    await normal.load(request, fetch)
    expect(fetch).toHaveBeenCalledTimes(5)
  })

  it('checks display buffers after async verification and binds directory/blob wrappers', async () => {
    const cache = createVerifiedContentCache(), fetch = vi.fn(content)
    const original = await cache.load(request, fetch)
    const wrapped = cache.alias(original, { ...original, blob: new Blob([original.bytes]) })
    await expect(verify(cache, wrapped, async (privateCopy) => {
      expect(privateCopy.bytes).not.toBe(wrapped.bytes)
      wrapped.bytes[0] = 42
      return accepted()
    })).rejects.toThrow('changed during')
    const second = await cache.load(request, fetch)
    await verify(cache, cache.alias(second, { ...second, entries: [] }), accepted)
    await verify(cache, await cache.load(request, fetch), () => { throw new Error('must reuse') })
    expect(fetch).toHaveBeenCalledTimes(2)
  })
})

it('keeps application layouts distinct in cache lookup and verification', async () => {
  const cache = createVerifiedContentCache(), fetch = vi.fn(content), verifier = vi.fn(accepted)
  const flat = { ...request, layout: 'flat-v1' }, rooted = { ...request, layout: 'rooted-v1' }
  await verify(cache, await cache.load(flat, fetch), verifier, flat)
  const next = await cache.load(rooted, fetch)
  expect(fetch).toHaveBeenCalledTimes(2)
  await expect(verify(cache, next, verifier, flat)).rejects.toThrow('snapshot mismatch')
  await verify(cache, next, verifier, rooted)
  expect(verifier).toHaveBeenCalledTimes(2)
})
