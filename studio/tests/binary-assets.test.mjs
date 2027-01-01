import { afterEach, expect, test, vi } from 'vitest'
import { verifierWasmURL, writerAssets } from '../src/lib/binary-assets.mjs'
import { browserWriterAssetURLs } from '@dewebprotocol/malt/writer'
import { maltCoreRelease } from '@dewebprotocol/malt/release'

const version = 'b'.repeat(64)
const origin = 'https://static.example'
const localPath = `/verifier/${version}/malt-verifier.wasm`
const path = `/writer/${maltCoreRelease.wasmSha256}/malt-writer.wasm`

afterEach(() => {
  vi.unstubAllGlobals()
  vi.useRealTimers()
})

test('default and unversioned development assets stay on the Studio origin', () => {
  expect(verifierWasmURL('', origin)).toBe('/verifier/malt-verifier.wasm')
  expect(writerAssets('', origin)).toEqual({ baseURL: '/writer/' })
  expect(verifierWasmURL(version, '')).toBe(localPath)
  expect(writerAssets(version, '')).toEqual({ baseURL: `/writer/${version}/` })
  expect(verifierWasmURL(version, location.origin)).toBe(localPath)
})

test('writer scripts stay local and configuring a writer does not download the table', () => {
  const fetch = vi.fn()
  vi.stubGlobal('fetch', fetch)
  const { baseURL, importController } = writerAssets(version, origin + '/')
  const local = browserWriterAssetURLs(baseURL, 'https://studio.example')
  expect(local.worker).toBe(`https://studio.example/writer/${version}/malt-writer-worker.mjs`)
  expect(local.controller).toBe(`https://studio.example/writer/${version}/malt-writer-workers.mjs`)
  expect(importController).toBeTypeOf('function')
  expect(fetch).not.toHaveBeenCalled()
})

test('concurrent leases share one credential-free, integrity-checked request', async () => {
  const fetch = vi.fn().mockResolvedValue(new Response('wasm', { headers: { 'content-type': 'application/wasm' } }))
  vi.stubGlobal('fetch', fetch)
  vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:verified')
  const first = verifierWasmURL(version, origin)
  expect(verifierWasmURL(version, origin)).toBe(first)
  expect(await first).toBe('blob:verified')
  expect(fetch).toHaveBeenCalledTimes(1)
  expect(fetch).toHaveBeenCalledWith(origin + path, expect.objectContaining({
    credentials: 'omit', redirect: 'error',
    integrity: 'sha256-' + Buffer.from(maltCoreRelease.wasmSha256, 'hex').toString('base64')
  }))
})

test.each([404, 429, 503, 200])('fall back on HTTP %i or an HTML error page', async status => {
  const cdn = `https://cdn${status}.example`
  const fetch = vi.fn().mockResolvedValue(new Response('error', { status, headers: { 'content-type': 'text/html' } }))
  vi.stubGlobal('fetch', fetch)
  expect(await verifierWasmURL(version, cdn)).toBe(path)
  expect(await verifierWasmURL(version, cdn)).toBe(path)
  expect(fetch).toHaveBeenCalledTimes(1)
})

test('abort a stalled response body and return the versioned local URL', async () => {
  vi.useFakeTimers()
  vi.stubGlobal('fetch', async (_, { signal }) => ({
    status: 200, headers: new Headers({ 'content-type': 'application/wasm' }),
    blob: () => new Promise((_, reject) => signal.addEventListener('abort', () => reject(signal.reason)))
  }))
  const result = verifierWasmURL(version, 'https://slow.example')
  await vi.advanceTimersByTimeAsync(3000)
  expect(await result).toBe(path)
})

test.each(['http://cdn.example', 'https://cdn.example/path', 'https://cdn.example?x',
  'https://cdn.example/#x', 'https://user@cdn.example'])('reject unsafe origin %s', value => {
  expect(() => writerAssets(version, value)).toThrow(/HTTPS origin/)
})
