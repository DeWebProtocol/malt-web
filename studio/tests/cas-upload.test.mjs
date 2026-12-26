import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createCASBlockStager, maxCASPutBatchDecodedBytes } from '../src/lib/cas-upload.mjs'
import { fetchImmutableWithRetry } from '../src/lib/immutable-fetch.mjs'
import { rawCID } from './helpers/authentication.mjs'

afterEach(() => { vi.useRealTimers(); vi.restoreAllMocks(); vi.unstubAllGlobals() })

describe('staged immutable CAS blocks', () => {
  it('computes CIDs locally, snapshots bytes, and uploads each distinct block once', async () => {
    const putBlocks = vi.fn(async (blocks) => blocks.map(({ cid }) => cid))
    const stager = createCASBlockStager({ putBlocks }), bytes = new Uint8Array([1, 2])
    const first = await stager.stage(bytes, 0x310002)
    expect(first).toBe(await rawCID(bytes, 0x310002))
    expect(await stager.stage(bytes, 0x310002)).toBe(first)
    const differentCodec = await stager.stage(bytes, 0x55)
    expect(differentCodec).not.toBe(first)
    expect(putBlocks).not.toHaveBeenCalled()
    bytes.fill(9)
    await stager.flush()
    expect(putBlocks).toHaveBeenCalledOnce()
    expect(putBlocks.mock.calls[0][0].map(({ bytes }) => [...bytes])).toEqual([[1, 2], [1, 2]])
    await stager.stage(new Uint8Array([1, 2]), 0x310002)
    await stager.flush()
    expect(putBlocks).toHaveBeenCalledOnce()
  })

  it('splits manifest batches at 8 MiB and stores an oversized block alone', async () => {
    const putBlocks = vi.fn(async (blocks) => blocks.map(({ cid }) => cid))
    const stager = createCASBlockStager({ putBlocks })
    for (const [size, fill] of [[4 * 1024 ** 2, 1], [4 * 1024 ** 2, 2], [9 * 1024 ** 2, 3], [1, 4]]) {
      await stager.stage(new Uint8Array(size).fill(fill), 0x310002)
    }
    await stager.flush()
    expect(putBlocks.mock.calls.map(([blocks]) => blocks.map(({ bytes }) => bytes.byteLength)))
      .toEqual([[4 * 1024 ** 2, 4 * 1024 ** 2], [9 * 1024 ** 2], [1]])
  })

  it('splits at 4096 blocks even when the byte limit is not reached', async () => {
    const putBlocks = vi.fn(async (blocks) => blocks.map(({ cid }) => cid))
    const stager = createCASBlockStager({ putBlocks })
    for (let index = 0; index < 4097; index++) {
      await stager.stage(new TextEncoder().encode(String(index)), 0x310002)
    }
    await stager.flush()
    expect(putBlocks.mock.calls.map(([blocks]) => blocks.length)).toEqual([4096, 1])
  })

  it('bounds staged bytes before persistence', async () => {
    const putBlocks = vi.fn(), stager = createCASBlockStager({ putBlocks })
    await expect(stager.stage(new Uint8Array(maxCASPutBatchDecodedBytes + 1), 0x310002)).rejects.toThrow('64 MiB')
    for (let index = 0; index < 8; index++) {
      await stager.stage(new Uint8Array(8 * 1024 ** 2).fill(index), 0x310002)
    }
    await expect(stager.stage(new Uint8Array([9]), 0x310002)).rejects.toThrow('Staged directory manifests exceed')
    expect(putBlocks).not.toHaveBeenCalled()
  })

  it('keeps an unconfirmed batch pending and rechecks its CIDs on retry', async () => {
    const putBlocks = vi.fn().mockResolvedValueOnce(['bafkqaaa'])
      .mockImplementation(async (blocks) => blocks.map(({ cid }) => cid))
    const stager = createCASBlockStager({ putBlocks })
    const cid = await stager.stage(new Uint8Array([1]), 0x310002)
    await expect(stager.flush()).rejects.toThrow('staged manifest CIDs')
    await stager.flush()
    expect(putBlocks).toHaveBeenCalledTimes(2)
    expect(putBlocks.mock.calls[1][0][0].cid).toBe(cid)
  })

  it('does not persist a staged batch after cancellation', async () => {
    const controller = new AbortController(), putBlocks = vi.fn()
    const stager = createCASBlockStager({ putBlocks, signal: controller.signal })
    await stager.stage(new Uint8Array([1]), 0x310002)
    const reason = new Error('signed out')
    controller.abort(reason)
    await expect(stager.flush()).rejects.toBe(reason)
    expect(putBlocks).not.toHaveBeenCalled()
  })
})

