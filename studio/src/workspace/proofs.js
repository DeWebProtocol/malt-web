import { statPath } from '../lib/malt-client.mjs'
import { verifyAuthenticatedContent, withVerifiedUnixFSAbsence } from '../lib/authenticated-unixfs.mjs'

export function createProofs(state, actions, lifetime) {
  const {
    docsURL,
    verifiedContentCache,
    root,
    currentPath,
    busy,
    error,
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
        if (local) {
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

  function proofViewMatches(path) {
    return proofView.value?.path === actions.normalizeOptionalPath(path)
  }

  function proofStatusLabel(path) {
    if (!proofViewMatches(path)) {
      return 'not loaded'
    }
    if (proofView.value?.pending) {
      return 'verifying locally'
    }
    if (!proofView.value?.verification) {
      return 'loaded'
    }
    return proofVerificationLabel(proofView.value)
  }

  function proofVerificationLabel(proof) {
    if (!proof) {
      return 'not loaded'
    }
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

  async function downloadAuthenticationProof() {
    const selected = proofView.value
    let authentication = selected?.authentication
    if (!authentication) return
    // A local binding has no portable path proof. Obtain and verify one only
    // when the user explicitly requests the downloadable evidence.
    if (authentication.source === 'Writer ArcSet') {
      const snapshot = actions.captureWorkspaceSnapshot(currentPath.value)
      busy.value = true
      try {
        await actions.requireSession()
        if (!actions.workspaceSnapshotMatches(snapshot)) return
        const stat = await withDaemonTimeout('fetch path proof', (signal) =>
          statPath({
            ...snapshot,
            path: selected.path,
            signal
          })
        )
        await withDaemonTimeout('verify path proof', (signal) =>
          actions.verifyStatResolve(stat, snapshot.root, signal, selected.path, snapshot.layout)
        )
        if (!actions.workspaceSnapshotMatches(snapshot) || proofView.value !== selected) return
        if (stat.key !== authentication.target || stat.payload !== authentication.payload) {
          throw new Error('Path proof differs from the verified Writer binding')
        }
        authentication = stat.authentication
        proofView.value = { ...selected, authentication }
      } catch (err) {
        if (actions.workspaceSnapshotMatches(snapshot))
          error.value = err instanceof Error ? err.message : String(err)
        return
      } finally {
        if (actions.workspaceSnapshotMatches(snapshot)) busy.value = false
      }
    }
    const evidence = {}
    for (const name of ['node', 'payload', 'range']) {
      const pair = authentication[name]
      if (pair) evidence[name] = { request: pair.request, result: pair.result }
    }
    const url = URL.createObjectURL(new Blob([JSON.stringify(evidence, null, 2)], { type: 'application/json' }))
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
    proofViewMatches,
    proofStatusLabel,
    proofVerificationLabel,
    clearPreview,
    openVerifierPage,
    downloadAuthenticationProof
  }
}
