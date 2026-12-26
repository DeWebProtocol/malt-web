// The same public SDK Workers used in the browser, with only local file I/O.
import assert from 'node:assert/strict'
import { loadBrowserVerifier } from '@dewebprotocol/malt/verifier'
import { resolveWasmAssetVersions } from '@dewebprotocol/malt/vite'
import { createReleaseWriter, LocalWorker, verifierURL } from '../../scripts/release-writer.mjs'

export async function loadWriter(backend) {
  const writer = await createReleaseWriter()
  try {
    await writer.whenReady(backend)
    const status = writer.status(backend)
    assert.equal(status.state, 'ready')
    if (backend === 'kzg') assert.equal(status.kzgPrecompute, 'ready', status.precomputeError)
    return writer
  } catch (error) {
    writer.terminate()
    throw error
  }
}

export async function loadVerifier() {
  resolveWasmAssetVersions()
  globalThis.Worker = LocalWorker
  globalThis.window = globalThis
  globalThis.document = { baseURI: 'file:///' }
  try {
    return await loadBrowserVerifier({ wasmURL: verifierURL })
  } finally {
    delete globalThis.window
    delete globalThis.document
  }
}
