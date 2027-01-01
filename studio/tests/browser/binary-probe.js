import { loadBrowserVerifier } from '@dewebprotocol/malt/verifier'
import { createBrowserMaltWriter } from '@dewebprotocol/malt/writer'
import { verifierWasmURL, writerAssets } from '../../src/lib/binary-assets.mjs'

async function start() {
  const { verifier, writer, cdn } = window.probe
  const provider = await loadBrowserVerifier({ wasmURL: await verifierWasmURL(verifier, cdn) })
  const router = await createBrowserMaltWriter(writerAssets(writer, cdn))
  try {
    await router.whenReady('ipa')
    await router.whenReady('kzg')
    while (router.status('kzg').kzgPrecompute === 'loading') {
      await new Promise(resolve => setTimeout(resolve, 25))
    }
    const status = router.status('kzg')
    return status.precomputeError || status.kzgPrecompute
  } finally {
    router.terminate()
    provider.terminate()
  }
}

start().then(result => { document.body.textContent = result })
  .catch(error => { document.body.textContent = error.stack || String(error) })
