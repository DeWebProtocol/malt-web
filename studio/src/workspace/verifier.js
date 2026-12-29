import { consoleReleaseChangedCode } from '../lib/console-release.mjs'
import { createBrowserVerifierLease, loadBrowserVerifier, releaseBrowserVerifier } from '@dewebprotocol/malt'

export function createVerifier(state, actions, lifetime) {
  const { verifierWarmupState, activeVerifierDemands } = state

  let verifierLoaderLease = null

  let explorerVerifierLoaderPromise = null

  let explorerVerifierLoaderLease = null

  function verifierAbortError() {
    return new DOMException('local verifier request was cancelled', 'AbortError')
  }

  let checkedAt = -Infinity
  async function guardConsoleAssetStart() {
    if (!lifetime.componentActive) throw verifierAbortError()
    // One successful release check covers the Worker starts in this burst.
    // Error recovery and explicit release checks bypass this short window.
    if (performance.now() - checkedAt < 3000) return
    await actions.ensureCurrentConsoleRelease()
    checkedAt = performance.now()
    if (!lifetime.componentActive) throw verifierAbortError()
  }

  function waitForVerifierWithSignal(promise, signal) {
    if (!signal) return promise
    if (signal.aborted) return Promise.reject(verifierAbortError())
    return new Promise((resolve, reject) => {
      const cleanup = () => signal.removeEventListener('abort', onAbort)
      const onAbort = () => {
        cleanup()
        reject(verifierAbortError())
      }
      signal.addEventListener('abort', onAbort, { once: true })
      Promise.resolve(promise).then(
        (value) => {
          cleanup()
          resolve(value)
        },
        (err) => {
          cleanup()
          reject(err)
        }
      )
    })
  }

  function warmLocalVerifier() {
    if (lifetime.verifierLoaderPromise) {
      return lifetime.verifierLoaderPromise
    }
    verifierWarmupState.value = 'loading'
    const lease = createBrowserVerifierLease()
    verifierLoaderLease = lease
    const initializing = startVerifier(lease)
    lifetime.verifierLoaderPromise = initializing
    void initializing.then(
      () => {
        if (lifetime.verifierLoaderPromise === initializing && lifetime.componentActive) {
          verifierWarmupState.value = 'ready'
        }
      },
      (err) => {
        if (lifetime.verifierLoaderPromise === initializing) {
          lifetime.verifierLoaderPromise = null
          if (verifierLoaderLease === lease) {
            verifierLoaderLease = null
          }
          releaseBrowserVerifier(lease)
          if (lifetime.componentActive) {
            verifierWarmupState.value = 'idle'
          }
        }
        if (lifetime.componentActive && err?.name !== 'AbortError' && err?.code !== consoleReleaseChangedCode) {
          void actions.ensureCurrentConsoleRelease().catch(() => {
            // A release mismatch already triggered a reload. Preserve the
            // original verifier failure when the active release is unchanged.
          })
        }
      }
    )
    return initializing
  }

  async function startVerifier(lease, channel) {
    let wasmURL = actions.verifierWasmURL()
    if (typeof wasmURL !== 'string') {
      wasmURL = await wasmURL
      // A release during the shared download must not revive a retired lease.
      const current = channel === 'explorer' ? explorerVerifierLoaderLease : verifierLoaderLease
      if (lease !== current || !lifetime.componentActive) throw verifierAbortError()
    }
    return loadBrowserVerifier({
      wasmURL,
      beforeWorkerStart: guardConsoleAssetStart,
      lease,
      ...(channel ? { channel } : {})
    })
  }

  function releaseLocalVerifier() {
    if (!verifierLoaderLease) {
      return
    }
    const lease = verifierLoaderLease
    verifierLoaderLease = null
    lifetime.verifierLoaderPromise = null
    releaseBrowserVerifier(lease)
    verifierWarmupState.value = 'idle'
  }

  function warmExplorerVerifier() {
    if (explorerVerifierLoaderPromise) {
      return explorerVerifierLoaderPromise
    }
    const lease = createBrowserVerifierLease()
    explorerVerifierLoaderLease = lease
    const initializing = startVerifier(lease, 'explorer')
    explorerVerifierLoaderPromise = initializing
    void initializing.catch((err) => {
      if (explorerVerifierLoaderPromise !== initializing) return
      explorerVerifierLoaderPromise = null
      if (explorerVerifierLoaderLease === lease) {
        explorerVerifierLoaderLease = null
      }
      releaseBrowserVerifier(lease)
      if (lifetime.componentActive && err?.name !== 'AbortError' && err?.code !== consoleReleaseChangedCode) {
        void actions.ensureCurrentConsoleRelease().catch(() => {
          // A release mismatch already triggered a reload. Preserve the
          // original verifier failure when the active release is unchanged.
        })
      }
    })
    return initializing
  }

  function releaseExplorerVerifier() {
    if (!explorerVerifierLoaderLease) {
      return
    }
    const lease = explorerVerifierLoaderLease
    explorerVerifierLoaderLease = null
    explorerVerifierLoaderPromise = null
    releaseBrowserVerifier(lease)
  }

  async function withLocalVerifier(signal, operation) {
    if (signal?.aborted) throw verifierAbortError()
    const demand = { signal }
    activeVerifierDemands.add(demand)
    try {
      const provider = await waitForVerifierWithSignal(warmLocalVerifier(), signal)
      if (signal?.aborted) throw verifierAbortError()
      return await operation(provider)
    } finally {
      activeVerifierDemands.delete(demand)
    }
  }

  async function withExplorerVerifier(signal, operation) {
    if (signal?.aborted) throw verifierAbortError()
    const demand = { signal, channel: 'explorer' }
    activeVerifierDemands.add(demand)
    try {
      const provider = await waitForVerifierWithSignal(warmExplorerVerifier(), signal)
      if (signal?.aborted) throw verifierAbortError()
      return await operation(provider)
    } finally {
      activeVerifierDemands.delete(demand)
    }
  }
  return {
    guardConsoleAssetStart,
    warmLocalVerifier,
    releaseLocalVerifier,
    releaseExplorerVerifier,
    withLocalVerifier,
    withExplorerVerifier
  }
}
