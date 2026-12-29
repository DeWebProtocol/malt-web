import { canDeleteBucket, canManageBucket, formatStorage } from '../lib/bucket-display.mjs'
import {
  bucketCanOpen,
  createBucket,
  deleteBucket,
  fetchAccountProfile,
  fetchBuckets,
  fetchGatewayIdentity,
  updateBucketSettings,
  unixFSLayoutRootedV1
} from '../lib/malt-client.mjs'

export function createBuckets(state, actions, lifetime) {
  const {
    baseURL,
    apiKey,
    account,
    accountMenuOpen,
    accountPanel,
    identity,
    buckets,
    bucketID,
    bucketHead,
    bucketRefs,
    hasLocalChanges,
    bucketStatus,
    activeProfile,
    root,
    currentPath,
    entries,
    busy,
    error,
    uploadResult,
    proofView,
    verifiedPaths,
    bucketPickerOpen,
    bucketCreateOpen,
    bucketTemplate,
    appChoice,
    bucketNameDraft,
    bucketQuotaDraft,
    bucketLayoutDraft,
    bucketSettingsID,
    bucketSettingsQuotaDraft,
    bucketDeleteID,
    bucketDeleteNameDraft,
    signedIn,
    workspaceVerificationActive,
    interactionBusy,
    navigationBusy,
    selectedBucket,
    bucketCapacityOptions,
    SessionIntegrityError
  } = state

  async function refreshBuckets() {
    if (!signedIn.value) return
    error.value = ''
    busy.value = true
    try {
      const [nextIdentity, nextBuckets, nextAccount] = await actions.withDaemonTimeout(
        'refresh Buckets',
        (signal) =>
          Promise.all([
            fetchGatewayIdentity({ baseURL: baseURL.value, apiKey: '', signal }),
            fetchBuckets({ baseURL: baseURL.value, apiKey: apiKey.value, signal }),
            fetchAccountProfile({ baseURL: baseURL.value, signal })
          ])
      )
      actions.assertSessionAccount(nextIdentity, nextAccount, nextBuckets)
      if (
        identity.value &&
        (identity.value.tenant_id !== nextIdentity.tenant_id ||
          identity.value.principal_id !== nextIdentity.principal_id)
      ) {
        throw new SessionIntegrityError('Gateway cookie session changed identity; sign out and sign in again')
      }
      identity.value = nextIdentity
      activeProfile.value = `${nextIdentity.tenant_id}/${nextIdentity.principal_id}`
      buckets.value = nextBuckets
      account.value = nextAccount
      const settingsBucket = nextBuckets.find((bucket) => bucket.id === bucketSettingsID.value)
      if (settingsBucket && !canChangeBucketLayout(settingsBucket)) {
        bucketLayoutDraft.value = settingsBucket.layout
      }
      if (
        bucketSettingsID.value &&
        (!settingsBucket || (!canManageBucket(settingsBucket) && !canDeleteBucket(settingsBucket)))
      ) {
        bucketSettingsID.value = ''
        bucketSettingsQuotaDraft.value = 0
      }
      const currentBucket = nextBuckets.find((bucket) => bucket.id === bucketID.value)
      if (bucketID.value && (!currentBucket || !bucketCanOpen(currentBucket))) {
        actions.resetBucketWorkspace()
        bucketPickerOpen.value = true
        bucketStatus.value =
          currentBucket?.state === 'archived'
            ? 'The previously selected Bucket is archived and can no longer be opened.'
            : 'The previously selected Bucket is no longer available.'
      } else if (!bucketID.value) {
        bucketStatus.value = actions.bucketListStatus(nextBuckets)
      }
    } catch (err) {
      if (actions.accountSessionMustFailClosed(err)) {
        actions.clearAuthentication({ preserveAuthDrafts: true })
        actions.resetBucketWorkspace()
        bucketPickerOpen.value = false
        actions.syncBrowserLocation('replace')
      }
      error.value = err instanceof Error ? err.message : String(err)
    } finally {
      busy.value = false
    }
  }

  function beginBucketCreate() {
    error.value = ''
    bucketTemplate.value = 'files'
    appChoice.value = null
    bucketSettingsID.value = ''
    bucketNameDraft.value = ''
    bucketQuotaDraft.value = 0
    bucketLayoutDraft.value = unixFSLayoutRootedV1
    bucketCreateOpen.value = true
  }

  function beginBucketSettings(value) {
    error.value = ''
    if (!canManageBucket(value) && !canDeleteBucket(value)) return
    bucketCreateOpen.value = false
    cancelBucketDelete()
    bucketSettingsID.value = value.id
    bucketLayoutDraft.value = value.layout
    bucketSettingsQuotaDraft.value = value.quota_bytes
  }

  function closeBucketEditor() {
    bucketCreateOpen.value = false
    bucketSettingsID.value = ''
    bucketDeleteID.value = ''
    bucketDeleteNameDraft.value = ''
  }

  async function submitBucketCreate() {
    if (!signedIn.value || interactionBusy.value) return
    const release = bucketTemplate.value === 'apps' ? appChoice.value : null
    if (bucketTemplate.value === 'apps' && !release) return
    error.value = ''
    busy.value = true
    try {
      const created = await actions.withDaemonTimeout('create Bucket', (signal) =>
        createBucket({
          baseURL: baseURL.value,
          apiKey: apiKey.value,
          name: bucketNameDraft.value,
          quotaBytes: bucketQuotaDraft.value,
          layout: bucketLayoutDraft.value,
          signal
        })
      )
      buckets.value = [...buckets.value, created].sort((left, right) => left.name.localeCompare(right.name))
      bucketStatus.value = `Created ${created.name}.`
      closeBucketEditor()
      if (release) {
        await openBucketWorkspace(created, '', { history: 'push' })
        if (bucketID.value === created.id) {
          busy.value = false
          if (release.source === 'local') actions.startPreview(release)
          else await actions.installApp(release)
        }
      }
    } catch (err) {
      error.value = err instanceof Error ? err.message : String(err)
    } finally {
      busy.value = false
    }
  }

  function canChangeBucketLayout(value) {
    return canManageBucket(value) && value.layout_editable && !value.encryption &&
      !value.used_bytes && !value.reserved_bytes &&
      (bucketID.value !== value.id || (!hasLocalChanges.value && !(bucketRefs.value?.revision > 1)))
  }

  async function submitBucketSettings() {
    const current = buckets.value.find((value) => value.id === bucketSettingsID.value)
    if (!current || !canManageBucket(current) || interactionBusy.value) return
    const changeLayout = bucketLayoutDraft.value !== current.layout
    if (changeLayout && !canChangeBucketLayout(current)) {
      error.value = 'This Bucket can no longer change layouts. Refresh the Bucket list and try again.'
      return
    }
    error.value = ''
    busy.value = true
    try {
      const updated = await actions.withDaemonTimeout('update Bucket settings', (signal) =>
        updateBucketSettings({
          baseURL: baseURL.value,
          apiKey: apiKey.value,
          bucketID: current.id,
          layout: changeLayout ? bucketLayoutDraft.value : undefined,
          quotaBytes: changeLayout && bucketSettingsQuotaDraft.value === current.quota_bytes
            ? undefined : bucketSettingsQuotaDraft.value,
          signal
        })
      )
      buckets.value = buckets.value.map((value) => (value.id === updated.id ? updated : value))
      if (changeLayout && current.id === bucketID.value) {
        actions.resetBucketWorkspace()
        bucketPickerOpen.value = true
        actions.syncBrowserLocation('replace')
      }
      bucketStatus.value = changeLayout
        ? `Updated settings for ${updated.name}.`
        : updated.quota_bytes
        ? `Updated ${updated.name} capacity to ${formatStorage(updated.quota_bytes)}.`
        : `${updated.name} now uses the account quota without a separate limit.`
      closeBucketEditor()
    } catch (err) {
      error.value = err instanceof Error ? err.message : String(err)
    } finally {
      busy.value = false
    }
  }

  function beginBucketDelete(value) {
    if (!canDeleteBucket(value) || interactionBusy.value) return
    error.value = ''
    bucketDeleteID.value = value.id
    bucketDeleteNameDraft.value = ''
  }

  function cancelBucketDelete() {
    if (interactionBusy.value) return
    bucketDeleteID.value = ''
    bucketDeleteNameDraft.value = ''
  }

  async function submitBucketDelete() {
    const current = buckets.value.find((value) => value.id === bucketDeleteID.value)
    if (!current || !canDeleteBucket(current) || interactionBusy.value) return
    if (bucketDeleteNameDraft.value !== current.name) {
      error.value = `type ${JSON.stringify(current.name)} to confirm Bucket deletion`
      return
    }
    error.value = ''
    busy.value = true
    try {
      await actions.withDaemonTimeout('delete Bucket', (signal) =>
        deleteBucket({
          baseURL: baseURL.value,
          apiKey: apiKey.value,
          bucketID: current.id,
          signal
        })
      )
      const wasSelected = bucketID.value === current.id
      buckets.value = buckets.value.filter((value) => value.id !== current.id)
      if (wasSelected) actions.resetBucketWorkspace()
      else closeBucketEditor()
      bucketPickerOpen.value = true
      bucketStatus.value = `Deleted ${current.name}. Its immutable history is retained and account storage is not reclaimed automatically.`
      actions.syncBrowserLocation('replace')
    } catch (err) {
      error.value = err instanceof Error ? err.message : String(err)
    } finally {
      busy.value = false
    }
  }

  function bucketCapacityChoices(value) {
    return [...new Set([...bucketCapacityOptions.value, Number(value?.quota_bytes || 0)].filter(Boolean))].sort(
      (left, right) => left - right
    )
  }

  function goToBuckets(mode = 'push') {
    if (bucketPickerOpen.value && !accountPanel.value) return
    if (!actions.canLeaveApp()) return
    accountMenuOpen.value = false
    accountPanel.value = ''
    actions.closeFolderCreate()
    actions.closeEntryDelete()
    closeBucketEditor()
    bucketPickerOpen.value = true
    actions.syncBrowserLocation(mode === 'replace' ? 'replace' : 'push')
  }

  async function openBucketWorkspace(selected, nextPath = '', options = {}) {
    actions.resetBucketWorkspace()
    state.showFiles.value = Boolean(options.files)
    if (!bucketCanOpen(selected) || selected.encryption)
      throw new Error('Open encrypted Buckets in MALT Extension.')
    await actions.signingClient().ensure(selected.id)
    bucketID.value = selected.id
    const scope = actions.currentBucketScope()
    bucketPickerOpen.value = false
    await actions.observeBucketHead(scope)
    const selectedRoot = String(options.root || '').trim()
    if (selectedRoot && selectedRoot !== String(bucketHead.value?.root || '').trim()) {
      root.value = selectedRoot
      currentPath.value = ''
      verifiedPaths.value = {}
      entries.value = []
      actions.resetTreeState()
      actions.clearPreview()
      proofView.value = null
      uploadResult.value = null
      bucketStatus.value = 'Using the version restored from this tab history.'
      actions.persistProfile()
      await actions.openWorkspacePath(nextPath, {
        history: options.history || 'replace',
        syncURL: options.syncURL
      })
    } else {
      await actions.useObservedBucketHead(nextPath, options)
    }
    if (!actions.bucketScopeIsCurrent(scope)) return
    actions.cancelSelectedWriterSessionWarmup()
    actions.loadBucketWriteIntents(scope)
    if (!workspaceVerificationActive.value) actions.scheduleSelectedWriterSessionWarmup()
  }

  async function selectBucket(bucket, { files = false } = {}) {
    const selected = buckets.value.find((candidate) => candidate.id === bucket?.id)
    if (!selected || !bucketCanOpen(selected) || navigationBusy.value) return
    const selectionGeneration = ++lifetime.bucketSelectionGeneration
    actions.cancelAccountAccessInitialization()
    error.value = ''
    busy.value = true
    try {
      await openBucketWorkspace(selected, '', { history: 'push', files })
    } catch (err) {
      if (actions.bucketSelectionIsCurrent(selectionGeneration)) {
        error.value = err instanceof Error ? err.message : String(err)
        bucketPickerOpen.value = true
      }
    } finally {
      if (actions.bucketSelectionIsCurrent(selectionGeneration)) {
        busy.value = false
      }
    }
  }
  return {
    refreshBuckets,
    beginBucketCreate,
    beginBucketSettings,
    closeBucketEditor,
    submitBucketCreate,
    submitBucketSettings,
    canChangeBucketLayout,
    beginBucketDelete,
    cancelBucketDelete,
    submitBucketDelete,
    bucketCapacityChoices,
    goToBuckets,
    openBucketWorkspace,
    selectBucket
  }
}
