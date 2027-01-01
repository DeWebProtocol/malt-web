import { statPath } from '../lib/malt-client.mjs'
import { verifyAuthenticatedContent, withVerifiedUnixFSAbsence } from '../lib/authenticated-unixfs.mjs'

// Share the same allowlist between the visible JSON and the download.
export function portableProofText(view) {
  if (!view?.verification?.valid) return ''
  const proof = view.gatewayProof ?? view.authentication
  if (!proof?.node || proof.source === 'Writer ArcSet') return ''
  const evidence = {}
  for (const name of ['node', 'payload', 'metadata', 'range']) {
    const pair = proof[name]
    if (pair) evidence[name] = { request: pair.request, result: pair.result }
  }
  return JSON.stringify(evidence, null, 2)
}

export function createProofs(state, actions, lifetime) {
  const {
    docsURL,
    verifiedContentCache,
    root,
    currentPath,
    preview,
    previewMode,
    previewView,
    proofView,
    verifiedPaths,
    daemonRequestTimeoutMs,
    activeDaemonControllers,
    selectedBucket
  } = state

  async function verifyContentAndMark(
    path,
    payload,
    snapshot = null,
    timing = null,
    verifierRunner = actions.withLocalVerifier
  ) {
    const verificationRoot = snapshot?.root || root.value.trim()
    return verifiedContentCache
      .verify(
        { root: verificationRoot, path, layout: snapshot?.layout || selectedBucket.value?.layout, payload },
        (candidate, local) =>
          verifyUncachedContentAndMark(path, candidate, snapshot, timing, verifierRunner, verificationRoot, local)
      )
      .then((result) => {
        if (snapshot ? actions.workspaceSnapshotMatches(snapshot) : root.value.trim() === verificationRoot)
          markVerification(path, true, verificationRoot)
        actions.finishDirectoryVerificationTiming(timing, 'verified')
        return result
      })
      .catch((error) => {
        if (snapshot ? actions.workspaceSnapshotMatches(snapshot) : root.value.trim() === verificationRoot)
          markVerification(path, false, verificationRoot)
        actions.finishDirectoryVerificationTiming(timing, 'failed', error)
        throw error
      })
  }

  async function verifyUncachedContentAndMark(
    path,
    payload,
    snapshot,
    timing,
    verifierRunner,
    verificationRoot,
    local
  ) {
    try {
      return await withDaemonTimeout('verify proof and payload locally', async (signal) => {
        actions.markVerificationTiming(timing, 'localVerificationStartedAt')
        if (local?.payloadKind === 'raw') {
          return verifyAuthenticatedContent({
            payload,
            expectedRoot: verificationRoot,
            expectedPath: path,
            layout: local.layout,
            local,
            signal
          })
        }
        return verifierRunner(signal, (provider) => {
          actions.markVerificationTiming(timing, 'verifierStartedAt')
          return verifyAuthenticatedContent({
            payload,
            local,
            expectedRoot: verificationRoot,
            expectedPath: path,
            layout: snapshot?.layout || selectedBucket.value?.layout,
            provider,
            signal,
            onPayloadVerification: () => actions.markVerificationTiming(timing, 'payloadStartedAt')
          })
        })
      })
    } catch (error) {
      if (!snapshot || actions.workspaceSnapshotMatches(snapshot)) markVerification(path, false, verificationRoot)
      actions.finishDirectoryVerificationTiming(timing, 'failed', error)
      throw error
    }
  }

  async function withDaemonTimeout(label, operation, timeoutMs = daemonRequestTimeoutMs) {
    if (!lifetime.componentActive) {
      throw new Error(`${label} cancelled because the page was closed`)
    }
    const controller = new AbortController()
    activeDaemonControllers.add(controller)
    const timeout = window.setTimeout(() => controller.abort(), timeoutMs)
    try {
      const result = await withVerifiedUnixFSAbsence(operation, actions.withLocalVerifier, controller.signal)
      if (!lifetime.componentActive) {
        throw new Error(`${label} cancelled because the page was closed`)
      }
      return result
    } catch (err) {
      if (err?.name === 'AbortError') {
        throw new Error(`${label} timed out after ${Math.round(timeoutMs / 1000)} seconds`)
      }
      throw err
    } finally {
      window.clearTimeout(timeout)
      activeDaemonControllers.delete(controller)
    }
  }

  function markVerification(path, valid, verificationRoot = root.value) {
    if (!lifetime.componentActive) return
    verifiedPaths.value = {
      ...verifiedPaths.value,
      [verificationKey(verificationRoot, path)]: Boolean(valid)
    }
    actions.persistProfile()
  }

  function verificationState(path) {
    const key = verificationKey(root.value, path)
    if (!(key in verifiedPaths.value)) {
      return null
    }
    return verifiedPaths.value[key]
  }

  function verificationKey(rootValue, path) {
    return `${rootValue || ''}\n${actions.normalizeOptionalPath(path)}`
  }

  function showPreview(nextPreview) {
    actions.resetCopyFeedback()
    preview.value = nextPreview
    previewMode.value = nextPreview.kind === 'text' ? 'code' : 'preview'
    previewView.value = true
    if (nextPreview.body && (nextPreview.kind === 'markdown' || nextPreview.kind === 'text')) {
      void actions.initializeSyntaxHighlighter()
    }
  }

  function proofVerificationLabel(proof) {
    if (!proof) {
      return 'not loaded'
    }
    if (proof.readError) return 'unavailable'
    if (proof.pending) {
      return 'verifying locally'
    }
    if (!proof.verification) {
      return 'loaded'
    }
    if (!proof.verification.valid) return 'invalid'
    return proof.authentication?.source === 'Writer ArcSet' ? 'ArcSet + payload valid' : 'proof + payload valid'
  }

  function clearPreview() {
    actions.resetCopyFeedback()
    if (preview.value?.url) {
      URL.revokeObjectURL(preview.value.url)
    }
    preview.value = null
    previewMode.value = 'code'
    previewView.value = false
  }

  function openVerifierPage() {
    if (typeof window === 'undefined' || !docsURL) return
    window.open(
      new URL('tools/verify', `${docsURL.replace(/\/+$/, '')}/`).toString(),
      '_blank',
      'noopener,noreferrer'
    )
  }

  // Keep the original Writer binding even after a portable proof arrives.
  // An unavailable Gateway must not invalidate a locally verified read.
  async function requestGatewayProof() {
    const selected = proofView.value
    const binding = selected?.authentication
    if (
      binding?.source !== 'Writer ArcSet' ||
      !selected.verification?.valid ||
      selected.gatewayProof ||
      selected.fetchingProof
    ) return
    const snapshot = actions.captureWorkspaceSnapshot(currentPath.value)
    const pending = { ...selected, fetchingProof: true, proofError: '' }
    proofView.value = pending
    const current = () => proofView.value === pending && actions.workspaceSnapshotMatches(snapshot)
    try {
      if (snapshot.root !== binding.root || binding.path !== selected.path)
        throw new Error('The selected path or Root has changed. Reopen it to verify again.')
      await actions.requireSession()
      if (!current()) return
      const stat = await withDaemonTimeout('fetch path proof', (signal) =>
        statPath({ ...snapshot, path: selected.path, signal })
      )
      if (!current()) return
      const checked = await withDaemonTimeout('verify path proof', (signal) =>
        actions.verifyStatResolve(stat, snapshot.root, signal, selected.path, snapshot.layout)
      )
      if (!current()) return
      if (
        !checked?.valid ||
        !stat.authentication?.node ||
        stat.key !== binding.target ||
        stat.payload !== binding.payload
      ) {
        throw new Error('The path proof does not match the verified Writer binding.')
      }
      const { metadata, range } = binding
      proofView.value = { ...selected, gatewayProof: { ...stat.authentication, metadata, range }, proofError: '' }
    } catch (err) {
      if (current()) proofView.value = { ...selected, proofError: err instanceof Error ? err.message : String(err) }
    } finally {
      if (proofView.value === pending) proofView.value = selected
    }
  }

  function downloadAuthenticationProof() {
    const text = state.proofText.value
    if (!text) return
    const url = URL.createObjectURL(new Blob([text], { type: 'application/json' }))
    const anchor = document.createElement('a')
    anchor.href = url
    anchor.download = 'malt-authentication.json'
    anchor.click()
    window.setTimeout(() => URL.revokeObjectURL(url), 1000)
  }
  return {
    verifyContentAndMark,
    withDaemonTimeout,
    markVerification,
    verificationState,
    showPreview,
    requestGatewayProof,
    proofVerificationLabel,
    clearPreview,
    openVerifierPage,
    downloadAuthenticationProof
  }
}
