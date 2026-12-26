// Run the locked malt-ts Worker in a Node build without a browser or network.
// Only adapt worker_threads and file I/O. malt-ts owns RPC and the WASM ABI.
import { readFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { Worker } from 'node:worker_threads'
import { maltWasmAssetsDirectory, resolveWasmAssetVersions } from '@dewebprotocol/malt/vite'
import { maltCoreRelease } from '@dewebprotocol/malt/release'
import { createBrowserMaltWriter } from '@dewebprotocol/malt/writer'

const assets = maltWasmAssetsDirectory()
export const verifierURL = pathToFileURL(resolve(assets, 'verifier/malt-verifier.wasm')).href
const tableURL = pathToFileURL(resolve(assets, `writer/kzg-precomputed.${maltCoreRelease.tableSha256}.bin`)).href

// The browser SDK uses event handlers for its verifier and listeners for its writer.
export class LocalWorker extends Worker {
  constructor(url) {
    super(new URL('./release-worker.mjs', import.meta.url), {
      workerData: { url: String(url), assets: [verifierURL, tableURL] }, execArgv: []
    })
  }

  addEventListener(type, listener) {
    this.on(type, data => listener(type === 'message' ? { data } : { error: data, message: data.message }))
  }

  set onmessage(listener) { this.addEventListener('message', listener) }
  set onerror(listener) { this.addEventListener('error', listener) }
  set onmessageerror(listener) { this.addEventListener('messageerror', listener) }
}

const workerFactory = ({ workerURL }) => new LocalWorker(workerURL)

export async function createReleaseWriter() {
  resolveWasmAssetVersions(assets)
  return createBrowserMaltWriter({
    browserOrigin: 'file:///',
    kzgPrecompute: 'eager',
    baseURL: pathToFileURL(resolve(assets, 'writer')),
    async importController(url) {
      const { createMaltWriterWorker } = await import(url)
      return {
        async createMaltWriterWorker(options) {
          const module = await WebAssembly.compile(await readFile(new URL(options.wasmURL)))
          return createMaltWriterWorker({ ...options, module, workerFactory })
        }
      }
    }
  })
}
