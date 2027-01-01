import { maltCoreRelease } from '@dewebprotocol/malt/release'

// A worker can be restarted or reused by another lease. Keep one verified
// object URL per versioned asset for the document lifetime, including BFCache.
const downloads = new Map()

function staticOrigin(value) {
  if (!value) return ''
  const url = new URL(value)
  if (url.protocol !== 'https:' || url.href !== url.origin + '/') {
    throw new Error('VITE_MALT_STATIC_ORIGIN must be a bare HTTPS origin')
  }
  return url.origin === globalThis.location?.origin ? '' : url.origin
}

async function download(url, digest, type) {
  const abort = new AbortController()
  // The precomputation table is about four times larger than a WASM module.
  const timer = setTimeout(() => abort.abort(), type === 'application/wasm' ? 3000 : 5000)
  try {
    const integrity = 'sha256-' + btoa(String.fromCharCode(...digest.match(/../g).map(b => parseInt(b, 16))))
    const response = await fetch(url, {
      credentials: 'omit', redirect: 'error', signal: abort.signal, integrity
    })
    if (response.status !== 200 || response.headers.get('content-type')?.split(';')[0].trim() !== type) {
      throw new Error('Unexpected static asset response')
    }
    return URL.createObjectURL(await response.blob())
  } finally {
    clearTimeout(timer)
  }
}

function binaryURL(origin, path, digest, type) {
  const url = origin + path
  if (!downloads.has(url)) {
    // Let the SDK request the original path directly on failure. Remember
    // that choice so subsequent leases do not wait for a broken CDN again.
    downloads.set(url, download(url, digest, type).catch(() => path))
  }
  return downloads.get(url)
}

function sharedWasm(cdn) {
  const sha = maltCoreRelease.wasmSha256
  return binaryURL(cdn, '/writer/' + sha + '/malt-writer.wasm', sha, 'application/wasm')
}

export function verifierWasmURL(version, origin = import.meta.env.VITE_MALT_STATIC_ORIGIN) {
  if (!version) return '/verifier/malt-verifier.wasm'
  const path = `/verifier/${version}/malt-verifier.wasm`
  const cdn = staticOrigin(origin)
  return cdn ? sharedWasm(cdn) : path
}

export function writerAssets(version, origin = import.meta.env.VITE_MALT_STATIC_ORIGIN) {
  if (!version) return { baseURL: '/writer/' }
  const baseURL = `/writer/${version}/`
  const cdn = staticOrigin(origin)
  if (!cdn) return { baseURL }

  // Keep executable scripts on Studio. Resolve binaries only when the SDK
  // actually starts a backend, after its release guard. IPA needs no table.
  return {
    baseURL,
    async importController(url) {
      const controller = await import(/* @vite-ignore */ url)
      return {
        async createMaltWriterWorker(options) {
          const table = options.backend === 'kzg' && options.kzgPrecompute !== 'disabled'
          const [wasmURL, kzgPrecomputeURL] = await Promise.all([
            sharedWasm(cdn),
            table ? binaryURL(cdn, baseURL + `kzg-precomputed.${maltCoreRelease.tableSha256}.bin`,
              maltCoreRelease.tableSha256, 'application/octet-stream') : undefined
          ])
          options.signal?.throwIfAborted()
          return controller.createMaltWriterWorker({ ...options, wasmURL, kzgPrecomputeURL })
        }
      }
    }
  }
}
