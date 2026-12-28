// Only data fetched by the workers may live on a separate origin. The worker
// entry points and the writer controller must stay on the Studio origin.
function binaryURL(path, origin) {
  if (!origin) return path
  const url = new URL(origin)
  if (url.protocol !== 'https:' || url.href !== url.origin + '/') {
    throw new Error('VITE_MALT_STATIC_ORIGIN must be a bare HTTPS origin')
  }
  return url.origin + path
}

export function verifierWasmURL(version, origin = import.meta.env.VITE_MALT_STATIC_ORIGIN) {
  if (!version) return '/verifier/malt-verifier.wasm'
  return binaryURL(`/verifier/${version}/malt-verifier.wasm`, origin)
}

export function writerAssets(version, origin = import.meta.env.VITE_MALT_STATIC_ORIGIN) {
  if (!version) return { baseURL: '/writer/' }
  const baseURL = `/writer/${version}/`
  // The SDK resolves the checksum-named precomputation table beside the WASM.
  if (!origin) return { baseURL }
  return { baseURL, wasmURL: binaryURL(baseURL + 'malt-writer.wasm', origin) }
}