describe('CAS rate-limit retries', () => {
  const url = 'https://gateway.example/api/v1/buckets/bkt_test/cas/batch'
  const options = () => ({ method: 'POST', body: '{"immutable":"bytes"}', credentials: 'include', signal: new AbortController().signal })
  const limited = (retryAfter) => new Response('Too many requests', {
    status: 429, headers: retryAfter == null ? {} : { 'Retry-After': retryAfter }
  })
  beforeEach(() => { vi.useFakeTimers(); vi.spyOn(Math, 'random').mockReturnValue(0) })

  it('honors Retry-After seconds and resends the same body and credentials', async () => {
    const request = options(), response = new Response('stored'), rejected = limited('2')
    const cancel = vi.spyOn(rejected.body, 'cancel')
    const send = vi.fn().mockResolvedValueOnce(rejected).mockResolvedValueOnce(response)
    vi.stubGlobal('fetch', send)
    const pending = fetchImmutableWithRetry(url, request)
    await vi.advanceTimersByTimeAsync(1999)
    expect(send).toHaveBeenCalledTimes(1)
    await vi.advanceTimersByTimeAsync(1)
    expect(await pending).toBe(response)
    expect(send).toHaveBeenNthCalledWith(2, url, request)
    expect(cancel).toHaveBeenCalledOnce()
    expect(vi.getTimerCount()).toBe(0)
  })

  it('honors an HTTP-date Retry-After', async () => {
    vi.setSystemTime(new Date('2026-10-08T00:00:00Z'))
    const send = vi.fn().mockResolvedValueOnce(limited('Thu, 08 Oct 2026 00:00:03 GMT')).mockResolvedValueOnce(new Response('stored'))
    vi.stubGlobal('fetch', send)
    const pending = fetchImmutableWithRetry(url, options())
    await vi.advanceTimersByTimeAsync(2999)
    expect(send).toHaveBeenCalledTimes(1)
    await vi.advanceTimersByTimeAsync(1)
    expect((await pending).status).toBe(200)
    expect(send).toHaveBeenCalledTimes(2)
  })

  it.each([undefined, 'invalid', '0'])('backs off exponentially when Retry-After is %s', async (retryAfter) => {
    const send = vi.fn().mockResolvedValueOnce(limited(retryAfter)).mockResolvedValueOnce(limited(retryAfter)).mockResolvedValueOnce(new Response('stored'))
    vi.stubGlobal('fetch', send)
    const pending = fetchImmutableWithRetry(url, options())
    await vi.advanceTimersByTimeAsync(999)
    expect(send).toHaveBeenCalledTimes(1)
    await vi.advanceTimersByTimeAsync(1)
    expect(send).toHaveBeenCalledTimes(2)
    await vi.advanceTimersByTimeAsync(1999)
    expect(send).toHaveBeenCalledTimes(2)
    await vi.advanceTimersByTimeAsync(1)
    expect((await pending).status).toBe(200)
    expect(send).toHaveBeenCalledTimes(3)
  })

  it('stops after four retries and returns the last 429 body', async () => {
    const send = vi.fn(async () => limited())
    vi.stubGlobal('fetch', send)
    const pending = fetchImmutableWithRetry(url, options())
    await vi.runAllTimersAsync()
    const response = await pending
    expect(send).toHaveBeenCalledTimes(5)
    expect(response.status).toBe(429)
    expect(await response.text()).toBe('Too many requests')
    expect(vi.getTimerCount()).toBe(0)
  })

  it('cancels a pending retry immediately and releases its timer', async () => {
    const controller = new AbortController(), reason = new Error('upload timeout')
    const send = vi.fn(async () => limited('30'))
    vi.stubGlobal('fetch', send)
    const pending = fetchImmutableWithRetry(url, { ...options(), signal: controller.signal }).catch((error) => error)
    await vi.advanceTimersByTimeAsync(0)
    expect(vi.getTimerCount()).toBe(1)
    controller.abort(reason)
    expect(await pending).toBe(reason)
    expect(vi.getTimerCount()).toBe(0)
    await vi.advanceTimersByTimeAsync(30_000)
    expect(send).toHaveBeenCalledOnce()
  })

  it('does not start an already-cancelled upload', async () => {
    const controller = new AbortController(), send = vi.fn(), reason = new Error('cancelled')
    controller.abort(reason)
    vi.stubGlobal('fetch', send)
    await expect(fetchImmutableWithRetry(url, { ...options(), signal: controller.signal })).rejects.toBe(reason)
    expect(send).not.toHaveBeenCalled()
  })

  it('surfaces a longer Retry-After instead of retrying before the server permits it', async () => {
    const response = limited('120'), send = vi.fn(async () => response)
    vi.stubGlobal('fetch', send)
    expect(await fetchImmutableWithRetry(url, options())).toBe(response)
    expect(await response.text()).toBe('Too many requests')
    expect(send).toHaveBeenCalledOnce()
    expect(vi.getTimerCount()).toBe(0)
  })

  it.each([401, 403, 413, 503])('leaves HTTP %s to the caller without retrying', async (status) => {
    const response = new Response('failure', { status }), send = vi.fn(async () => response)
    vi.stubGlobal('fetch', send)
    expect(await fetchImmutableWithRetry(url, options())).toBe(response)
    expect(send).toHaveBeenCalledOnce()
    expect(vi.getTimerCount()).toBe(0)
  })
})
