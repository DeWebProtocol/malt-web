import { translate } from '../i18n.js'
import { appIdentity } from '../apps/instances.js'
import { hasAppLayout, installation, readApplication, dataChanges } from '../apps/bucket.mjs'
import { prepareMigration } from '../apps/migration.mjs'
import { approvalIdentity, availableUpdate, checkInstall, getPackage } from '../apps/packages.mjs'
import { readContentBlob, readDirectory } from '../lib/malt-client.mjs'
import { runInAction } from 'mobx'

export function createApplications(state, actions, lifetime, effects) {
  const {
    verifiedContentCache,
    apiKey,
    accountPanel,
    bucketID,
    bucketHead,
    root,
    currentPath,
    entries,
    error,
    previewView,
    proofView,
    bucketPickerOpen,
    appSession,
    appChoice,
    localBuild,
    localEditing,
    showFiles,
    appInstaller,
    approvals,
    appInstalling,
    appLoading,
    appEditing,
    appBuckets,
    writeIngressStatus,
    writeIngressPendingCount,
    selectedBucket,
    appLocked,
    canInstallApp,
    appWritable,
    localTarget,
    previewNeedsData,
    sessionWritable,
    appBusy
  } = state

  // A version picker requested from Files must use a freshly verified binding.
  let versionRequest
  function openAppVersions() {
    if (!showFiles.value || appLocked.value || !appWritable.value || currentPath.value ||
        previewView.value || !hasAppLayout(entries.value)) return
    versionRequest = actions.captureWorkspaceSnapshot('')
    actions.switchWorkspaceView(false)
  }

  effects.observe(
    [root, currentPath, previewView, proofView, bucketID, apiKey, localBuild, showFiles],
    async (_values, _old, onCleanup) => {
      const requested = versionRequest
      versionRequest = null
      appLoading.value = false
      const local = localBuild.value
      if (local && !actions.bucketScopeIsCurrent(local.scope)) {
        clearPreviewSession()
        return
      }
      if (local && !root.value && !bucketHead.value?.root && !currentPath.value && !previewView.value) {
        appSession.value = { ...local, records: {}, directories: new Set(), root: '', approved: true }
        return
      }
      if (showFiles.value || !root.value || currentPath.value || previewView.value || !selectedBucket.value) {
        appSession.value = null
        return
      }
      const proof = proofView.value
      if (
        proof?.kind !== 'dir' ||
        proof.path !== '' ||
        !proof.verification?.valid ||
        !proof.verification.payloadBound
      )
        return
      if (!local && !hasAppLayout(entries.value)) {
        if (root.value === bucketHead.value?.root) runInAction(() => appBuckets.delete(bucketID.value))
        appSession.value = null
        return
      }
      const snapshot = actions.captureWorkspaceSnapshot('')
      const controller = new AbortController()
      onCleanup(() => controller.abort())
      function checkSelection() {
        controller.signal.throwIfAborted()
        if (!actions.workspaceSnapshotMatches(snapshot)) throw new DOMException('Bucket changed', 'AbortError')
      }
      async function verified(path, directory) {
        checkSelection()
        const { baseURL, root, bucketID, apiKey, layout } = snapshot
        const payload = await actions.withDaemonTimeout('read application', (signal) =>
          (directory ? readDirectory : readContentBlob)({
            baseURL,
            root,
            bucketID,
            apiKey,
            layout,
            path,
            contentCache: verifiedContentCache,
            signal: AbortSignal.any([signal, controller.signal])
          })
        )
        checkSelection()
        const result = await actions.verifyContentAndMark(path, payload, snapshot)
        checkSelection()
        if (!result?.valid || !result.payloadBound) throw new Error('Unverified application content')
        return directory ? payload.entries.map((e) => ({ name: e.name, kind: e.type })) : payload.bytes
      }
      appLoading.value = true
      try {
        const app = await readApplication({
          catalog: actions.takeOpeningCatalog?.(snapshot),
          entries: entries.value,
          signal: controller.signal,
          local,
          readFile: (path) => verified(path, false),
          readDirectory: (path) => verified(path, true)
        })
        checkSelection()
        appSession.value = app && {
          ...app,
          root: snapshot.root,
          approved: Boolean(local) || approvals.has(snapshot.scope, approvalIdentity(app))
        }
        if (!local && snapshot.root === bucketHead.value?.root) {
          if (app) runInAction(() => appBuckets.set(snapshot.bucketID, appIdentity(app)))
          else runInAction(() => appBuckets.delete(snapshot.bucketID))
        }
        if (app && !local && state.localHead.value && !bucketPickerOpen.value && !accountPanel.value) {
          actions.syncBrowserLocation('replace')
        }
      } catch (err) {
        if (!controller.signal.aborted && actions.workspaceSnapshotMatches(snapshot)) {
          appSession.value = null
          if (local) clearPreviewSession()
          error.value = 'Could not open application. ' + err.message
        }
        // Stop the other in-flight read if either the release or the data failed.
        if (!controller.signal.aborted) {
          appLoading.value = false
          controller.abort()
        }
      } finally {
        if (!controller.signal.aborted) {
          appLoading.value = false
          if (requested && actions.workspaceSnapshotMatches(requested) && !bucketPickerOpen.value &&
              !accountPanel.value && !state.newerHeadAvailable.value) {
            if (appSession.value?.source === 'store') openAppInstaller()
            else error.value = 'Only store apps have published versions.'
          }
        }
      }
    }
  )

  function revokeApp() {
    const current = appSession.value
    if (!current?.approved || current.source === 'local' || appBusy.value || appEditing.value) return
    if (!window.confirm([
      selectedBucket.value.name,
      translate('Forget app approvals for this Bucket in this browser?'),
      translate('Files and data stay in the Bucket. Other open tabs remain active.')
    ].join('\n'))) return
    if (!approvals.revoke(actions.currentBucketScope()))
      error.value = 'App closed. This browser could not clear saved approvals. Clear site data before reopening.'
    appSession.value = { ...current, approved: false }
  }

  function trustApp() {
    if (appBusy.value || !appSession.value) return
    approvals.grant(actions.currentBucketScope(), approvalIdentity(appSession.value))
    appSession.value = { ...appSession.value, approved: true }
  }

  function stopPreview() {
    if (canLeaveApp()) clearPreviewSession()
  }

  function clearPreviewSession() {
    localEditing.value = false
    localBuild.value = null
    appSession.value = null
  }

  function startPreview(release) {
    if (release.source !== 'local' || localBuild.value || appEditing.value) return
    const current = appSession.value
    if (
      current &&
      (current.source !== 'store' ||
        release.pkg.manifest.id !== current.pkg.manifest.id ||
        release.pkg.manifest.dataVersion !== current.pkg.manifest.dataVersion)
    )
      return
    if (!current && !canInstallApp.value && !localTarget.value) return
    localEditing.value = false
    localBuild.value = { ...release, scope: actions.currentBucketScope(), boundRoot: current?.release }
  }

  function enablePreviewEdits() {
    if (!appWritable.value || appBusy.value || appSession.value?.source !== 'local') return
    localEditing.value = window.confirm(
      'Allow this local build to change data in “' +
        selectedBucket.value.name +
        '”? Changes will sync to other devices. Closing the preview does not undo them.'
    )
  }

  async function initializePreview() {
    const current = appSession.value
    if (
      !localEditing.value ||
      !previewNeedsData.value ||
      !appWritable.value ||
      appBusy.value ||
      root.value ||
      bucketPickerOpen.value ||
      accountPanel.value ||
      currentPath.value ||
      previewView.value
    )
      return
    const changes = Object.entries(current.pkg.initial).map(([path, value]) => ({ path, value }))
    if (!changes.length) return
    try {
      await writeApp({ message: { type: 'commit', id: actions.newWriteID(), root: '', changes } })
    } catch (err) {
      error.value = err.message
    }
  }

  function openAppInstaller() {
    if (
      !canInstallApp.value &&
      !localTarget.value &&
      (appSession.value?.source !== 'store' || appBusy.value || !appWritable.value || appEditing.value)
    )
      return
    appChoice.value = null
    appInstaller.value = {
      current: appSession.value,
      localOnly: localTarget.value,
      snapshot: actions.captureWorkspaceSnapshot('')
    }
  }

  async function confirmInstall() {
    const target = appInstaller.value
    const release = appChoice.value
    if (!target || !release || appLocked.value) return
    appInstaller.value = null
    appChoice.value = null
    if (!actions.workspaceSnapshotMatches(target.snapshot) || target.current !== appSession.value) {
      error.value = 'The Bucket changed. Select the package again.'
      return
    }
    if (release.source === 'local') startPreview(release)
    else if (!target.localOnly) await installApp(release)
  }

  async function updateApp(current, update = current?.update) {
    if (!current?.approved || current !== appSession.value || !update || state.newerHeadAvailable.value ||
        !availableUpdate([update], current) || !appWritable.value || appBusy.value ||
        appEditing.value || accountPanel.value || bucketPickerOpen.value) return
    try {
      await writeApp({ update })
    } catch (err) {
      if (current === appSession.value) error.value = 'Could not update app. ' + err.message
    }
  }

  async function installApp(release) {
    if (appSession.value ? !appWritable.value || appBusy.value || appEditing.value : !canInstallApp.value) {
      error.value = 'This Bucket is not ready for app installation.'
      return
    }
    try {
      await writeApp({ release })
    } catch (err) {
      error.value = 'Could not install app. ' + err.message
    }
  }

  async function commitApp(message, source, signal) {
    signal?.throwIfAborted()
    if (
      !source?.approved ||
      source !== appSession.value ||
      !sessionWritable.value ||
      appBusy.value ||
      bucketPickerOpen.value ||
      accountPanel.value ||
      currentPath.value ||
      previewView.value
    ) {
      throw new Error('The application is not writable.')
    }
    await writeApp({ message, signal })
  }

  async function writeApp({ release, message, update, signal }) {
    const epoch = lifetime.workspaceEpoch
    appInstalling.value = Boolean(release || update)
    writeIngressPendingCount.value++
    error.value = ''
    actions.dismissUploadSuccessToast()
    try {
      const context = actions.captureUploadContext()
      if (context.path || context.root !== (appSession.value?.root ?? ''))
        throw new Error('Refresh this Bucket before editing.')
      const current = appSession.value
      let verified
      let migration
      // Pin the version shown in the notice. Lock writes before downloading,
      // then recheck its current catalog status just like a manual selection.
      if (update) release = await getPackage(update)
      if (release) {
        verified = await checkInstall(release)
        if (epoch !== lifetime.workspaceEpoch || current !== appSession.value || root.value !== context.root) {
          throw new Error('Bucket changed before installation.')
        }
        if (current) migration = await prepareMigration(current, verified)
      }
      const { files, deletions } = release
        ? installation(verified, current, migration)
        : dataChanges(current, message)
      if (migration) {
        if (epoch !== lifetime.workspaceEpoch || current !== appSession.value || root.value !== context.root) {
          throw new Error('Bucket changed during migration.')
        }
        const size = files.reduce((sum, item) => sum + item.file.size, 0)
        const paths = migration.changes.slice(0, 8).map((item) => (item.delete ? 'Delete ' : 'Write ') + item.path)
        if (
          !window.confirm(
            [
              'Apply ' +
                verified.pkg.manifest.name +
                ' ' +
                verified.pkg.manifest.version +
                ' and upgrade your data?',
              'Previous Bucket Root ' + context.root,
              files.length -
                1 +
                ' records written, ' +
                deletions.length +
                ' deleted. Upload ' +
                size +
                ' bytes including the binding.',
              ...paths,
              migration.changes.length > 8 ? '…' : '',
              'Older releases may no longer open this data. Cancel to keep the current version.'
            ]
              .filter(Boolean)
              .join('\n')
          )
        )
          return
        await checkInstall(verified)
      }
      await actions.requireSession('write', context.scope)
      if (
        epoch !== lifetime.workspaceEpoch ||
        context.root !== root.value ||
        (release && current !== appSession.value)
      )
        throw new Error('Bucket changed')
      if (update && (appEditing.value || !appWritable.value || state.newerHeadAvailable.value))
        throw new Error('Finish editing at the current Bucket head before updating.')
      // Uploads and a second session prompt may yield before queue admission.
      // A newly observed remote head is handled by the normal conflict path.
      const guard = () => {
        signal?.throwIfAborted()
        const selected = state.localHead.value
        if (epoch !== lifetime.workspaceEpoch || current !== appSession.value ||
            context.root !== root.value || !appWritable.value ||
            context.base.commit_id !== (selected?.commit_id || '') ||
            context.base.revision !== Number(selected?.revision || 0) ||
            (message && !sessionWritable.value && !previewNeedsData.value) ||
            (release && (appEditing.value || state.newerHeadAvailable.value))) {
          throw Object.assign(new Error('The application or its write base changed.'), { code: 'STALE_SNAPSHOT' })
        }
      }
      guard()
      const priorResult = state.uploadResult.value
      await actions.uploadWriteIntents({ ...context, atomic: true, guard }, files, deletions)
      if (release) {
        await lifetime.writeIntentDrainPromise
        const published = state.uploadResult.value
        if (epoch !== lifetime.workspaceEpoch || !actions.bucketScopeIsCurrent(context.scope) ||
            published === priorResult || !published?.selected || !published.gatewayPush || published.baseRoot !== context.root ||
            published.mainRoot !== root.value || published.gatewayPush.status === 'branched') return
        // Only the exact verified release gets launch consent. An interrupted
        // or conflicting update must not pre-authorize a later installation.
        const digest = approvalIdentity(verified)
        approvals.grant(context.scope, digest)
        const opened = appSession.value
        if (opened?.root === published.mainRoot && approvalIdentity(opened) === digest && !opened.approved)
          appSession.value = { ...opened, approved: true }
      }
    } catch (err) {
      if (epoch === lifetime.workspaceEpoch && !release) error.value = 'Could not save app data. ' + err.message
      throw err
    } finally {
      if (epoch === lifetime.workspaceEpoch) {
        appInstalling.value = false
        writeIngressPendingCount.value--
        writeIngressStatus.value = ''
      }
    }
  }

  function warnAboutAppDraft(event) {
    if (!appEditing.value) return
    event.preventDefault()
    event.returnValue = true
  }

  function canLeaveApp() {
    return !appEditing.value || window.confirm(translate('Discard unsaved changes and leave this app?'))
  }
  return {
    trustApp,
    revokeApp,
    stopPreview,
    startPreview,
    enablePreviewEdits,
    initializePreview,
    openAppInstaller,
    openAppVersions,
    updateApp,
    confirmInstall,
    installApp,
    commitApp,
    warnAboutAppDraft,
    canLeaveApp
  }
}
