import { pathBasename, pathParent, readContentBlob, statPath } from '../lib/malt-client.mjs'

export function createFiles(state, actions) {
  const {
    baseURL,
    localHead,
    root,
    currentPath,
    entries,
    directoryCache,
    busy,
    readStatus,
    error,
    uploadResult,
    proofOpen,
    proofView,
    verifiedPaths,
    openMenuPath,
    uploadStatus,
    displayPath
  } = state

  async function selectPublishedHead(result, candidateRoot) {
    // A different merged tree includes remote changes. Leave the current
    // directory in place until the normal verified follow path can install it.
    const head = result.observedHead
    if (head.root === candidateRoot) await selectUploadedRoot(head.root, head)
  }

  async function selectUploadedRoot(selectedRoot, head = null) {
    localHead.value = head
    root.value = selectedRoot
    verifiedPaths.value = {}
    entries.value = []
    actions.resetTreeState()
    actions.clearPreview()
    proofView.value = null
    actions.syncBrowserLocation('replace')
    actions.persistProfile()
    await actions.loadRoot(currentPath.value, { history: 'replace' })
  }

  // Versions come from the verified commit reader. Opening a saved copy
  // never promotes it or supplies a write base for main.
  async function openVersion(versionRoot) {
    if (!versionRoot || state.interactionBusy.value || state.hasLocalChanges.value) return
    if (versionRoot === state.bucketHead.value?.root) return actions.refreshBucketHead()
    currentPath.value = ''
    uploadStatus.value = ''
    uploadResult.value = null
    await selectUploadedRoot(versionRoot)
  }

  async function openCandidateRoot() {
    const candidate = String(uploadResult.value?.candidateRoot || '').trim()
    if (!candidate || uploadResult.value?.selected || state.hasLocalChanges.value || state.interactionBusy.value) {
      return
    }
    error.value = ''
    uploadResult.value = { ...uploadResult.value, selected: true }
    uploadStatus.value =
      uploadResult.value.gatewayPush?.status === 'branched'
        ? 'Conflict candidate opened locally. The Gateway main head is unchanged.'
        : 'Candidate opened locally. Content still requires local proof and payload verification.'
    await selectUploadedRoot(candidate)
  }

  async function openDirectory(entry, options = {}) {
    openMenuPath.value = ''
    if (entry.kind !== 'dir') {
      return
    }
    await actions.loadRoot(entry.path, options)
  }

  async function openEntry(entry, options = {}) {
    openMenuPath.value = ''
    actions.closeFolderCreate()
    actions.closeEntryDelete()
    if (!entry || actions.normalizeOptionalPath(entry.path) === actions.normalizeOptionalPath(displayPath.value)) {
      return
    }
    if (entry.kind === 'unknown') {
      error.value = ''
      busy.value = true
      readStatus.value = 'Loading item…'
      let content
      try {
        await actions.requireSession()
        content = await actions.withDaemonTimeout('read path', (signal) =>
          readContentBlob({
            baseURL: baseURL.value,
            ...actions.gatewayAccess(),
            root: root.value,
            path: entry.path,
            signal
          })
        )
        entry = {
          ...entry,
          kind: content.targetKind === 'prefix' ? 'dir' : 'file',
          storageKind: content.storageKind,
          key: content.key,
          payload: content.payload,
          size: content.bytes.byteLength,
          error: ''
        }
        replaceCachedEntry(entry)
      } catch (err) {
        error.value = err instanceof Error ? err.message : String(err)
        return
      } finally {
        readStatus.value = ''
        busy.value = false
      }
      options = { ...options, content }
    }
    if (!entry || entry.kind === 'unknown') {
      return
    }
    if (entry.kind === 'dir') {
      await openDirectory(entry, options)
      return
    }
    await previewFile(entry, options)
  }

  async function statEntry(entry, options = {}) {
    if (!entry) {
      return null
    }
    if (entry.kind !== 'unknown') {
      return entry
    }
    const snapshot = options.snapshot || null
    if (snapshot && !actions.workspaceSnapshotMatches(snapshot)) {
      return null
    }
    if (!options.silent) {
      error.value = ''
      busy.value = true
      readStatus.value = 'Loading item…'
    }
    try {
      await actions.requireSession()
      if (snapshot && !actions.workspaceSnapshotMatches(snapshot)) return null
      const request = snapshot
        ? {
            baseURL: snapshot.baseURL,
            bucketID: snapshot.bucketID,
            apiKey: snapshot.apiKey,
            layout: snapshot.layout,
            root: snapshot.root
          }
        : {
            baseURL: baseURL.value,
            ...actions.gatewayAccess(),
            root: root.value
          }
      const stat = await actions.withDaemonTimeout('stat path', (signal) =>
        statPath({ ...request, path: entry.path, signal })
      )
      if (snapshot && !actions.workspaceSnapshotMatches(snapshot)) {
        return null
      }
      const resolved = {
        ...entry,
        kind: stat.kind || 'unknown',
        storageKind: stat.storageKind,
        key: stat.key,
        payload: stat.payload,
        size: stat.size,
        error: ''
      }
      replaceCachedEntry(resolved)
      return resolved
    } catch (err) {
      if (snapshot && !actions.workspaceSnapshotMatches(snapshot)) {
        return null
      }
      const failed = {
        ...entry,
        error: err instanceof Error ? err.message : String(err)
      }
      replaceCachedEntry(failed)
      if (!options.silent) {
        error.value = failed.error
      }
      return failed
    } finally {
      if (!options.silent) {
        readStatus.value = ''
        busy.value = false
      }
    }
  }

  function replaceCachedEntry(nextEntry) {
    if (!nextEntry) {
      return
    }
    const parentPath = pathParent(nextEntry.path)
    const replace = (items) =>
      (items || []).map((item) => (item.path === nextEntry.path ? nextEntry : item)).sort(actions.compareEntries)
    if (parentPath === currentPath.value) {
      entries.value = replace(entries.value)
    }
    if (directoryCache.value[parentPath]) {
      directoryCache.value = {
        ...directoryCache.value,
        [parentPath]: replace(directoryCache.value[parentPath])
      }
    }
  }

  async function previewFile(entry, options = {}) {
    openMenuPath.value = ''
    if (entry.kind !== 'file') {
      return
    }
    error.value = ''
    proofView.value = null
    actions.clearPreview()
    if (options.syncURL !== false) {
      actions.syncBrowserLocation(options.history || 'push', entry.path)
    }
    busy.value = true
    readStatus.value = 'Loading file…'
    try {
      await actions.requireSession()
      const payload =
        options.content ??
        (await actions.withDaemonTimeout('read file', (signal) =>
          readContentBlob({
            baseURL: baseURL.value,
            ...actions.gatewayAccess(),
            root: root.value,
            path: entry.path,
            signal
          })
        ))
      if (!payload.authentication) {
        throw new Error('file response did not include ProofList material')
      }
      const verification =
        options.verification ??
        (await actions.verifyContentAndMark(entry.path, payload, null, options.verificationTiming))
      proofView.value = {
        path: entry.path,
        kind: 'file',

        authentication: payload.authentication,
        verification
      }
      const blob = payload.blob
      const contentType = payload.contentType || blob.type || ''
      if (actions.isMarkdownPreview(entry.name, contentType, blob.size)) {
        const body = await blob.text()
        const language = actions.inferPreviewLanguage(entry.name, contentType) || 'markdown'
        actions.showPreview({
          path: entry.path,
          name: entry.name,
          kind: 'markdown',
          language,
          contentType,
          size: blob.size,
          body,
          markup: actions.renderMarkdown(body),
          codeMarkup: actions.highlightCode(body, language)
        })
        return
      }
      if (actions.isImagePreview(entry.name, contentType)) {
        actions.showPreview({
          path: entry.path,
          name: entry.name,
          kind: 'image',
          contentType,
          size: blob.size,
          url: URL.createObjectURL(blob)
        })
        return
      }
      if (actions.isVideoPreview(entry.name, contentType)) {
        actions.showPreview({
          path: entry.path,
          name: entry.name,
          kind: 'video',
          contentType,
          size: blob.size,
          url: URL.createObjectURL(blob)
        })
        return
      }
      if (actions.isAudioPreview(entry.name, contentType)) {
        actions.showPreview({
          path: entry.path,
          name: entry.name,
          kind: 'audio',
          contentType,
          size: blob.size,
          url: URL.createObjectURL(blob)
        })
        return
      }
      if (actions.isPDFPreview(entry.name, contentType)) {
        actions.showPreview({
          path: entry.path,
          name: entry.name,
          kind: 'pdf',
          contentType,
          size: blob.size,
          url: URL.createObjectURL(blob.slice(0, blob.size, 'application/pdf'))
        })
        return
      }
      if (actions.isTextPreview(entry.name, contentType, blob.size)) {
        const body = await blob.text()
        const language = actions.inferPreviewLanguage(entry.name, contentType)
        actions.showPreview({
          path: entry.path,
          name: entry.name,
          kind: 'text',
          language,
          contentType,
          size: blob.size,
          body,
          codeMarkup: actions.highlightCode(body, language)
        })
        return
      }
      actions.showPreview({
        path: entry.path,
        name: entry.name,
        kind: 'binary',
        contentType,
        size: blob.size
      })
    } catch (err) {
      error.value = err instanceof Error ? err.message : String(err)
    } finally {
      readStatus.value = ''
      busy.value = false
    }
  }

  async function downloadFile(entry) {
    openMenuPath.value = ''
    if (entry.kind !== 'file' || typeof window === 'undefined') {
      return
    }
    error.value = ''
    busy.value = true
    readStatus.value = 'Preparing download…'
    try {
      await actions.requireSession()
      const payload = await actions.withDaemonTimeout('download file', (signal) =>
        readContentBlob({
          baseURL: baseURL.value,
          ...actions.gatewayAccess(),
          root: root.value,
          path: entry.path,
          signal
        })
      )
      if (!payload.authentication) {
        throw new Error('file response did not include ProofList material')
      }
      await actions.verifyContentAndMark(entry.path, payload)
      const url = URL.createObjectURL(payload.blob)
      const link = document.createElement('a')
      link.href = url
      link.download = entry.name || pathBasename(entry.path) || 'malt-download'
      document.body.appendChild(link)
      link.click()
      link.remove()
      window.setTimeout(() => URL.revokeObjectURL(url), 1000)
    } catch (err) {
      error.value = err instanceof Error ? err.message : String(err)
    } finally {
      readStatus.value = ''
      busy.value = false
    }
  }

  async function showProof(target) {
    openMenuPath.value = ''
    error.value = ''
    const path = target?.path ?? currentPath.value
    const snapshot = actions.captureWorkspaceSnapshot(currentPath.value)
    proofOpen.value = true
    const selected = proofView.value
    if (selected?.path === path && selected.verification?.valid &&
        selected.authentication?.source === 'Writer ArcSet' && selected.authentication.root === snapshot.root) {
      return actions.requestGatewayProof()
    }
    const pending = { path, pending: true }
    proofView.value = pending
    const current = () => proofView.value === pending && actions.workspaceSnapshotMatches(snapshot)
    busy.value = true
    try {
      await actions.requireSession()
      if (!current()) return
      const payload = await actions.withDaemonTimeout('read proof content', (signal) =>
        readContentBlob({ baseURL: baseURL.value, root: root.value, path, ...actions.gatewayAccess(), signal })
      )
      if (!current()) return
      const kind = target?.kind || (target?.path ? (payload.targetKind === 'prefix' ? 'dir' : 'file') : 'dir')
      if (!payload.authentication) {
        throw new Error('response did not include ProofList material')
      }
      const verification = await actions.verifyContentAndMark(path, payload, snapshot)
      if (!current()) return
      proofView.value = { path, kind, authentication: payload.authentication, verification }
      if (target?.path) {
        replaceCachedEntry({
          ...target,
          kind,
          storageKind: payload.storageKind,
          key: payload.key,
          payload: payload.payload,
          size: payload.bytes.byteLength,
          error: ''
        })
      }
      // The row's Proof command explicitly requests portable evidence.
      if (proofOpen.value) void actions.requestGatewayProof()
    } catch (err) {
      if (current()) proofView.value = { path, readError: err instanceof Error ? err.message : String(err) }
    } finally {
      if (actions.workspaceSnapshotMatches(snapshot)) busy.value = false
    }
  }

  function toggleEntryMenu(entry) {
    openMenuPath.value = openMenuPath.value === entry.path ? '' : entry.path
  }

  async function runEntryAction(action, entry) {
    openMenuPath.value = ''
    if (action === 'proof') {
      await showProof(entry)
      return
    }
    if (entry?.kind === 'unknown') {
      entry = await statEntry(entry)
      if (!entry || entry.kind === 'unknown') {
        return
      }
    }
    if (action === 'delete') {
      actions.beginEntryDelete(entry)
    } else if (action === 'open') {
      await openDirectory(entry)
    } else if (action === 'download') {
      await downloadFile(entry)
    }
  }
  return {
    selectPublishedHead,
    openCandidateRoot,
    openVersion,
    openEntry,
    statEntry,
    previewFile,
    downloadFile,
    toggleEntryMenu,
    runEntryAction
  }
}
