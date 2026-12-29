import {
  assertBucketScope,
  fetchBucketRefs,
  publicationBucketRefs,
  fetchBranchCommit,
  pathBasename,
  pathParent,
  readContentBlob,
  mergeObservedBucketHead,
  preloadUnixFSWriterSession,
  writerBackendForRoot
} from '../lib/malt-client.mjs'

// A live cursor can include unrelated branch changes or a later publication
// on replay. Patch only a single step from the exact signed main base.
function transactionRefs(previous, publication) {
  if (!previous || publication?.status !== 'fast_forward' ||
      publication.refs_revision !== previous.revision + 1) return
  const { candidate, head } = publication
  const [main, ...others] = previous.branches
  if (main?.kind !== 'main' || main.bucket_id !== head.bucket_id ||
      main.revision !== candidate.base_revision || main.revision + 1 !== head.revision ||
      (main.commit_id || '') !== (candidate.parents?.[0] || '') ||
      (main.root || '') !== (candidate.base_root || '')) return
  return { ...previous, revision: publication.refs_revision, branches: [{ ...main, ...head }, ...others] }
}

export function createHeads(state, actions, lifetime, effects) {
  const {
    apiKey,
    bucketHead,
    bucketRefs,
    branchSyncError,
    localHead,
    headSyncError,
    bucketHeadScope,
    bucketStatus,
    root,
    currentPath,
    entries,
    busy,
    error,
    uploadResult,
    preview,
    previewView,
    proofView,
    verifiedPaths,
    writerSessionReadyState,
    uploadRequestTimeoutMs,
    interactionBusy,
    bucketConfigured,
    hasLocalChanges,
    mayFollowHead,
    displayPath
  } = state

  // Fetch does not install a working tree. The existing verified selection
  // path decides whether this tab can follow main or must keep its local base.
  async function syncBucketRefs(scope, signal, publication) {
    const epoch = lifetime.workspaceEpoch
    const generation = lifetime.publicationGeneration
    const token = apiKey.value
    const current = () =>
      epoch === lifetime.workspaceEpoch &&
      token === apiKey.value &&
      !signal?.aborted &&
      actions.bucketScopeIsCurrent(scope)
    if (!current()) throw actions.writerSessionAbortError()
    // A push, another poll or a manual refresh can finish during this read.
    // Only advance the cursor after verifying the snapshot's main commit.
    function checkCoverage(snapshot) {
      if (generation === lifetime.publicationGeneration && lifetime.unobservedPublication) {
        publicationBucketRefs({ ...lifetime.unobservedPublication, bucket_head: snapshot }, scope.bucketID)
      }
    }
    async function observe(next, verified) {
      if (!current()) throw actions.writerSessionAbortError()
      if (next.unchanged || next.revision <= (bucketRefs.value?.revision ?? 0)) return
      checkCoverage(next)
      const main = next.branches.find((branch) => branch.name === next.default_branch)
      await verifyAndObserveHead(main, scope, signal, verified)
      if (!current()) throw actions.writerSessionAbortError()
      if (next.revision <= (bucketRefs.value?.revision ?? 0)) return
      if (main.revision < bucketHead.value.revision) throw new Error('Stale Bucket snapshot')
      bucketRefs.value = next
    }
    let covered = false
    const snapshot = publication?.bucket_head ?? transactionRefs(bucketRefs.value, publication)
    if (snapshot) {
      try {
        const next = publicationBucketRefs({ ...publication, bucket_head: snapshot }, scope.bucketID)
        await observe(next)
        // A racing notification can have installed a newer snapshot.
        if (bucketRefs.value !== next) checkCoverage(bucketRefs.value)
        covered = true
      } catch {
        // A malformed or unverifiable observation never invalidates a receipt.
        if (!current()) throw actions.writerSessionAbortError()
      }
    }
    if (!covered) {
      const since = bucketRefs.value?.revision
      const opening = !publication && !since && !token && state.selectedBucket.value?.open_snapshot &&
        !state.showFiles.value && state.canWriteBucket.value
      const { refs, main } = await actions.withDaemonTimeout(
        'fetch Bucket branches',
        async (timeout) => {
          const request = { ...scope, apiKey: token, since,
            signal: signal ? AbortSignal.any([signal, timeout]) : timeout }
          if (opening) {
            try {
              return await actions.fetchAppOpening(request)
            } catch (error) {
              if (!current() || request.signal.aborted ||
                  (error?.code !== 'snapshot_transport' && ![404, 413].includes(error?.status))) throw error
            }
          }
          return { refs: await fetchBucketRefs(request) }
        },
        30_000
      )
      await observe(refs, main)
    }
    if (!current()) throw actions.writerSessionAbortError()
    // A read started before the latest publication cannot acknowledge it.
    if (generation === lifetime.publicationGeneration) {
      // An unchanged response still has to cover the published ref.
      checkCoverage(bucketRefs.value)
      lifetime.unobservedPublication = null
      lifetime.refreshedGeneration = generation
      branchSyncError.value = ''
    }
    return bucketRefs.value.branches
  }

  function loadBranches(signal) {
    return syncBucketRefs(actions.currentBucketScope(), signal)
  }

  async function observeBucketHead(scope = actions.currentBucketScope()) {
    if (!bucketConfigured.value) throw new Error('Bucket ID and authenticated account are required')
    const selected = assertBucketScope({ scope }, actions.currentBucketScope())
    await actions.requireSession('read', selected)
    await syncBucketRefs(selected)
    const merged = bucketHead.value
    bucketStatus.value = merged.commit_id
      ? `Observed main revision ${merged.revision}. This root is not locally trusted yet.`
      : 'Observed an empty Bucket main branch.'
    actions.persistProfile()
    return merged
  }

  function recordObservedBucketHead(observed, scope) {
    return storeObservedBucketHead(calculateObservedBucketHead(observed, scope), scope)
  }

  function calculateObservedBucketHead(observed, scope) {
    return mergeObservedBucketHead(bucketHead.value, bucketHeadScope.value, observed, scope)
  }

  function storeObservedBucketHead(observed, scope) {
    bucketHead.value = observed
    bucketHeadScope.value = scope
    return bucketHead.value
  }

  // Reuse a verified commit only within the same authenticated session.
  // The live refs request still checks access and discovers newer revisions.
  let verifiedMain
  effects.observe([state.signedIn, state.activeProfile, apiKey], () => { verifiedMain = undefined })

  async function verifyAndObserveHead(head, scope, signal, verified) {
    const merged = calculateObservedBucketHead(head, scope)
    if (bucketHead.value && merged.revision <= bucketHead.value.revision) return bucketHead.value
    const epoch = lifetime.workspaceEpoch
    const key = state.selectedBucket.value?.graph_snapshot && !apiKey.value && head.commit_id
      ? JSON.stringify([scope.profile, scope.baseURL, scope.bucketID, head.commit_id, head.root, head.revision])
      : null
    if (head.commit_id && head !== verified && (!key || key !== verifiedMain)) {
      await actions.withDaemonTimeout('verify Bucket commit', (timeout) =>
        fetchBranchCommit(
          {
            baseURL: scope.baseURL,
            bucketID: scope.bucketID,
            apiKey: apiKey.value,
            signal: signal ? AbortSignal.any([signal, timeout]) : timeout
          },
          head
        )
      )
    }
    if (epoch !== lifetime.workspaceEpoch || signal?.aborted || !actions.bucketScopeIsCurrent(scope))
      throw actions.writerSessionAbortError()
    verifiedMain = key
    return recordObservedBucketHead(head, scope)
  }

  async function refreshBucketHead() {
    if (hasLocalChanges.value || interactionBusy.value) return
    const epoch = lifetime.workspaceEpoch
    const preservedPath = displayPath.value
    error.value = ''
    busy.value = true
    try {
      const head = await observeBucketHead()
      if (epoch !== lifetime.workspaceEpoch || hasLocalChanges.value) return
      if (head.root && head.root !== root.value) {
        await switchVerifiedHead(head, true)
      } else if (localHead.value && localHead.value.revision !== head.revision) {
        // A new revision can reuse the exact same immutable data.
        selectLocalHead(head)
      } else {
        await useObservedBucketHead(preservedPath)
      }
    } catch (err) {
      if (epoch === lifetime.workspaceEpoch) error.value = err instanceof Error ? err.message : String(err)
    } finally {
      if (epoch === lifetime.workspaceEpoch) busy.value = false
    }
  }

  function selectLocalHead(head) {
    localHead.value = head
    root.value = head.root || ''
    headSyncError.value = ''
    const binding = lifetime.writerSessionBinding
    if (binding?.ready && binding.session.root === head.root && !binding.session.busy) {
      const target = actions.browserWriterSessionTarget()
      if (
        target &&
        binding.target.key ===
          actions.freezeBrowserWriterSessionTarget({
            ...target,
            root: binding.target.root,
            headRoot: binding.target.headRoot,
            headRevision: binding.target.headRevision,
            headCommitID: binding.target.headCommitID
          }).key
      ) {
        binding.target = target
        writerSessionReadyState.value = { ...writerSessionReadyState.value, root: target.root }
        void actions.persistBrowserWriterSnapshot(binding)
      }
    }
    actions.persistProfile()
  }

  // Verify into a detached view. Until every check passes the existing directory,
  // proof panel, path and writer base remain usable.
  async function switchVerifiedHead(head, explicit = false, signal) {
    const before = actions.captureWorkspaceSnapshot(currentPath.value)
    const previewPath = previewView.value ? preview.value?.path : ''
    const current = () =>
      !signal?.aborted &&
      actions.workspaceSnapshotMatches(before) &&
      bucketHead.value === head &&
      !hasLocalChanges.value &&
      (explicit || mayFollowHead.value)
    if (!current()) return
    if (head.root === before.root) {
      selectLocalHead(head)
      return
    }
    await actions.requireSession('read', before.scope)
    if (!current()) return
    const next = { ...before, root: head.root }
    const { manifest, loadedEntries } = await actions.loadDirectoryEntries(next.path, { snapshot: next })
    if (!current()) return
    if (!manifest.authentication) throw new Error('Directory is missing authentication evidence')
    const verification = await actions.verifyContentAndMark(next.path, manifest, next)
    if (!current()) return
    // Refresh into the verified directory if the file was deleted or
    // replaced. A directory manifest must never become a file preview.
    const file =
      previewPath &&
      pathParent(previewPath) === next.path &&
      manifest.entries.some((entry) => entry.name === pathBasename(previewPath) && entry.type === 'file')
        ? previewPath
        : ''
    let content, fileVerification
    if (file) {
      content = await actions.withDaemonTimeout('read updated file', (signal) =>
        readContentBlob({ baseURL: next.baseURL, ...actions.gatewayAccess(), root: next.root, path: file, signal })
      )
      if (!current()) return
      fileVerification = await actions.verifyContentAndMark(file, content, next)
      if (!current()) return
    }
    const binding = lifetime.writerSessionBinding
    if (
      binding?.ready &&
      !binding.session.busy &&
      binding.session.root === before.root &&
      binding.target.key === actions.browserWriterSessionTarget()?.key &&
      binding.backend === writerBackendForRoot(head.root)
    ) {
      // Queue the transition on the same Worker so retirement and new edits
      // wait for its handles. Do not let a late result replace a pinned base.
      const update = actions.withDaemonTimeout(
        'update Writer state',
        (timeout) =>
          preloadUnixFSWriterSession({
            baseURL: next.baseURL,
            bucketID: next.bucketID,
            layout: next.layout,
            apiKey: next.apiKey,
            root: head.root,
            writer: binding.runtime,
            writerSession: binding.session,
            lazy: true,
            signal: AbortSignal.any([timeout, binding.controller.signal, ...(signal ? [signal] : [])])
          }),
        uploadRequestTimeoutMs
      )
      binding.updating = true
      // Only this follow operation consumes its failure. A waiting edit
      // needs the completion signal, even when verification is cancelled.
      binding.promise = update.catch(() => {})
      try {
        await update
      } finally {
        binding.updating = false
        if (!current() && actions.writerSessionStillCurrent(binding) && binding.session.root !== before.root) {
          actions.invalidateBrowserWriterSession(binding)
        }
      }
      if (!current() || !actions.writerSessionStillCurrent(binding)) return
    }
    actions.resetTreeState()
    actions.clearPreview()
    selectLocalHead(head)
    verifiedPaths.value = {}
    actions.markVerification(next.path, true, head.root)
    entries.value = loadedEntries
    actions.cacheDirectoryEntries(next.path, loadedEntries)
    actions.expandTreeAncestors(next.path)
    proofView.value = { path: next.path, kind: 'dir', authentication: manifest.authentication, verification }
    bucketStatus.value = 'Using main revision ' + head.revision + '.'
    actions.syncBrowserLocation('replace', file || next.path)
    void actions.hydrateExplorerRoute(next.path, actions.captureWorkspaceSnapshot(next.path))
    if (file) {
      actions.markVerification(file, true, head.root)
      await actions.previewFile(
        { path: file, name: pathBasename(file), kind: 'file' },
        { syncURL: false, content, verification: fileVerification }
      )
    }
  }

  effects.observe([mayFollowHead, bucketHead, currentPath], async ([follow, head], _old, onCleanup) => {
    if (!follow) return
    const controller = new AbortController()
    onCleanup(() => controller.abort())
    headSyncError.value = ''
    try {
      await switchVerifiedHead(head, false, controller.signal)
    } catch (err) {
      if (!controller.signal.aborted && err?.name !== 'AbortError') {
        headSyncError.value = 'Could not verify the update. Your current version is still open.'
      }
    }
  })

  async function useObservedBucketHead(nextPath = '', options = {}) {
    const observedRoot = String(bucketHead.value?.root || '').trim()
    try {
      assertBucketScope({ scope: bucketHeadScope.value }, actions.currentBucketScope())
    } catch (err) {
      error.value = err instanceof Error ? err.message : String(err)
      return
    }
    localHead.value = bucketHead.value
    headSyncError.value = ''
    root.value = observedRoot
    currentPath.value = ''
    verifiedPaths.value = {}
    entries.value = []
    actions.resetTreeState()
    actions.clearPreview()
    proofView.value = null
    uploadResult.value = null
    bucketStatus.value = observedRoot
      ? `Using main revision ${bucketHead.value.revision}. Reads are verified locally against this root.`
      : 'This Bucket is empty. Drop files to create its first root.'
    actions.persistProfile()
    if (observedRoot) {
      await actions.openWorkspacePath(nextPath, {
        history: options.history || 'replace',
        syncURL: options.syncURL
      })
    } else if (options.syncURL !== false) {
      actions.syncBrowserLocation(options.history || 'replace')
    }
    if (!observedRoot) actions.scheduleSelectedWriterSessionWarmup()
  }
  return {
    syncBucketRefs,
    loadBranches,
    observeBucketHead,
    recordObservedBucketHead,
    verifyAndObserveHead,
    refreshBucketHead,
    useObservedBucketHead
  }
}
