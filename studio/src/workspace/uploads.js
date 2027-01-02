import {
  assertBucketScope,
  joinMaltPath,
  normalizeUploadPath,
  pathBasename,
  uploadPathForFile,
  uploadUnixFSPayloads,
  unixFSLayoutFlatV1
} from '../lib/malt-client.mjs'
import { canInlineRaw } from '../lib/inline-raw.mjs'
import { writerTransactionID } from '../lib/authentication-batch.mjs'
import { verifyAuthenticatedContent, verifyAuthenticatedStat } from '../lib/authenticated-unixfs.mjs'
import { afterRender } from '../state/store.js'

export function createUploads(state, actions, lifetime) {
  const {
    verifiedContentCache,
    apiKey,
    accountPanel,
    bucketHead,
    localHead,
    bucketHeadScope,
    root,
    currentPath,
    uploadInput,
    choosingFiles,
    error,
    uploadResult,
    proofView,
    bucketPickerOpen,
    appMode,
    folderCreateOpen,
    folderNameDraft,
    folderNameInput,
    entryDeleteTarget,
    openMenuPath,
    dropActive,
    dragDepth,
    uploadStatus,
    uploadSuccessToast,
    writeIngressStatus,
    writeIngressPendingCount,
    uploadRequestTimeoutMs,
    uploadSuccessToastDurationMs,
    signedIn,
    interactionBusy,
    bucketConfigured,
    selectedBucket,
    canWriteBucket
  } = state

  let uploadSuccessToastDismissTimer = 0

  function clearUploadSuccessToastTimer() {
    window.clearTimeout(uploadSuccessToastDismissTimer)
    uploadSuccessToastDismissTimer = 0
  }

  function dismissUploadSuccessToast() {
    clearUploadSuccessToastTimer()
    uploadSuccessToast.value = ''
  }

  function showTransientUploadSuccess(message) {
    dismissUploadSuccessToast()
    const expectedMessage = appMode.value ? '' : message || ''
    uploadStatus.value = ''
    uploadSuccessToast.value = expectedMessage
    if (!expectedMessage) return
    uploadSuccessToastDismissTimer = window.setTimeout(() => {
      uploadSuccessToastDismissTimer = 0
      if (uploadSuccessToast.value === expectedMessage) uploadSuccessToast.value = ''
    }, uploadSuccessToastDurationMs)
  }

  function beginPageDrag(event) {
    if (!isFileDrag(event)) {
      return
    }
    event.preventDefault()
    if (!canAcceptFileDrop()) {
      setDropEffect(event, 'none')
      return
    }
    dragDepth.value += 1
    showPageDropTarget(event)
  }

  function handlePageDragOver(event) {
    if (!isFileDrag(event)) {
      return
    }
    event.preventDefault()
    if (!canAcceptFileDrop()) {
      setDropEffect(event, 'none')
      return
    }
    showPageDropTarget(event)
  }

  function handlePageDragLeave(event) {
    if (!isFileDrag(event)) {
      return
    }
    dragDepth.value = Math.max(0, dragDepth.value - 1)
    if (isOutsideViewport(event) || dragDepth.value === 0) {
      schedulePageDragReset()
    }
  }

  async function handlePageDrop(event) {
    if (!isFileDrag(event)) {
      return
    }
    event.preventDefault()
    cancelPageDrag()
    if (!signedIn.value) {
      error.value = 'sign in before uploading'
      return
    }
    await handleDrop(event)
  }

  function showPageDropTarget(event) {
    dropActive.value = true
    setDropEffect(event, 'copy')
    schedulePageDragReset()
  }

  function setDropEffect(event, effect) {
    if (event.dataTransfer) {
      event.dataTransfer.dropEffect = effect
    }
  }

  function canAcceptFileDrop() {
    return (
      !appMode.value &&
      signedIn.value &&
      Boolean(selectedBucket.value) &&
      !bucketPickerOpen.value &&
      Boolean(localHead.value) &&
      canWriteBucket.value &&
      !accountPanel.value &&
      !interactionBusy.value
    )
  }

  function schedulePageDragReset() {
    window.clearTimeout(lifetime.dragResetTimer)
    lifetime.dragResetTimer = window.setTimeout(() => {
      dragDepth.value = 0
      dropActive.value = false
    }, 160)
  }

  function cancelPageDrag() {
    window.clearTimeout(lifetime.dragResetTimer)
    dragDepth.value = 0
    dropActive.value = false
  }

  function isFileDrag(event) {
    return Array.from(event.dataTransfer?.types || []).includes('Files')
  }

  function isOutsideViewport(event) {
    return (
      event.clientX <= 0 ||
      event.clientY <= 0 ||
      event.clientX >= window.innerWidth ||
      event.clientY >= window.innerHeight
    )
  }

  async function beginFolderCreate() {
    if (!canWriteBucket.value || interactionBusy.value) return
    error.value = ''
    folderNameDraft.value = ''
    folderCreateOpen.value = true
    await afterRender()
    folderNameInput.value?.focus()
  }

  function closeFolderCreate() {
    folderCreateOpen.value = false
    folderNameDraft.value = ''
  }

  function cancelFolderCreate() {
    if (interactionBusy.value) return
    closeFolderCreate()
  }

  function closeEntryDelete() {
    entryDeleteTarget.value = null
  }

  function cancelEntryDelete() {
    if (interactionBusy.value) return
    closeEntryDelete()
  }

  function beginEntryDelete(entry) {
    if (!canWriteBucket.value || interactionBusy.value || !entry?.path) return
    error.value = ''
    closeFolderCreate()
    openMenuPath.value = ''
    entryDeleteTarget.value = {
      name: entry.name || pathBasename(entry.path),
      path: entry.path,
      kind: entry.kind
    }
  }

  async function submitEntryDelete() {
    if (!entryDeleteTarget.value || interactionBusy.value) return
    if (!signedIn.value || !selectedBucket.value) {
      error.value = 'choose a Bucket before deleting an item'
      return
    }
    if (!canWriteBucket.value) {
      error.value = 'this Bucket is read-only for the current account'
      return
    }
    const target = { ...entryDeleteTarget.value }
    error.value = ''
    uploadResult.value = null
    proofView.value = null
    actions.clearPreview()
    openMenuPath.value = ''
    try {
      const uploadContext = captureUploadContext()
      await actions.enqueueBucketWriteIntents(uploadContext, [
        {
          kind: 'delete-path',
          path: target.path,
          expectedKind: target.kind
        }
      ])
      closeEntryDelete()
    } catch (err) {
      error.value = err instanceof Error ? err.message : String(err)
      uploadStatus.value = ''
    }
  }

  function immediateFolderName(value) {
    const raw = String(value || '')
    if (!raw || raw !== raw.trim()) {
      throw new Error('folder name must not be empty or start or end with whitespace')
    }
    const normalized = normalizeUploadPath(raw)
    if (normalized.includes('/')) {
      throw new Error('folder name must be one immediate name')
    }
    return normalized
  }

  async function submitFolderCreate() {
    if (interactionBusy.value || !folderCreateOpen.value) return
    if (!signedIn.value || !selectedBucket.value) {
      error.value = 'choose a Bucket before creating a folder'
      return
    }
    if (!canWriteBucket.value) {
      error.value = 'this Bucket is read-only for the current account'
      return
    }
    error.value = ''
    uploadResult.value = null
    proofView.value = null
    actions.clearPreview()
    openMenuPath.value = ''
    uploadStatus.value = ''
    try {
      const folderName = immediateFolderName(folderNameDraft.value)
      const uploadContext = captureUploadContext()
      const folderPath = targetUploadPath(folderName, uploadContext.path)
      await actions.enqueueBucketWriteIntents(uploadContext, [
        {
          kind: 'create-directory',
          path: folderPath
        }
      ])
      closeFolderCreate()
    } catch (err) {
      error.value = err instanceof Error ? err.message : String(err)
      uploadStatus.value = ''
    }
  }

  function showFileChooser() {
    choosingFiles.value = true
    uploadInput.value.click()
  }

  function chooseFiles(event) {
    choosingFiles.value = false
    const files = Array.from(event.target.files || [])
    event.target.value = ''
    if (files.length) return handleDrop({ dataTransfer: { files } })
  }

  function fileType(entry) {
    if (entry.kind !== 'file') return actions.kindLabel(entry)
    const extension = entry.name.split('.').at(-1)
    return extension !== entry.name && /^[a-z0-9]{1,8}$/i.test(extension) ? extension.toUpperCase() : 'File'
  }

  async function handleDrop(event) {
    if (appMode.value) return
    if (bucketPickerOpen.value && signedIn.value && !accountPanel.value) {
      error.value = 'Choose a Bucket before uploading.'
      return
    }
    if (interactionBusy.value) {
      return
    }
    if (!signedIn.value) {
      error.value = 'sign in before uploading'
      return
    }
    if (accountPanel.value) {
      error.value = 'close Profile or Administration before uploading'
      return
    }
    if (!selectedBucket.value) {
      error.value = 'choose a Bucket before uploading'
      return
    }
    if (root.value && !localHead.value) {
      error.value = 'Return to main before uploading.'
      return
    }
    if (!canWriteBucket.value) {
      error.value = 'this Bucket is read-only for the current account'
      return
    }
    dismissUploadSuccessToast()
    error.value = ''
    uploadResult.value = null
    writeIngressStatus.value = 'Scanning dropped files…'
    uploadStatus.value = 'Scanning dropped files…'
    writeIngressPendingCount.value += 1
    try {
      const uploadContext = captureUploadContext()
      const uploadItems = await droppedUploadItems(event.dataTransfer)
      await uploadDropped(uploadItems, uploadContext)
    } catch (err) {
      error.value = err instanceof Error ? err.message : String(err)
      uploadStatus.value = ''
    } finally {
      writeIngressPendingCount.value = Math.max(0, writeIngressPendingCount.value - 1)
      if (writeIngressPendingCount.value === 0) writeIngressStatus.value = ''
    }
  }

  async function droppedUploadItems(dataTransfer) {
    if (!dataTransfer) {
      return []
    }
    const transferItems = Array.from(dataTransfer.items || [])
    const entriesFromItems = transferItems
      .map((item) => (typeof item.webkitGetAsEntry === 'function' ? item.webkitGetAsEntry() : null))
      .filter(Boolean)

    if (entriesFromItems.length > 0) {
      const uploadItems = []
      for (const entry of entriesFromItems) {
        await collectDroppedEntry(entry, '', uploadItems)
      }
      return uploadItems
    }

    return Array.from(dataTransfer.files || []).map((file) => ({
      file,
      path: uploadPathForFile(file)
    }))
  }

  async function collectDroppedEntry(entry, basePath, uploadItems) {
    const entryPath = joinMaltPath(basePath, entry.name || '')
    if (entry.isFile) {
      const file = await readDroppedFile(entry)
      uploadItems.push({
        file,
        path: entryPath || uploadPathForFile(file)
      })
      return
    }

    if (!entry.isDirectory) {
      return
    }

    const reader = entry.createReader()
    const children = await readDroppedDirectoryEntries(reader)
    for (const child of children) {
      await collectDroppedEntry(child, entryPath, uploadItems)
    }
  }

  function readDroppedFile(entry) {
    return new Promise((resolve, reject) => {
      entry.file(resolve, reject)
    })
  }

  async function readDroppedDirectoryEntries(reader) {
    const entries = []
    for (;;) {
      const batch = await new Promise((resolve, reject) => {
        reader.readEntries(resolve, reject)
      })
      if (batch.length === 0) {
        return entries
      }
      entries.push(...batch)
    }
  }

  function targetUploadPath(rawPath, basePath = currentPath.value) {
    const rel = normalizeUploadPath(rawPath)
    return joinMaltPath(basePath, rel)
  }

  function captureUploadContext() {
    const materializationRoot = root.value.trim()
    const materializationPath = currentPath.value
    const scope = actions.currentBucketScope()
    assertBucketScope({ scope: bucketHeadScope.value }, scope)
    const observed = localHead.value
    if (!observed || observed.bucket_id !== scope.bucketID) {
      throw new Error('refresh the selected Bucket head before writing')
    }
    if (String(observed.root || '').trim() !== materializationRoot) {
      throw new Error('selected root is not the observed Bucket head; refresh before writing')
    }
    return Object.freeze({
      root: String(observed.root || '').trim(),
      path: materializationPath,
      scope,
      access: Object.freeze({
        baseURL: scope.baseURL,
        bucketID: scope.bucketID,
        apiKey: apiKey.value,
        layout: selectedBucket.value?.layout
      }),
      base: Object.freeze({
        commit_id: String(observed.commit_id || ''),
        root: String(observed.root || ''),
        revision: Number(observed.revision || 0),
        scope
      })
    })
  }

  function unixFSWriteOptions(access, writeBaseRoot) {
    return {
      ...access,
      root: writeBaseRoot,
      inlineRaw: canInlineRaw(selectedBucket.value, access.bucketID),
      contentCache: verifiedContentCache,
      verifyExistingContent: (existingPath, payload, signal) =>
        verifiedContentCache.verify(
          { root: writeBaseRoot, path: existingPath, layout: access.layout, payload },
          (candidate, local) =>
            actions.withLocalVerifier(signal, (provider) =>
              verifyAuthenticatedContent({
                payload: candidate,
                local,
                expectedRoot: writeBaseRoot,
                expectedPath: existingPath,
                layout: access.layout,
                provider,
                signal
              })
            )
        ),
      verifyExistingResolve: (existingPath, stat, signal) =>
        verifyStatResolve(stat, writeBaseRoot, signal, existingPath, access.layout)
    }
  }

  async function verifyStatResolve(stat, expectedRoot, signal, expectedPath = '', layout = unixFSLayoutFlatV1) {
    return actions.withLocalVerifier(signal, (provider) =>
      verifyAuthenticatedStat({ stat, expectedRoot, expectedPath, layout, provider, signal })
    )
  }

  async function publishUnixFSWrites({
    committed,
    mergePolicy,
    takeSigningInfo,
    uploadContext,
    currentRoot,
    writes,
    writerBinding,
    successMessage,
    conflictMessage,
    localMessage
  }) {
    const { root: materializationRoot, scope: materializationScope, base: bucketBase } = uploadContext
    uploadResult.value = {
      baseRoot: materializationRoot,
      candidateRoot: currentRoot,
      newRoot: currentRoot,
      mainRoot: '',
      selected: false,
      files: writes
    }
    const finalWrite = writes.findLast((write) => writerTransactionID(write))
    const finalTransactionID = writerTransactionID(finalWrite)
    if (!finalTransactionID) {
      if (String(currentRoot || '').trim() !== String(materializationRoot || '').trim()) {
        throw new Error('browser writer changed the root without returning a transaction ID')
      }
      uploadResult.value = {
        ...uploadResult.value,
        mainRoot: currentRoot,
        selected: true
      }
      uploadStatus.value = 'No changes detected. The current Bucket root is unchanged.'
      actions.persistProfile()
      actions.confirmBrowserWriterSession(writerBinding)
      return { status: 'unchanged', observedHead: bucketHead.value }
    }
    let publication = null
    if (bucketConfigured.value) {
      assertBucketScope({ scope: materializationScope }, actions.currentBucketScope())
      const pushed = committed ?? await actions.pushUploadedCandidate(
        currentRoot,
        bucketBase,
        finalTransactionID,
        finalWrite,
        writes,
        mergePolicy,
        takeSigningInfo
      )
      publication = pushed
      uploadResult.value = {
        ...uploadResult.value,
        mainRoot: pushed.observedHead.root,
        gatewayPush: pushed
      }
      if (pushed.status === 'branched') {
        actions.invalidateBrowserWriterSession(writerBinding)
        uploadStatus.value = conflictMessage(pushed)
      } else {
        actions.acceptBrowserWriterSessionHead(writerBinding, uploadContext, pushed)
        uploadResult.value = { ...uploadResult.value, selected: true }
        const completedMessage =
          pushed.status === 'merged' ? 'Gateway merged your changes into main.' : successMessage
        uploadStatus.value = 'Refreshing and verifying the uploaded directory…'
        await actions.selectPublishedHead(pushed, currentRoot)
        actions.confirmBrowserWriterSession(writerBinding)
        showTransientUploadSuccess(completedMessage)
      }
    } else {
      actions.invalidateBrowserWriterSession(writerBinding)
      uploadStatus.value = localMessage
    }
    actions.persistProfile()
    return publication
  }

  async function uploadDropped(uploadItems, uploadContext) {
    error.value = ''
    uploadResult.value = null
    proofView.value = null
    actions.clearPreview()
    openMenuPath.value = ''
    uploadStatus.value = 'Preparing upload…'
    if (uploadItems.length === 0) {
      uploadStatus.value = ''
      error.value = 'drop files or folders first'
      return
    }
    if (!canWriteBucket.value) {
      uploadStatus.value = ''
      error.value = 'this Bucket is read-only for the current account'
      return
    }
    try {
      const { path: materializationPath, scope: materializationScope } = uploadContext
      await actions.requireSession('write', materializationScope)
      const transactionFiles = uploadItems.map((item) => {
        assertBucketScope({ scope: materializationScope }, actions.currentBucketScope())
        return {
          path: targetUploadPath(item.path, materializationPath),
          file: item.file
        }
      })
      await uploadWriteIntents(uploadContext, transactionFiles)
    } catch (err) {
      error.value = err instanceof Error ? err.message : String(err)
      uploadStatus.value = ''
    }
  }

  async function uploadWriteIntents(context, files, deletions = []) {
    const transaction = files.length
      ? await actions.withDaemonTimeout(
          `upload ${files.length} item${files.length === 1 ? '' : 's'}`,
          (signal) =>
            uploadUnixFSPayloads({
              inline: Boolean(context.atomic && selectedBucket.value?.atomic_transactions),
              ...context.access,
              inlineRaw: canInlineRaw(selectedBucket.value, context.access.bucketID),
              contentCache: verifiedContentCache,
              files,
              signal,
              onPhase: (phase) => updateUploadPhaseStatus(phase, writeIngressStatus)
            }),
          uploadRequestTimeoutMs
        )
      : []
    const puts = transaction.map((item) => ({ kind: 'put-file', ...item }))
    if (puts.length || deletions.length) await actions.enqueueBucketWriteIntents(context, [...puts, ...deletions])
  }

  function updateUploadPhaseStatus(status = {}, target = uploadStatus) {
    const { phase, kind, index, total, path, backend, count } = status
    actions.reportWriterTransactionTiming(status)
    const position = Number.isSafeInteger(index) && Number.isSafeInteger(total) ? `${index + 1}/${total}` : ''
    switch (phase) {
      case 'preparing':
        target.value = 'Preparing upload…'
        break
      case 'reading-file':
        target.value = { key: 'Reading {position}: {path}', values: { position, path } }
        break
      case 'uploading-cas':
        if (kind === 'file') {
          target.value = { key: 'Uploading CAS {position}: {path}', values: { position, path } }
        } else if (kind === 'file-batch') {
          const first = Number.isSafeInteger(index) ? index + 1 : 1
          const last = Number.isSafeInteger(count) ? first + count - 1 : first
          target.value = { key: 'Uploading CAS {position}…', values: { position: `${first}–${last}/${total}` } }
        } else {
          target.value = 'Uploading directory metadata to CAS…'
        }
        break
      case 'loading-existing-tree':
        target.value = 'Loading and verifying the current directory…'
        break
      case 'loading-write-paths':
        target.value = 'Loading the affected directory paths…'
        break
      case 'write-paths-ready':
        target.value = 'Affected directory paths verified locally.'
        break
      case 'loading-root-state':
      case 'restoring-root-state':
      case 'fetching-root-state':
      case 'decoding-root-state':
      case 'verifying-root-state':
      case 'root-state-ready':
        // Update-view warmup stays in the path bar and diagnostic log. Keep the
        // file-list overlay focused on payload ingress and root transaction work.
        break
      case 'bootstrapping-root-state':
        target.value = 'Creating the initial local root state…'
        break
      case 'planning-root':
        target.value = 'Preparing one transaction for the queued changes…'
        break
      case 'root-plan-ready':
        target.value = { key: 'Prepared the queued transaction for {backend} computation.', values: { backend: String(backend || '').toUpperCase() } }
        break
      case 'computing-root':
        target.value = { key: 'Computing the new {backend} root commitment…', values: { backend: String(backend || '').toUpperCase() } }
        break
      case 'root-computed':
        target.value = { key: 'Computed the new {backend} root commitment.', values: { backend: String(backend || '').toUpperCase() } }
        break
      case 'submitting-root':
        target.value = 'Submitting the new root materialization…'
        break
      case 'validating-root':
        target.value = 'Validating the new root receipt…'
        break
    }
  }
  return {
    clearUploadSuccessToastTimer,
    dismissUploadSuccessToast,
    showTransientUploadSuccess,
    beginPageDrag,
    handlePageDragOver,
    handlePageDragLeave,
    handlePageDrop,
    cancelPageDrag,
    beginFolderCreate,
    closeFolderCreate,
    cancelFolderCreate,
    closeEntryDelete,
    cancelEntryDelete,
    beginEntryDelete,
    submitEntryDelete,
    submitFolderCreate,
    showFileChooser,
    chooseFiles,
    fileType,
    captureUploadContext,
    unixFSWriteOptions,
    verifyStatResolve,
    publishUnixFSWrites,
    uploadWriteIntents,
    updateUploadPhaseStatus
  }
}
