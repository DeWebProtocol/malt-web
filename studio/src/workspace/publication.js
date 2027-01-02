import { providerKey } from '../lib/key-provider.mjs'
import { verifyWriterReceipt, writerBackendForRoot } from '../lib/unixfs-writer.mjs'
import {
  appendBucketWriteIntents,
  assertBucketScope,
  beginBucketWriteIntentBatch,
  cancelFailedBucketWriteIntent,
  completeBucketWriteIntentBatch,
  bucketWriteScopeKey,
  createBucketScope,
  prefetchBucketSigning,
  pushBucketRoot,
  materializeUnixFSWriteIntents,
  readBucketWriteIntentQueue,
  releaseBucketWriteIntentBatch,
  resumeBucketWriteIntents,
  UnixFSWriteConflict
} from '../lib/malt-client.mjs'
import { runInAction } from 'mobx'

export function createPublication(state, actions, lifetime) {
  const {
    apiKey,
    identity,
    bucketHead,
    branchSyncError,
    bucketHeadScope,
    headConnectionStatus,
    writeQueues,
    pendingPushes,
    dismissPushID,
    pendingPush,
    kmsProps,
    providerChoice,
    busy,
    error,
    uploadResult,
    bucketPickerOpen,
    uploadStatus,
    writeTransactionStatus,
    writeOperationPending,
    queuedWriteIntentCount,
    failedWriteIntents,
    uploadRequestTimeoutMs,
    interactionBusy,
    selectedBucket,
    canWriteBucket,
    writeActivityPending
  } = state

  // Keep host policy outside writer inputs and signatures. The queue retains
  // the same immutable base object through a failed batch and manual retry.
  const publicationChecks = new WeakMap()

  function newWriteID() {
    if (typeof globalThis.crypto?.randomUUID === 'function') {
      return globalThis.crypto.randomUUID()
    }
    if (typeof globalThis.crypto?.getRandomValues !== 'function') {
      throw new Error('secure randomness is required to create a Bucket push ID')
    }
    const bytes = globalThis.crypto.getRandomValues(new Uint8Array(16))
    return Array.from(bytes, (value) => value.toString(16).padStart(2, '0')).join('')
  }

  function queuedIntentBase(uploadContext) {
    return Object.freeze({
      commitID: String(uploadContext?.base?.commit_id || ''),
      root: String(uploadContext?.base?.root || ''),
      revision: Number(uploadContext?.base?.revision || 0)
    })
  }

  function updateQueuedWriteIntentCount(queue) {
    failedWriteIntents.value = queue.intents.filter(
      (intent) => intent.failure && (!intent.atomicGroup || intent.id === intent.atomicGroup)
    )
    queuedWriteIntentCount.value = queue.intents.filter((intent) => !intent.failure || intent.retryable).length
    return queue
  }

  function retryChanges() {
    if (writeActivityPending.value || interactionBusy.value || pendingPush.value || !canWriteBucket.value) return
    error.value = ''
    const scope = actions.currentBucketScope()
    updateQueuedWriteIntentCount(resumeBucketWriteIntents(writeQueues, scope))
    scheduleBucketWriteIntentDrain(scope)
  }

  function cancelFailedWrite(intentID) {
    updateQueuedWriteIntentCount(
      cancelFailedBucketWriteIntent(writeQueues, actions.currentBucketScope(), intentID)
    )
  }

  function loadBucketWriteIntents(scope) {
    return updateQueuedWriteIntentCount(readBucketWriteIntentQueue(writeQueues, scope))
  }

  async function enqueueBucketWriteIntents(uploadContext, intents) {
    actions.dismissUploadSuccessToast()
    const scope = createBucketScope(uploadContext?.scope || {})
    await actions.requireSession('write', scope)
    assertBucketScope({ scope }, actions.currentBucketScope())
    uploadContext.guard?.()
    const base = queuedIntentBase(uploadContext)
    const queued = Array.from(intents || [], (intent) => ({
      ...intent,
      id: String(intent?.id || newWriteID()),
      base
    }))
    const queue = updateQueuedWriteIntentCount(
      appendBucketWriteIntents(writeQueues, scope, queued, { atomic: uploadContext.atomic })
    )
    if (uploadContext.atomic && uploadContext.publicationCheck) {
      publicationChecks.set(queue.intents.at(-queued.length).base, uploadContext.publicationCheck)
    }
    uploadStatus.value = {
      key: queued.length === 1 ? 'Queued {count} change for the next root transaction.' : 'Queued {count} changes for the next root transaction.',
      values: { count: queued.length }
    }
    scheduleBucketWriteIntentDrain(scope)
    return queued
  }

  function writeUploadContextForHead(scope, observed, publicationCheck) {
    assertBucketScope({ scope }, actions.currentBucketScope())
    assertBucketScope({ scope: bucketHeadScope.value }, scope)
    if (!observed || observed.bucket_id !== scope.bucketID) {
      throw new Error('Gateway did not return the selected Bucket head')
    }
    return Object.freeze({
      root: String(observed.root || ''),
      path: '',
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
        publicationCheck,
        scope
      })
    })
  }

  function scheduleBucketWriteIntentDrain(scope = null) {
    if (lifetime.writeIntentDrainPromise || !lifetime.componentActive) return lifetime.writeIntentDrainPromise
    let selected
    try {
      selected = createBucketScope(scope || actions.currentBucketScope())
      assertBucketScope({ scope: selected }, actions.currentBucketScope())
    } catch {
      return null
    }
    const draining = Promise.resolve().then(() => drainBucketWriteIntentQueue(selected))
    lifetime.writeIntentDrainPromise = draining
    void draining
      .catch((err) => {
        if (actions.bucketScopeIsCurrent(selected) && err?.name !== 'AbortError') {
          uploadStatus.value = ''
          error.value = err instanceof Error ? err.message : String(err)
        }
      })
      .finally(() => {
        if (lifetime.writeIntentDrainPromise === draining) lifetime.writeIntentDrainPromise = null
      })
    return draining
  }

  async function drainBucketWriteIntentQueue(scope) {
    while (actions.bucketScopeIsCurrent(scope) && !pendingPushes.has(bucketWriteScopeKey(scope))) {
      const current = loadBucketWriteIntents(scope)
      if (!current.intents.some((intent) => !intent.failure)) return
      const batchID = newWriteID()
      const queue = beginBucketWriteIntentBatch(writeQueues, scope, { id: batchID })
      if (queue.active?.id !== batchID) return
      writeOperationPending.value = true
      actions.cancelSelectedWriterSessionWarmup()
      let operationWriterBinding = null
      let takeSigningInfo
      let combined
      try {
        await actions.requireSession('write', scope)
        if (!actions.bucketScopeIsCurrent(scope)) throw new Error('Bucket changed during the write')
        const { root: baseRoot, commitID, revision } = queue.active.base
        const uploadContext = writeUploadContextForHead(scope, {
          bucket_id: scope.bucketID,
          root: baseRoot,
          commit_id: commitID,
          revision
        }, publicationChecks.get(queue.active.base))
        const selectedIDs = new Set(queue.active.intentIDs)
        const intents = queue.intents.filter((intent) => selectedIDs.has(intent.id))
        if (intents.length !== selectedIDs.size) {
          throw new Error('queued browser write transaction lost one or more intents')
        }

        writeTransactionStatus.value = {
          key: intents.length === 1 ? 'Preparing {count} queued change…' : 'Preparing {count} queued changes…',
          values: { count: intents.length }
        }
        const transaction = await actions.withDaemonTimeout(
          `materialize ${intents.length} queued change${intents.length === 1 ? '' : 's'}`,
          async (signal) => {
            const preparedWriter = await actions.ensureBrowserWriterSession(uploadContext, {
              signal,
              onPhase: (phase) => actions.updateUploadPhaseStatus(phase, writeTransactionStatus)
            })
            operationWriterBinding = preparedWriter.binding
            const atomic = intents[0].atomicGroup && selectedBucket.value?.atomic_transactions &&
              intents.every(item => item.kind !== 'put-file' || item.inlineBytes)
            if (!atomic) takeSigningInfo = prefetchBucketSigning(
              uploadContext.access, AbortSignal.any([signal, AbortSignal.timeout(3000)])
            )
            const result = await materializeUnixFSWriteIntents({
              ...actions.unixFSWriteOptions(uploadContext.access, uploadContext.root),
              writer: preparedWriter.writer,
              writerSession: preparedWriter.writerSession,
              commitTransaction: atomic ? async (tx) => {
                signal.throwIfAborted()
                const pending = stagePush(tx.batch.root, uploadContext.base, tx.batch.transaction_id, intents, 'preserve', tx)
                // From here on, even a lost reply must retry this same signed version.
                updateQueuedWriteIntentCount(completeBucketWriteIntentBatch(writeQueues, scope, batchID))
                const result = await requestPendingPush(pending, undefined, signal)
                combined = { pending, result }
                return result
              } : undefined,
              intents,
              signal,
              onPhase: (phase) => actions.updateUploadPhaseStatus(phase, writeTransactionStatus)
            })
            actions.advanceBrowserWriterSession(operationWriterBinding, uploadContext, result.newRoot)
            return result
          },
          uploadRequestTimeoutMs
        )
        if (!transaction.newRoot) throw new Error('queued write transaction did not include a new root')
        if (!actions.bucketScopeIsCurrent(scope)) throw new Error('Bucket changed during the write')
        // Once the receipt is verified, only the Push may be retried. Never
        // materialize these changes again if publication or refreshing fails.
        if (!combined) updateQueuedWriteIntentCount(completeBucketWriteIntentBatch(writeQueues, scope, batchID))
        writeTransactionStatus.value = ''
        await actions.publishUnixFSWrites({
          committed: combined ? await sendPendingPush(combined.pending, undefined, combined.result) : undefined,
          takeSigningInfo,
          mergePolicy: intents[0].atomicGroup ? 'preserve' : undefined,
          uploadContext,
          currentRoot: transaction.newRoot,
          writes: transaction.writes,
          writerBinding: operationWriterBinding,
          successMessage: intents[0].atomicGroup ? '' : {
            key: intents.length === 1 ? 'Saved {count} change.' : 'Saved {count} changes.',
            values: { count: intents.length }
          },
          conflictMessage: conflictNotice,
          localMessage: 'Computed a local queued candidate root.'
        })
      } catch (err) {
        if (operationWriterBinding) actions.invalidateBrowserWriterSession(operationWriterBinding)
        if (readBucketWriteIntentQueue(writeQueues, scope).active?.id === batchID) {
          const released = releaseBucketWriteIntentBatch(writeQueues, scope, batchID, err)
          if (actions.bucketScopeIsCurrent(scope)) updateQueuedWriteIntentCount(released)
          if (err instanceof UnixFSWriteConflict) {
            uploadStatus.value = ''
            continue
          }
        }
        throw err
      } finally {
        writeOperationPending.value = false
        writeTransactionStatus.value = ''
        actions.reconcileBrowserWriterSession()
      }
    }
  }

  function handleBucketStorageChange(event) {
    if (
      identity.value &&
      !kmsProps.kmsProvider &&
      (event.key == null || event.key === providerKey(actions.kmsAccount()))
    ) {
      actions.resetBucketWorkspace()
      providerChoice.value = actions.storedChoice()
      bucketPickerOpen.value = true
      actions.syncBrowserLocation('replace')
    }
  }

  function dismissPendingPush() {
    const pending = pendingPush.value
    if (!pending || writeActivityPending.value || interactionBusy.value) return
    if (pending.pushID !== dismissPushID.value) return
    dismissPushID.value = ''
    runInAction(() => pendingPushes.delete(bucketWriteScopeKey(pending.scope)))
    uploadResult.value = null
    error.value = ''
    uploadStatus.value = 'Retry dismissed. Any changes already published to the Gateway are unchanged.'
  }

  function conflictNotice(result) {
    return {
      key: 'Gateway preserved the queued transaction on {branch}. main was not overwritten.',
      values: { branch: result.branch.name }
    }
  }

  async function retryPendingPush() {
    const pending = pendingPush.value
    if (!pending || !canWriteBucket.value || writeActivityPending.value || interactionBusy.value) return
    error.value = ''
    busy.value = true
    try {
      const result = await sendPendingPush(pending)
      uploadResult.value = {
        baseRoot: pending.baseRoot,
        candidateRoot: pending.candidateRoot,
        newRoot: pending.candidateRoot,
        files: pending.paths.map((path) => ({ path, newRoot: pending.candidateRoot })),
        mainRoot: result.observedHead.root,
        gatewayPush: result,
        selected: result.status !== 'branched'
      }
      if (result.status === 'branched') {
        uploadStatus.value = conflictNotice(result)
      } else {
        await actions.selectPublishedHead(result, pending.candidateRoot)
        actions.showTransientUploadSuccess('Changes saved.')
      }
      scheduleBucketWriteIntentDrain(pending.scope)
    } catch (err) {
      uploadStatus.value = ''
      error.value = err instanceof Error ? err.message : String(err)
    } finally {
      busy.value = false
    }
  }

  function sendPendingPush(pending, takeSigningInfo, verifiedResult) {
    const epoch = lifetime.workspaceEpoch
    const result = publishPendingPush(pending, takeSigningInfo, verifiedResult)
    const refresh = result.then(
      async (publication) => {
        const { scope } = pending
        if (epoch !== lifetime.workspaceEpoch || !actions.bucketScopeIsCurrent(scope)) return
        const generation = ++lifetime.publicationGeneration
        const { status, head, branch } = publication
        lifetime.unobservedPublication = { status, head, branch }
        try {
          await actions.syncBucketRefs(scope, undefined, publication)
        } catch {
          if (
            epoch === lifetime.workspaceEpoch &&
            generation === lifetime.publicationGeneration &&
            lifetime.refreshedGeneration < generation &&
            actions.bucketScopeIsCurrent(scope)
          ) {
            branchSyncError.value = 'Changes saved. Could not refresh branches. Refresh files to check again.'
          }
        }
      },
      () => {}
    )
    lifetime.publicationRefresh = refresh
    void refresh.finally(() => {
      if (lifetime.publicationRefresh === refresh) lifetime.publicationRefresh = null
    })
    return result
  }

  async function requestPendingPush(pending, takeSigningInfo, parentSignal) {
    const { scope, paths, provider, ...request } = pending
    const key = bucketWriteScopeKey(scope)
    await actions.requireSession('write', scope)
    assertBucketScope(pending, actions.currentBucketScope())
    if (pendingPushes.get(key) !== pending) throw new Error('Pending Bucket push changed')
    if (!pending.retryState.signed && provider !== providerChoice.value) {
      throw new Error(
        'Signing provider changed before this push was signed. Dismiss the retry or use the original provider.'
      )
    }
    uploadStatus.value = 'Publishing the new root to the Bucket…'
    return actions.withDaemonTimeout(
      'push Bucket root',
      (signal) =>
        pushBucketRoot({
          ...request,
          takeSigningInfo,
          kms: actions.signingClient(),
          baseURL: scope.baseURL,
          bucketID: scope.bucketID,
          apiKey: apiKey.value,
          transactionAuthor: selectedBucket.value?.principal_id ?? identity.value?.principal_id,
          signal: parentSignal ? AbortSignal.any([parentSignal, signal]) : signal
        }),
      uploadRequestTimeoutMs
    )
  }

  async function publishPendingPush(pending, takeSigningInfo, verifiedResult) {
    const { scope, transaction } = pending
    const key = bucketWriteScopeKey(scope)
    const result = verifiedResult ?? await requestPendingPush(pending, takeSigningInfo)
    if (transaction && !verifiedResult) {
      // On manual retry the original writer session has been invalidated.
      const backend = writerBackendForRoot(transaction.batch.root)
      const writer = await actions.ensureBrowserWriterBackend(backend)
      await verifyWriterReceipt(writer, backend, transaction.batch, result.receipt)
    }
    // A verified conflict branch also completes publication. A later UI or
    // head refresh error must not resurrect an already accepted Push.
    if (pendingPushes.get(key) === pending) runInAction(() => pendingPushes.delete(key))
    assertBucketScope(pending, actions.currentBucketScope())
    let observedHead = result.head
    if (result.status === 'branched') {
      // The receipt authenticated our branch, not the competing main commit.
      try {
        observedHead = await actions.verifyAndObserveHead(result.head, scope)
      } catch {
        assertBucketScope(pending, actions.currentBucketScope())
        headConnectionStatus.value = 'Your branch was saved. Could not verify the latest main version.'
        observedHead = bucketHead.value
      }
    } else {
      // A retry may acknowledge a commit older than the main already observed.
      observedHead = actions.recordObservedBucketHead(result.head, scope)
    }
    actions.persistProfile()
    return { ...result, observedHead }
  }

  function pushUploadedCandidate(candidateRoot, base, transactionID, write, writes, mergePolicy, takeSigningInfo) {
    const receipt = write?.response?.receipt
    if (
      !transactionID ||
      receipt?.transaction_id !== transactionID ||
      receipt.root !== candidateRoot ||
      write.newRoot !== candidateRoot ||
      write.oldRoot !== base.root ||
      (base.root && receipt.base !== base.root)
    ) {
      throw new Error('Writer receipt does not match the Bucket transaction')
    }
    const pending = stagePush(candidateRoot, base, transactionID, writes, mergePolicy)
    return sendPendingPush(pending, takeSigningInfo)
  }

  function stagePush(candidateRoot, base, transactionID, writes, mergePolicy, transaction) {
    const scope = assertBucketScope(base, actions.currentBucketScope())
    const key = bucketWriteScopeKey(scope)
    if (pendingPushes.has(key)) throw new Error('Retry the pending Bucket push first')
    const pending = Object.freeze({
      scope,
      provider: providerChoice.value,
      ...(base.publicationCheck ? {
        expectedAccount: base.publicationCheck.expectedAccount,
        beforeDelivery: base.publicationCheck.beforeDelivery
      } : {}),
      ...(mergePolicy ? { mergePolicy } : {}),
      retryState: {},
      paths: writes.map((item) => item.path),
      ...(transaction ? { transaction } : {}),
      pushID: transaction ? transactionID : `web_writer_${transactionID}`,
      createdAt: new Date().toISOString(),
      baseCommit: base.commit_id,
      baseRoot: base.root,
      baseRevision: base.revision,
      candidateRoot,
      message: 'web upload'
    })
    runInAction(() => pendingPushes.set(key, pending))
    return pending
  }
  return {
    newWriteID,
    retryChanges,
    cancelFailedWrite,
    loadBucketWriteIntents,
    enqueueBucketWriteIntents,
    writeUploadContextForHead,
    handleBucketStorageChange,
    dismissPendingPush,
    retryPendingPush,
    pushUploadedCandidate
  }
}
