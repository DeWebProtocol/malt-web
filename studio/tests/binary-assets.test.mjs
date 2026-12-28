import { expect, test } from 'vitest'
import { verifierWasmURL, writerAssets } from '../src/lib/binary-assets.mjs'
import { browserWriterAssetURLs } from '@dewebprotocol/malt/writer'

const version = 'b'.repeat(64)
const origin = 'https://static.example'

test('default and unversioned development assets stay on the Studio origin', () => {
  expect(verifierWasmURL('', origin)).toBe('/verifier/malt-verifier.wasm')
  expect(writerAssets('', origin)).toEqual({ baseURL: '/writer/' })
  expect(verifierWasmURL(version, '')).toBe(`/verifier/${version}/malt-verifier.wasm`)
  expect(writerAssets(version, '')).toEqual({ baseURL: `/writer/${version}/` })
})

test('only versioned binaries move off origin, including the sibling writer table', () => {
  const { baseURL, wasmURL } = writerAssets(version, origin + '/')
  const local = browserWriterAssetURLs(baseURL, 'https://studio.example')
  expect(local.worker).toBe(`https://studio.example/writer/${version}/malt-writer-worker.mjs`)
  expect(local.controller).toBe(`https://studio.example/writer/${version}/malt-writer-workers.mjs`)
  expect(wasmURL).toBe(`${origin}/writer/${version}/malt-writer.wasm`)
  expect(new URL('table.bin', wasmURL).href).toBe(`${origin}/writer/${version}/table.bin`)
  expect(verifierWasmURL(version, origin)).toBe(`${origin}/verifier/${version}/malt-verifier.wasm`)
})

test.each(['http://cdn.example', 'https://cdn.example/path', 'https://cdn.example?x',
  'https://cdn.example/#x', 'https://user@cdn.example'])('reject unsafe origin %s', value => {
  expect(() => writerAssets(version, value)).toThrow(/HTTPS origin/)
})
