import { accountRequest } from '../lib/account-access.mjs'
import { bucketProfile, sameMembership, signingScope } from '../lib/shared-bucket.mjs'
import { verifierWasmURL, writerAssets } from '../lib/binary-assets.mjs'
import { approvalIdentity, createApprovals } from '../apps/packages.mjs'
import { bucketUsagePercent, canDeleteBucket, canManageBucket, formatStorage, formatTier } from '../lib/bucket-display.mjs'
import { createConsoleKMS, launchEncrypted, providerKey } from '../lib/key-provider.mjs'
import { kms as signing } from '@dewebprotocol/malt/kms'
import { browserDeviceName } from '../lib/commit-signing.mjs'
import {
  assertBucketScope,
  bucketAllowsWrite,
  bucketCanOpen,
  bucketWriteScopeKey,
  createBucketScope,
  defaultGatewayURL,
  watchBucketHead,
  joinMaltPath,
  managedGatewayBaseURL,
  profileStorageKey,
  unixFSLayoutFlatV1,
  unixFSLayoutRootedV1,
  writerBackendForRoot
} from '../lib/malt-client.mjs'
import { passkeysAvailable } from '../lib/webauthn.mjs'
import { assertCurrentConsoleRelease } from '../lib/console-release.mjs'
import { readIPAWriterPreference } from '../lib/malt-writer-preference.mjs'
import { createBrowserWriterSnapshotCache } from '../lib/malt-writer-snapshot-cache.mjs'
import { createVerifiedContentCache } from '../lib/verified-content-cache.mjs'
import { canEdit, needsInitialization } from '../apps/access.js'
import { observable, runInAction } from 'mobx'
import { cell, derived, bindings } from '../state/store.js'
import { createApplications } from '../workspace/applications.js'
import { createAccount } from '../workspace/account.js'
import { createWriter } from '../workspace/writer.js'
import { createVerifier } from '../workspace/verifier.js'
import { createBuckets } from '../workspace/buckets.js'
import { createHeads } from '../workspace/heads.js'
import { createPublication } from '../workspace/publication.js'
import { createNavigation } from '../workspace/navigation.js'
import { createTree } from '../workspace/tree.js'
import { createUploads } from '../workspace/uploads.js'
import { createFiles } from '../workspace/files.js'
import { createProofs, portableProofText } from '../workspace/proofs.js'
import { createPreview } from '../workspace/preview.js'
import { createTiming } from '../workspace/timing.js'

export function createMaltAppModel(props, effects) {
  // Mutable request lifetimes stay private to one mounted workspace.
  // React reads the observable fields returned by bindings() below.
  const lifetime = {
    publicationGeneration: 0,
    refreshedGeneration: 0,
    publicationRefresh: null,
    unobservedPublication: null,
    workspaceEpoch: 0,
    dragResetTimer: 0,
    rootNavigationGeneration: 0,
    directoryVerificationSequence: 0,
    verifierLoaderPromise: null,
    writerSessionBinding: null,
    writeIntentDrainPromise: null,
    accountAccessGeneration: 0,
    bucketSelectionGeneration: 0,
    componentActive: false
  }

  const configuredGatewayURL = String('/api')
  const docsURL = String(import.meta.env.VITE_MALT_DOCS_URL || '').trim()
  const consoleBuildVersion = String(import.meta.env.VITE_MALT_CONSOLE_VERSION || '').trim()
  const assetVersionPattern = /^[0-9a-f]{64}$/

  function configuredAssetVersion(name, value) {
    const version = String(value || '').trim()
    if (import.meta.env.PROD && !assetVersionPattern.test(version)) {
      throw new Error(`${name} must be a full SHA-256 digest in production`)
    }
    return version
  }

  const verifierAssetVersion = configuredAssetVersion(
    'VITE_MALT_VERIFIER_VERSION',
    import.meta.env.VITE_MALT_VERIFIER_VERSION
  )
  const writerAssetVersion = configuredAssetVersion(
    'VITE_MALT_WRITER_VERSION',
    import.meta.env.VITE_MALT_WRITER_VERSION
  )
  const writerSnapshotCache = createBrowserWriterSnapshotCache()
  const verifiedContentCache = createVerifiedContentCache({
    maxEntries: 576,
    resolveBinding: request => actions.readWriterBinding(request),
    version: `${consoleBuildVersion}:${verifierAssetVersion}`
  })

  function withBase(path) {
    return path
  }

  const baseURL = cell(defaultGatewayURL)
  const apiKey = cell('')
  const authView = cell('login')
  const restoringSession = cell(true)
  const loginInput = cell('')
  const passwordInput = cell('')
  const registrationEmail = cell('')
  const registrationUsername = cell('')
  const registrationDisplayName = cell('')
  const registrationPassword = cell('')
  const account = cell(null)
  const sessionAuthenticated = cell(false)
  const accountMenuOpen = cell(false)
  const accountPanel = cell('')
  const profileDraft = cell({ display_name: '', email: '' })
  const passkeys = cell([])
  const passkeyName = cell('')
  const adminOverview = cell(null)
  const adminUsers = cell([])
  const tierDrafts = cell({})
  const adminStatus = cell('')
  const identity = cell(null)
  const buckets = cell([])
  const bucketID = cell('')
  const bucketHead = cell(null)
  const bucketRefs = cell(null)
  const branchSyncError = cell('')
  const savedConflicts = derived(() =>
    (bucketRefs.value?.branches ?? []).filter((branch) => branch.kind === 'conflict')
  )
  const localHead = cell(null)
  const headSyncError = cell('')
  const bucketHeadScope = cell(null)
  const headConnectionStatus = cell('')
  const filOneDegraded = cell(false)
  const bucketListNotice = cell('')
  const writeQueues = new Map()
  const pendingPushes = observable.map([], { deep: false })
  const dismissPushID = cell('')
  const pendingPush = derived(() => {
    if (!activeProfile.value || !bucketID.value) return null
    return pendingPushes.get(bucketWriteScopeKey(currentBucketScope())) || null
  })
  const activeProfile = cell('')
  const kmsProps = props
  const providerChoice = cell('builtin')
  let kms
  function kmsAccount() {
    return { gateway: baseURL.value, tenantId: identity.value.tenant_id, principalId: identity.value.principal_id }
  }
  function storedChoice() {
    if (kmsProps.kmsProvider) return 'custom'
    const saved = window.localStorage.getItem(providerKey(kmsAccount()))
    if (saved && !['builtin', 'extension'].includes(saved)) throw new Error('Invalid signing provider preference.')
    return saved || 'builtin'
  }
  function signingClient(resource = selectedBucket.value, forProfile = false) {
    if (kms && !forProfile) return kms
    const personal = kmsAccount()
    const account = signingScope(personal, resource)
    const choice = providerChoice.value
    const client = createConsoleKMS({
      account,
      choice,
      factory: kmsProps.kmsProvider,
      current: () =>
        lifetime.componentActive &&
        sessionAuthenticated.value &&
        baseURL.value === account.gateway &&
        identity.value?.tenant_id === personal.tenantId &&
        identity.value?.principal_id === personal.principalId &&
        (!resource?.shared || buckets.value.some(b => b.id === resource.id && b.shared &&
          b.tenant_id === account.tenantId && b.principal_id === account.principalId)) &&
        choice === providerChoice.value &&
        choice === storedChoice(),
      lookup: (id) => buckets.value.find(b => b.id === id &&
        (resource?.shared ? b.id === resource.id && b.principal_id === account.principalId : !b.shared))
    })
    if (!forProfile) kms = client
    return client
  }
  function releaseSigningClient() {
    kms?.disconnect()
    kms = null
  }
  function leaveSharedBucket(scope, revoked) {
    if (!bucketScopeIsCurrent(scope) || !selectedBucket.value?.shared) return
    // A timeout does not decide whether a signed push succeeded. Preserve
    // the original queue for an exact membership recheck and retry.
    if (revoked) {
      const key = bucketWriteScopeKey(scope)
      writeQueues.delete(key)
      pendingPushes.delete(key)
    }
    resetBucketWorkspace()
    buckets.value = buckets.value.filter(b => b.id !== scope.bucketID)
    bucketPickerOpen.value = true
    bucketListNotice.value = 'Shared access could not be confirmed. Refresh the list before reopening.'
  }
  async function checkMembership(scope, signal) {
    const expected = selectedBucket.value
    if (!expected?.shared) return
    try {
      const timeout = AbortSignal.timeout(10000)
      const current = await accountRequest(['buckets',scope.bucketID], signal ? AbortSignal.any([timeout,signal]) : timeout)
      if (!sameMembership(expected, current))
        throw Object.assign(new Error('Membership changed.'), {status:403})
      assertBucketScope({ scope }, currentBucketScope())
    } catch (error) {
      if (!signal?.aborted) leaveSharedBucket(scope, [403,404,410].includes(error.status))
      throw error
    }
  }
  async function requireSession(access = 'read', scope = currentBucketScope()) {
    assertBucketScope({ scope }, currentBucketScope())
    if (selectedBucket.value?.shared) await checkMembership(scope)
    assertBucketScope({ scope }, currentBucketScope())
    if (!kms) throw new Error('Reopen the Bucket to start a signing session.')
    return kms.ensure(scope.bucketID, access)
  }
  async function selectedPublicKey() {
    const key = await signingClient(null, true).publicKey()
    return {
      ...key,
      name:
        providerChoice.value === 'extension' ? 'MALT Extension' : kmsProps.kmsProviderName || browserDeviceName()
    }
  }
  async function selectProvider(choice) {
    if (kmsProps.kmsProvider || !['builtin', 'extension'].includes(choice) || interactionBusy.value) return
    busy.value = true
    try {
      const key = providerKey(kmsAccount())
      for (const bucket of buckets.value.filter(bucketCanOpen)) {
        const scope = createBucketScope({
          profile: bucketProfile(activeProfile.value, bucket),
          baseURL: baseURL.value,
          bucketID: bucket.id
        })
        const scopeKey = bucketWriteScopeKey(scope)
        if (writeQueues.has(scopeKey) || pendingPushes.has(scopeKey)) {
          throw new Error('Finish pending writes in ' + bucket.name + ' before changing your signing provider.')
        }
      }
      if (!lifetime.componentActive || !sessionAuthenticated.value || key !== providerKey(kmsAccount())) return
      window.localStorage.setItem(key, choice)
      resetBucketWorkspace()
      providerChoice.value = choice
      bucketPickerOpen.value = true
      syncBrowserLocation('replace')
      error.value = ''
    } catch (err) {
      error.value = err.message
    } finally {
      busy.value = false
    }
  }
  async function openEncryptedFiles(bucket) {
    if (navigationBusy.value || bucket.state === 'archived') return
    busy.value = true
    error.value = ''
    try {
      await launchEncrypted(kmsAccount(), bucket.id)
    } catch (err) {
      error.value =
        'Open this encrypted Bucket in MALT Extension. Check the extension and its Gateway address. ' + err.message
    } finally {
      busy.value = false
    }
  }

  const root = cell('')
  const currentPath = cell('')
  const entries = cell([])
  const proofOpen = cell(false)
  const treeOpen = cell(false)
  const uploadInput = cell(null)
  const choosingFiles = cell(false)
  const fileQuery = cell('')
  const visibleEntries = derived(() => {
    const term = fileQuery.value.trim().toLowerCase()
    return term ? entries.value.filter((entry) => entry.name.toLowerCase().includes(term)) : entries.value
  })
  const directoryCache = cell({})
  const loadedTreeDirectories = cell({})
  const treeExpanded = cell({ '': true })
  const treeDirectoryLoading = cell({})
  const treeDirectoryErrors = cell({})
  const busy = cell(false)
  const readStatus = cell('')
  const logoutPending = cell(false)
  const error = cell('')
  const uploadResult = cell(null)
  const preview = cell(null)
  const previewMode = cell('code')
  const previewView = cell(false)
  effects.observe([bucketID, currentPath, previewView], () => {
    fileQuery.value = ''
    treeOpen.value = false
    proofOpen.value = false
    dismissPushID.value = ''
  })
  const proofView = cell(null)
  const verifiedPaths = cell({})
  const bucketPickerOpen = cell(false)
  const bucketCreateOpen = cell(false)
  const appDiscovery = cell('idle')
  const appSession = cell(null)
  const appChoice = cell(null)
  const localBuild = cell(null)
  const localEditing = cell(false)
  const showFiles = cell(false)
  const appInstaller = cell(null)
  const appDialog = cell(null)
  const approvals = createApprovals()
  effects.observe(appDialog, (dialog) => dialog?.showModal(), { flush: 'post' })
  const appInstalling = cell(false)
  const appLoading = cell(false)
  const appEditing = cell(false)
  const appMode = derived(() => Boolean(appSession.value || appLoading.value || appInstalling.value))
  // Account-scoped display hints for the collection and store. Selecting any Bucket
  // still verifies the manifest at its selected root before mounting the app.
  const appBuckets = observable.map([], { deep: false })
  effects.observe([baseURL, activeProfile, () => account.value?.id, sessionAuthenticated], () =>
    runInAction(() => appBuckets.clear())
  )
  const editorDialog = cell(null)
  effects.observe(editorDialog, (dialog) => dialog?.showModal(), { flush: 'post' })
  const settingsBucket = derived(() => buckets.value.find((bucket) => bucket.id === bucketSettingsID.value))
  const bucketNameDraft = cell('')
  const bucketQuotaDraft = cell(0)
  const bucketLayoutDraft = cell(unixFSLayoutRootedV1)
  const bucketSettingsID = cell('')
  const bucketSettingsQuotaDraft = cell(0)
  const bucketDeleteID = cell('')
  const bucketDeleteNameDraft = cell('')
  const folderCreateOpen = cell(false)
  const folderNameDraft = cell('')
  const folderNameInput = cell(null)
  const entryDeleteTarget = cell(null)
  const routeNavigationActive = cell(false)
  const rootNavigationActive = cell(false)
  const directoryVerification = cell(null)
  const pathValidation = cell(null)
  const verifierWarmupState = cell('idle')
  const writerReadyState = cell({
    kzg: { state: 'idle', phase: '', elapsedMs: 0 },
    ipa: { state: 'idle', phase: '', elapsedMs: 0 }
  })
  const writerSessionReadyState = cell({ state: 'idle', phase: '', root: '', timing: null })
  const ipaWriterPreference = cell(
    readIPAWriterPreference(typeof window !== 'undefined' ? window.localStorage : null)
  )
  const openMenuPath = cell('')
  const dropActive = cell(false)
  const dragDepth = cell(0)
  const uploadStatus = cell('')
  const uploadSuccessToast = cell('')
  const writeIngressStatus = cell('')
  const writeTransactionStatus = cell('')
  const writeOperationPending = cell(false)
  const queuedWriteIntentCount = cell(0)
  const failedWriteIntents = cell([])
  const writeIngressPendingCount = cell(0)
  const copyFeedbackVisible = cell(false)
  const syntaxHighlighter = cell(null)
  const entryNameCollator = new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' })
  const daemonRequestTimeoutMs = 120_000
  const authProbeTimeoutMs = 8_000
  const uploadRequestTimeoutMs = 600_000
  const copyFeedbackDurationMs = 1500
  const uploadSuccessToastDurationMs = 5000
  const treeDirectoryLoadTasks = new Map()
  const writerBackendReadyPromises = new Map()
  let consoleReleaseCheckPromise = null
  const activeDaemonControllers = new Set()
  const activeVerifierDemands = new Set()
  const writerReleaseRecheckedErrors = new WeakSet()

  const signedIn = derived(() => Boolean(identity.value && sessionAuthenticated.value))
  const pathValidationActive = derived(() => Boolean(pathValidation.value))
  const workspaceVerificationActive = derived(
    () => Boolean(directoryVerification.value) || pathValidationActive.value
  )
  const interactionBusy = derived(
    () =>
      logoutPending.value ||
      busy.value ||
      routeNavigationActive.value ||
      rootNavigationActive.value ||
      pathValidationActive.value
  )
  const navigationBusy = derived(
    () =>
      logoutPending.value ||
      routeNavigationActive.value ||
      writeOperationPending.value ||
      writeIngressPendingCount.value > 0 ||
      ((busy.value || rootNavigationActive.value) && !workspaceVerificationActive.value)
  )
  const bucketConfigured = derived(() => Boolean(bucketID.value.trim() && sessionAuthenticated.value))
  const selectedBucket = derived(() => buckets.value.find((bucket) => bucket.id === bucketID.value) || null)
  const directoryLoading = derived(() => Boolean(
    (selectedBucket.value && !root.value && !localHead.value && !error.value) ||
    (pathValidation.value?.status === 'pending' && (!directoryVerification.value || !entries.value.length))
  ))
  // A signed remote observation can advance while this tab keeps a different
  // selection. Only localHead supplies a base for new edits. A detached history
  // entry or a conflict candidate stays pinned until explicit refresh.
  const hasLocalChanges = derived(() =>
    Boolean(
      appEditing.value ||
      appInstaller.value ||
      writeOperationPending.value ||
      writeIngressPendingCount.value ||
      pendingPush.value ||
      queuedWriteIntentCount.value ||
      failedWriteIntents.value.length ||
      folderCreateOpen.value ||
      entryDeleteTarget.value ||
      dropActive.value ||
      choosingFiles.value
    )
  )
  const newerHeadAvailable = derived(() =>
    Boolean(
      bucketHead.value?.root &&
      !bucketPickerOpen.value &&
      !accountPanel.value &&
      (bucketHead.value.root !== root.value ||
        bucketHead.value.commit_id !== localHead.value?.commit_id ||
        bucketHead.value.revision !== localHead.value?.revision)
    )
  )
  const mayFollowHead = derived(() =>
    Boolean(
      localHead.value &&
      (localHead.value.root ?? '') === root.value &&
      newerHeadAvailable.value &&
      !hasLocalChanges.value &&
      !interactionBusy.value &&
      !previewView.value &&
      !openMenuPath.value &&
      !accountMenuOpen.value &&
      !workspaceVerificationActive.value
    )
  )

  effects.observe(
    [
      baseURL,
      bucketID,
      sessionAuthenticated,
      activeProfile,
      () => account.value?.id,
      apiKey,
      () => Boolean(bucketRefs.value)
    ],
    (_value, _previous, onCleanup) => {
      verifiedContentCache.clear()
      filOneDegraded.value = false
      if (!bucketConfigured.value || !bucketRefs.value) return
      const controller = new AbortController()
      onCleanup(() => controller.abort())
      const scope = currentBucketScope()
      let reading
      // Share reads across focus, the periodic check and live notifications.
      // An event arriving after a read started may need a second check.
      async function read(signal, notified = 0) {
        if (controller.signal.aborted || signal.aborted || !bucketScopeIsCurrent(scope))
          throw writerSessionAbortError()
        if (notified && notified <= bucketRefs.value?.revision) return bucketHead.value
        if (!reading || reading.signal.aborted || reading.generation !== lifetime.publicationGeneration) {
          const job = { signal, notified, generation: lifetime.publicationGeneration }
          reading = job
          job.promise = (async () => {
            if (selectedBucket.value?.shared) await checkMembership(scope, signal)
            signal.throwIfAborted()
            return syncBucketRefs(scope, signal)
          })().finally(() => {
            if (reading === job) reading = null
          })
        }
        const job = reading
        await job.promise
        if (notified > job.notified && notified > bucketRefs.value?.revision) return read(signal, notified)
        return bucketHead.value
      }
      watchBucketHead({
        baseURL: scope.baseURL,
        bucketID: scope.bucketID,
        apiKey: apiKey.value,
        signal: controller.signal,
        read,
        async onHead(head) {
          if (controller.signal.aborted || !bucketScopeIsCurrent(scope)) return
          if (head.refs_revision) {
            filOneDegraded.value = head.fil_one_degraded === true
            // Our own notification can arrive before the Push response.
            // The response often contains the entire requested snapshot.
            if (lifetime.publicationRefresh) await lifetime.publicationRefresh
            await read(controller.signal, head.refs_revision)
          } else {
            await verifyAndObserveHead(head, scope, controller.signal)
          }
          if (!controller.signal.aborted) headConnectionStatus.value = ''
        },
        onError: (failure) => {
          if (!controller.signal.aborted && selectedBucket.value?.shared && [401,403,404,410].includes(failure?.status))
            return leaveSharedBucket(scope, failure.status !== 401)
          if (!controller.signal.aborted)
            headConnectionStatus.value = [401, 403, 410].includes(failure?.status)
              ? 'Live updates stopped. Check Bucket access and reopen it.'
              : 'Could not verify the latest version. Keeping your current files.'
        }
      })
    }
  )
  const canWriteBucket = derived(() => bucketAllowsWrite(selectedBucket.value))
  const selectedWriterBackend = derived(() => {
    const selected = selectedBucket.value
    const observed = localHead.value
    if (!canWriteBucket.value || !observed || observed.bucket_id !== selected?.id) return ''
    try {
      return writerBackendForRoot(observed.root)
    } catch {
      return ''
    }
  })
  const pathBarActivity = derived(() => {
    if (directoryVerification.value || pathValidation.value?.status === 'pending') {
      return {
        kind: 'verification',
        label: 'Verifying the current path locally before enabling file actions'
      }
    }
    return null
  })
  const writerWarmupMessage = derived(() => {
    const backend = selectedWriterBackend.value
    if (!backend) return ''
    const status = writerReadyState.value[backend] || {}
    const state = status.state
    const label = backend.toUpperCase()
    if (state === 'loading') {
      switch (status.phase) {
        case 'checking-release':
          return { key: 'Checking the {backend} writer release…', values: { backend: label } }
        case 'fetching-wasm':
          return { key: 'Fetching the {backend} writer WASM…', values: { backend: label } }
        case 'compiling-wasm':
          return { key: 'Compiling the {backend} writer WASM…', values: { backend: label } }
        case 'starting-worker':
          return { key: 'Starting the {backend} writer Worker…', values: { backend: label } }
        case 'initializing-scheme':
          return { key: 'Initializing {backend} commitment parameters…', values: { backend: label } }
        default:
          return { key: 'Preparing {backend} writer…', values: { backend: label } }
      }
    }
    if (state === 'fallback') return { key: 'Retrying {backend} writer with a compatible profile…', values: { backend: label } }
    return ''
  })
  const operationStatusMessage = derived(() => {
    if (writeOperationPending.value) {
      const transaction = writerWarmupMessage.value || writeTransactionStatus.value || uploadStatus.value
      return writeIngressPendingCount.value > 0 && writeIngressStatus.value
        ? [transaction, writeIngressStatus.value]
        : transaction
    }
    if (writeIngressPendingCount.value > 0) return writeIngressStatus.value || uploadStatus.value
    return uploadStatus.value
  })
  const writeOverlayTitle = derived(() => {
    if (!writeOperationPending.value) return 'Preparing upload'
    const backend = selectedWriterBackend.value
    return backend ? { key: 'Updating {backend} root', values: { backend: backend.toUpperCase() } } : 'Updating Bucket root'
  })
  const writeActivityPending = derived(() => writeOperationPending.value || writeIngressPendingCount.value > 0)
  const appLocked = derived(() =>
    Boolean(
      interactionBusy.value ||
      writeActivityPending.value ||
      pendingPush.value ||
      queuedWriteIntentCount.value ||
      failedWriteIntents.value.length ||
      appLoading.value
    )
  )
  const canInstallApp = derived(() =>
    Boolean(
      canWriteBucket.value &&
      localHead.value &&
      !root.value &&
      !bucketHead.value?.root &&
      !currentPath.value &&
      !appMode.value &&
      !appLocked.value &&
      !folderCreateOpen.value &&
      !dropActive.value &&
      !choosingFiles.value
    )
  )
  const appWritable = derived(() => canWriteBucket.value && localHead.value?.root === root.value)
  const localTarget = derived(() =>
    Boolean(
      root.value &&
      !currentPath.value &&
      !previewView.value &&
      !appMode.value &&
      !appLocked.value &&
      proofView.value?.verification?.valid &&
      proofView.value?.verification?.payloadBound &&
      entries.value.length === 1 &&
      entries.value[0].name === 'data' &&
      entries.value[0].kind === 'dir'
    )
  )
  const previewNeedsData = derived(() => needsInitialization(appSession.value))
  const sessionWritable = derived(() => canEdit(appSession.value, appWritable.value, localEditing.value))
  const appBusy = derived(
    () =>
      appLocked.value ||
      root.value !== appSession.value?.root ||
      (Boolean(root.value) && !proofView.value?.verification?.valid) ||
      Boolean(appInstaller.value)
  )
  const appStatus = derived(() => {
    if (writeActivityPending.value) return 'Saving…'
    if (appLoading.value) return 'Verifying…'
    return ''
  })

  const bucketCapacityOptions = derived(() => {
    const accountQuota = Number(account.value?.quota_bytes || 0)
    const presets = [10 * 1024 ** 2, 100 * 1024 ** 2, 1024 ** 3, 10 * 1024 ** 3, 100 * 1024 ** 3, 1024 ** 4]
    return [...new Set([...presets.filter((value) => value <= accountQuota), accountQuota].filter(Boolean))].sort(
      (left, right) => left - right
    )
  })
  const isAdmin = derived(() => sessionAuthenticated.value && account.value?.system_role === 'admin')
  const canUsePasskeys = derived(() => passkeysAvailable())
  const identityLabel = derived(() => {
    if (account.value) return account.value.display_name || account.value.username
    if (!identity.value) return ''
    const principal = identity.value.principal_id
    const tenant = identity.value.tenant_id
    return principal === tenant ? principal : `${principal} · ${tenant}`
  })
  const accountInitial = derived(() => {
    const label = account.value?.display_name || account.value?.username || identityLabel.value || 'M'
    return label.slice(0, 1).toUpperCase()
  })
  const availableTiers = derived(() => adminOverview.value?.tiers ?? [])
  const currentLabel = derived(() => (currentPath.value ? `/${currentPath.value}` : '/'))
  const proofText = derived(() => portableProofText(proofView.value))
  const treeIndentBasePx = 12
  const treeIndentStepPx = 18

  const displayPath = derived(() =>
    previewView.value && preview.value?.path ? preview.value.path : currentPath.value
  )

  const breadcrumbs = derived(() => {
    const crumbs = [{ label: 'All files', path: '' }]
    const segments = displayPath.value ? displayPath.value.split('/').filter(Boolean) : []
    let cursor = ''
    for (const segment of segments) {
      cursor = joinMaltPath(cursor, segment)
      crumbs.push({ label: segment, path: cursor })
    }
    return crumbs
  })

  const treeRows = derived(() => buildTreeRows(directoryCache.value[''] || [], 0))

  const previewTabs = derived(() => {
    if (!preview.value) {
      return []
    }
    if (preview.value.kind === 'markdown') {
      return [
        { id: 'preview', label: 'Preview' },
        { id: 'code', label: 'Code' }
      ]
    }
    if (['image', 'video', 'audio', 'pdf', 'binary'].includes(preview.value.kind)) {
      return [{ id: 'preview', label: 'Preview' }]
    }
    return [{ id: 'code', label: 'Code' }]
  })

  const codeLines = derived(() => {
    if (!preview.value?.body && !preview.value?.codeMarkup) {
      return []
    }
    const markup = preview.value.codeMarkup?.length
      ? preview.value.codeMarkup
      : plainCodeLineMarkup(preview.value.body)
    return markup.map((line) => ({
      markup: line || '&nbsp;'
    }))
  })

  const canCopyPreviewContent = derived(() => typeof preview.value?.body === 'string')

  const uploadText = derived(() => {
    if (!uploadResult.value) {
      return ''
    }
    return uploadResult.value.files
      .map((item, index) => `${index + 1}. ${item.path} -> ${item.newRoot}`)
      .join('\n')
  })

  effects.start(() => {
    lifetime.componentActive = true
    document.body.classList.add('malt-app-page')
    document.title = 'MALT Studio'
    baseURL.value = browserGatewayBaseURL()
    window.addEventListener('dragenter', beginPageDrag)
    window.addEventListener('dragover', handlePageDragOver)
    window.addEventListener('dragleave', handlePageDragLeave)
    window.addEventListener('drop', handlePageDrop)
    window.addEventListener('dragend', cancelPageDrag)
    window.addEventListener('popstate', handleAppPopState)
    window.addEventListener('beforeunload', warnAboutAppDraft)
    window.addEventListener('storage', handleBucketStorageChange)
    window.addEventListener('vite:preloadError', handlePreloadError)
    window.addEventListener('keydown', handleAppKeydown)
    window.addEventListener('pointerdown', closeOutsideMenus)
    void warmLocalVerifier()
    void restoreInitialSession().finally(() => {
      if (lifetime.componentActive) restoringSession.value = false
    })
  })

  effects.stop(() => {
    releaseSigningClient()
    invalidateComponentAsyncWork()
    releaseLocalVerifier()
    releaseExplorerVerifier()
    releaseBrowserWriter()
    document.body.classList.remove('malt-app-page')
    window.removeEventListener('dragenter', beginPageDrag)
    window.removeEventListener('dragover', handlePageDragOver)
    window.removeEventListener('dragleave', handlePageDragLeave)
    window.removeEventListener('drop', handlePageDrop)
    window.removeEventListener('dragend', cancelPageDrag)
    window.removeEventListener('popstate', handleAppPopState)
    window.removeEventListener('beforeunload', warnAboutAppDraft)
    window.removeEventListener('storage', handleBucketStorageChange)
    window.removeEventListener('vite:preloadError', handlePreloadError)
    window.removeEventListener('keydown', handleAppKeydown)
    window.removeEventListener('pointerdown', closeOutsideMenus)
    window.clearTimeout(lifetime.dragResetTimer)
    clearUploadSuccessToastTimer()
    resetCopyFeedback()
    clearPreview()
  })

  function browserGatewayBaseURL() {
    return managedGatewayBaseURL(configuredGatewayURL, window.location.origin, defaultGatewayURL)
  }

  function handlePreloadError(event) {
    event.preventDefault()
    window.location.reload()
  }

  function closeAccountMenuOnBlur(event) {
    if (event.relatedTarget && !event.currentTarget.contains(event.relatedTarget)) accountMenuOpen.value = false
  }

  function closeOutsideMenus(event) {
    if (!event.target?.closest?.('.malt-app__account-menu')) accountMenuOpen.value = false
    if (!event.target?.closest?.('.malt-app__row-menu')) openMenuPath.value = ''
  }

  function handleAppKeydown(event) {
    if (event.key !== 'Escape') {
      return
    }
    if (folderCreateOpen.value) {
      event.preventDefault()
      event.stopPropagation()
      cancelFolderCreate()
      return
    }
    if (entryDeleteTarget.value) {
      event.preventDefault()
      event.stopPropagation()
      cancelEntryDelete()
      return
    }
    if (!bucketDeleteID.value) {
      if (accountMenuOpen.value) accountMenuOpen.value = false
      else if (openMenuPath.value) openMenuPath.value = ''
      else if (treeOpen.value) treeOpen.value = false
      else if (!editorDialog.value) proofOpen.value = false
      return
    }
    event.preventDefault()
    event.stopPropagation()
    cancelBucketDelete()
  }

  async function ensureCurrentConsoleRelease() {
    if (!lifetime.componentActive || typeof window === 'undefined' || typeof document === 'undefined') {
      return
    }
    if (consoleReleaseCheckPromise) {
      return consoleReleaseCheckPromise
    }
    const checking = assertCurrentConsoleRelease({
      buildVersion: consoleBuildVersion,
      indexURL: withBase('/index.html')
    })
    consoleReleaseCheckPromise = checking
    try {
      await checking
    } finally {
      if (consoleReleaseCheckPromise === checking) {
        consoleReleaseCheckPromise = null
      }
    }
  }

  function selectedGatewayBaseURL() {
    return browserGatewayBaseURL()
  }

  function cancelAccountAccessInitialization() {
    lifetime.accountAccessGeneration += 1
  }

  function accountAccessIsCurrent(generation) {
    return lifetime.componentActive && generation === lifetime.accountAccessGeneration
  }

  function cancelBucketSelection() {
    lifetime.bucketSelectionGeneration += 1
  }

  function bucketSelectionIsCurrent(generation) {
    return lifetime.componentActive && generation === lifetime.bucketSelectionGeneration
  }

  function abortActiveDaemonRequests() {
    for (const controller of activeDaemonControllers) {
      controller.abort()
    }
    activeDaemonControllers.clear()
  }

  function invalidateComponentAsyncWork() {
    lifetime.componentActive = false
    cancelAccountAccessInitialization()
    cancelBucketSelection()
    resetBucketWorkspace()
    clearAuthentication()
    bucketPickerOpen.value = false
    busy.value = false
    writeOperationPending.value = false
    logoutPending.value = false
    routeNavigationActive.value = false
    abortActiveDaemonRequests()
  }

  class SessionIntegrityError extends Error {}

  function resetBucketWorkspace() {
    lifetime.workspaceEpoch++
    localBuild.value = null
    localEditing.value = false
    showFiles.value = false
    appSession.value = null
    appInstaller.value = null
    appChoice.value = null
    appInstalling.value = false
    appLoading.value = false
    appEditing.value = false
    lifetime.publicationRefresh = null
    lifetime.unobservedPublication = null
    choosingFiles.value = false
    localHead.value = null
    headSyncError.value = ''
    actions.clearAppGraph()
    releaseSigningClient()
    verifiedContentCache.clear()
    headConnectionStatus.value = ''
    dismissUploadSuccessToast()
    cancelSelectedWriterSessionWarmup()
    invalidateBrowserWriterSession()
    bucketID.value = ''
    bucketHead.value = null
    bucketRefs.value = null
    branchSyncError.value = ''
    bucketHeadScope.value = null
    bucketListNotice.value = ''
    bucketCreateOpen.value = false
    bucketNameDraft.value = ''
    bucketQuotaDraft.value = 0
    bucketSettingsID.value = ''
    bucketSettingsQuotaDraft.value = 0
    bucketDeleteID.value = ''
    bucketDeleteNameDraft.value = ''
    folderCreateOpen.value = false
    folderNameDraft.value = ''
    entryDeleteTarget.value = null
    root.value = ''
    currentPath.value = ''
    entries.value = []
    readStatus.value = ''
    verifiedPaths.value = {}
    resetTreeState()
    uploadResult.value = null
    openMenuPath.value = ''
    cancelPageDrag()
    uploadStatus.value = ''
    writeIngressStatus.value = ''
    writeTransactionStatus.value = ''
    writeOperationPending.value = false
    queuedWriteIntentCount.value = 0
    failedWriteIntents.value = []
    writeIngressPendingCount.value = 0
    clearPreview()
    proofView.value = null
  }

  function persistProfile() {
    if (!lifetime.componentActive || !activeProfile.value || typeof window === 'undefined') {
      return
    }
    try {
      window.localStorage.setItem(
        profileStorageKey(activeProfile.value),
        JSON.stringify({
          baseURL: baseURL.value,
          bucketID: bucketID.value,
          bucketHead: bucketHead.value,
          bucketHeadScope: bucketHeadScope.value,
          root: root.value,
          currentPath: currentPath.value,
          verifiedPaths: verifiedPaths.value
        })
      )
    } catch {
      // Remembering the last view is optional, including when storage is full.
    }
  }

  function gatewayAccess() {
    const selected = bucketID.value.trim()
    const token = apiKey.value.trim()
    if (selected && !sessionAuthenticated.value) {
      throw new Error('An authenticated account is required for a managed Bucket')
    }
    return selected
      ? {
          bucketID: selected,
          layout: selectedBucket.value?.layout,
          contentCache: verifiedContentCache,
          ...(token ? { apiKey: token } : {})
        }
      : {}
  }

  function currentBucketScope() {
    return createBucketScope({
      profile: bucketProfile(activeProfile.value, selectedBucket.value),
      baseURL: baseURL.value,
      bucketID: bucketID.value
    })
  }

  function bucketScopeIsCurrent(scope) {
    if (!lifetime.componentActive) return false
    try {
      assertBucketScope({ scope }, currentBucketScope())
      return true
    } catch {
      return false
    }
  }

  function normalizeOptionalPath(path) {
    return String(path || '')
      .replace(/\\/g, '/')
      .split('/')
      .map((segment) => segment.trim())
      .filter(Boolean)
      .join('/')
  }
  const state = {
    docsURL,
    consoleBuildVersion,
    writerAssetVersion,
    writerSnapshotCache,
    verifiedContentCache,
    baseURL,
    apiKey,
    authView,
    loginInput,
    passwordInput,
    registrationEmail,
    registrationUsername,
    registrationDisplayName,
    registrationPassword,
    account,
    sessionAuthenticated,
    accountMenuOpen,
    accountPanel,
    profileDraft,
    passkeys,
    passkeyName,
    adminOverview,
    adminUsers,
    tierDrafts,
    adminStatus,
    identity,
    buckets,
    bucketID,
    bucketHead,
    bucketRefs,
    branchSyncError,
    localHead,
    headSyncError,
    bucketHeadScope,
    headConnectionStatus,
    bucketListNotice,
    writeQueues,
    pendingPushes,
    dismissPushID,
    pendingPush,
    activeProfile,
    kmsProps,
    providerChoice,
    root,
    currentPath,
    entries,
    uploadInput,
    choosingFiles,
    directoryCache,
    loadedTreeDirectories,
    treeExpanded,
    treeDirectoryLoading,
    treeDirectoryErrors,
    busy,
    readStatus,
    logoutPending,
    error,
    uploadResult,
    preview,
    previewMode,
    previewView,
    proofOpen,
    proofText,
    proofView,
    verifiedPaths,
    bucketPickerOpen,
    bucketCreateOpen,
    appDiscovery,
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
    appMode,
    appBuckets,
    bucketNameDraft,
    bucketQuotaDraft,
    bucketLayoutDraft,
    bucketSettingsID,
    bucketSettingsQuotaDraft,
    bucketDeleteID,
    bucketDeleteNameDraft,
    folderCreateOpen,
    folderNameDraft,
    folderNameInput,
    entryDeleteTarget,
    routeNavigationActive,
    rootNavigationActive,
    directoryVerification,
    pathValidation,
    verifierWarmupState,
    writerReadyState,
    writerSessionReadyState,
    ipaWriterPreference,
    openMenuPath,
    dropActive,
    dragDepth,
    uploadStatus,
    uploadSuccessToast,
    writeIngressStatus,
    writeTransactionStatus,
    writeOperationPending,
    queuedWriteIntentCount,
    failedWriteIntents,
    writeIngressPendingCount,
    copyFeedbackVisible,
    syntaxHighlighter,
    entryNameCollator,
    daemonRequestTimeoutMs,
    authProbeTimeoutMs,
    uploadRequestTimeoutMs,
    copyFeedbackDurationMs,
    uploadSuccessToastDurationMs,
    treeDirectoryLoadTasks,
    writerBackendReadyPromises,
    activeDaemonControllers,
    activeVerifierDemands,
    writerReleaseRecheckedErrors,
    signedIn,
    workspaceVerificationActive,
    interactionBusy,
    navigationBusy,
    bucketConfigured,
    selectedBucket,
    hasLocalChanges,
    newerHeadAvailable,
    mayFollowHead,
    canWriteBucket,
    writeActivityPending,
    appLocked,
    canInstallApp,
    appWritable,
    localTarget,
    previewNeedsData,
    sessionWritable,
    appBusy,
    bucketCapacityOptions,
    isAdmin,
    treeIndentBasePx,
    treeIndentStepPx,
    displayPath,
    canCopyPreviewContent,
    SessionIntegrityError
  }
  // Feature factories register callbacks before any effects start. Cross-feature
  // commands are resolved at invocation, so modules need no circular imports.
  // This object stays inside Studio. App frames receive only SDK messages.
  const actions = {
    withBase,
    verifierWasmURL: () => verifierWasmURL(verifierAssetVersion),
    writerAssets: () => writerAssets(writerAssetVersion),
    kmsAccount,
    storedChoice,
    signingClient,
    requireSession,
    browserGatewayBaseURL,
    ensureCurrentConsoleRelease,
    selectedGatewayBaseURL,
    cancelAccountAccessInitialization,
    accountAccessIsCurrent,
    cancelBucketSelection,
    bucketSelectionIsCurrent,
    abortActiveDaemonRequests,
    resetBucketWorkspace,
    persistProfile,
    gatewayAccess,
    currentBucketScope,
    bucketScopeIsCurrent,
    normalizeOptionalPath
  }

  Object.assign(actions, createApplications(state, actions, lifetime, effects))

  Object.assign(actions, createAccount(state, actions, lifetime))

  Object.assign(actions, createWriter(state, actions, lifetime, effects))

  Object.assign(actions, createVerifier(state, actions, lifetime))

  Object.assign(actions, createBuckets(state, actions, lifetime, effects))

  Object.assign(actions, createHeads(state, actions, lifetime, effects))

  Object.assign(actions, createPublication(state, actions, lifetime))

  Object.assign(actions, createNavigation(state, actions, lifetime))

  Object.assign(actions, createTree(state, actions, lifetime))

  Object.assign(actions, createUploads(state, actions, lifetime))

  Object.assign(actions, createFiles(state, actions))

  Object.assign(actions, createProofs(state, actions, lifetime))

  Object.assign(actions, createPreview(state, actions))

  Object.assign(actions, createTiming(actions))
  const {
    trustApp,
    revokeApp,
    uninstallApp,
    restoreApp,
    stopPreview,
    enablePreviewEdits,
    initializePreview,
    openAppInstaller,
    openAppVersions,
    updateApp,
    confirmInstall,
    commitApp,
    beginAgentReview,
    warnAboutAppDraft,
    restoreInitialSession,
    submitAccountLogin,
    submitPasskeyLogin,
    submitRegistration,
    signOut,
    clearAuthentication,
    openProfile,
    addPasskey,
    removePasskey,
    saveProfile,
    openConsole,
    changeUserTier,
    changePlanCapacity,
    closeAccountPanel,
    writerSessionAbortError,
    browserWriterSessionTarget,
    invalidateBrowserWriterSession,
    updateIPAWriterPreference,
    releaseBrowserWriter,
    cancelSelectedWriterSessionWarmup,
    warmLocalVerifier,
    releaseLocalVerifier,
    releaseExplorerVerifier,
    withLocalVerifier,
    refreshBuckets,
    beginBucketCreate,
    openAppStore,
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
    switchAuthView,
    switchWorkspaceView,
    selectBucket,
    syncBucketRefs,
    loadBranches,
    verifyAndObserveHead,
    refreshBucketHead,
    retryChanges,
    cancelFailedWrite,
    enqueueBucketWriteIntents,
    writeUploadContextForHead,
    handleBucketStorageChange,
    dismissPendingPush,
    retryPendingPush,
    loadRoot,
    openRootDirectory,
    openParentDirectory,
    openBreadcrumbPath,
    syncBrowserLocation,
    handleAppPopState,
    resetTreeState,
    buildTreeRows,
    treeRowStyle,
    toggleTreeDirectory,
    clearUploadSuccessToastTimer,
    dismissUploadSuccessToast,
    beginPageDrag,
    handlePageDragOver,
    handlePageDragLeave,
    handlePageDrop,
    cancelPageDrag,
    beginFolderCreate,
    cancelFolderCreate,
    cancelEntryDelete,
    beginEntryDelete,
    submitEntryDelete,
    submitFolderCreate,
    showFileChooser,
    chooseFiles,
    fileType,
    publishUnixFSWrites,
    openCandidateRoot,
    openVersion,
    openEntry,
    previewFile,
    downloadFile,
    toggleEntryMenu,
    runEntryAction,
    verificationState,
    requestGatewayProof,
    proofVerificationLabel,
    clearPreview,
    openVerifierPage,
    downloadAuthenticationProof,
    copyPreviewContent,
    resetCopyFeedback,
    plainCodeLineMarkup,
    kindLabel,
    formatSize
  } = actions
  return bindings(
    {
      baseURL,
      apiKey,
      authView,
      loginInput,
      passwordInput,
      registrationEmail,
      registrationUsername,
      registrationDisplayName,
      registrationPassword,
      account,
      sessionAuthenticated,
      accountMenuOpen,
      accountPanel,
      profileDraft,
      passkeys,
      passkeyName,
      adminOverview,
      adminUsers,
      tierDrafts,
      adminStatus,
      identity,
      buckets,
      bucketID,
      bucketHead,
      bucketRefs,
      branchSyncError,
      savedConflicts,
      localHead,
      headSyncError,
      headConnectionStatus,
      filOneDegraded,
      bucketListNotice,
      dismissPushID,
      pendingPush,
      activeProfile,
      providerChoice,
      root,
      currentPath,
      entries,
      proofOpen,
      treeOpen,
      uploadInput,
      choosingFiles,
      fileQuery,
      visibleEntries,
      directoryCache,
      loadedTreeDirectories,
      treeExpanded,
      treeDirectoryLoading,
      treeDirectoryErrors,
      busy,
      directoryLoading,
      readStatus,
      error,
      uploadResult,
      preview,
      previewMode,
      previewView,
      proofView,
      verifiedPaths,
      bucketPickerOpen,
      bucketCreateOpen,
      appDiscovery,
      appSession,
      appChoice,
      localEditing,
      showFiles,
      appInstaller,
      appDialog,
      appInstalling,
      appEditing,
      appMode,
      editorDialog,
      settingsBucket,
      bucketNameDraft,
      bucketQuotaDraft,
      bucketLayoutDraft,
      bucketSettingsID,
      bucketSettingsQuotaDraft,
      bucketDeleteID,
      bucketDeleteNameDraft,
      folderCreateOpen,
      folderNameDraft,
      folderNameInput,
      entryDeleteTarget,
      directoryVerification,
      pathValidation,
      ipaWriterPreference,
      openMenuPath,
      dropActive,
      uploadSuccessToast,
      queuedWriteIntentCount,
      failedWriteIntents,
      copyFeedbackVisible,
      restoringSession,
      signedIn,
      interactionBusy,
      navigationBusy,
      selectedBucket,
      hasLocalChanges,
      newerHeadAvailable,
      mayFollowHead,
      canWriteBucket,
      pathBarActivity,
      operationStatusMessage,
      writeOverlayTitle,
      writeActivityPending,
      appLocked,
      canInstallApp,
      appWritable,
      localTarget,
      previewNeedsData,
      sessionWritable,
      appBusy,
      appStatus,
      bucketCapacityOptions,
      isAdmin,
      canUsePasskeys,
      identityLabel,
      accountInitial,
      availableTiers,
      currentLabel,
      proofText,
      displayPath,
      breadcrumbs,
      treeRows,
      previewTabs,
      codeLines,
      canCopyPreviewContent,
      uploadText
    },
    {
      docsURL,
      skipSessionRestore() {
        if (!restoringSession.value || signedIn.value) return
        cancelAccountAccessInitialization()
        restoringSession.value = false
      },
      kmsProps,
      requireSession,
      selectedPublicKey,
      selectProvider,
      openEncryptedFiles,
      appBuckets,
      trustApp,
      revokeApp,
      uninstallApp,
      restoreApp,
      stopPreview,
      enablePreviewEdits,
      initializePreview,
      openAppInstaller,
      openAppVersions,
      updateApp,
      confirmInstall,
      commitApp,
      beginAgentReview,
      closeAccountMenuOnBlur,
      submitAccountLogin,
      submitPasskeyLogin,
      submitRegistration,
      updateIPAWriterPreference,
      withLocalVerifier,
      signOut,
      openProfile,
      addPasskey,
      removePasskey,
      saveProfile,
      openConsole,
      changeUserTier,
      changePlanCapacity,
      closeAccountPanel,
      refreshBuckets,
      beginBucketCreate,
      openAppStore,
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
      switchAuthView,
      switchWorkspaceView,
      selectBucket,
      loadBranches,
      refreshBucketHead,
      currentBucketScope,
      retryChanges,
      cancelFailedWrite,
      enqueueBucketWriteIntents,
      writeUploadContextForHead,
      dismissPendingPush,
      retryPendingPush,
      loadRoot,
      treeRowStyle,
      openRootDirectory,
      openParentDirectory,
      openBreadcrumbPath,
      copyPreviewContent,
      beginFolderCreate,
      cancelFolderCreate,
      cancelEntryDelete,
      beginEntryDelete,
      submitEntryDelete,
      submitFolderCreate,
      showFileChooser,
      chooseFiles,
      fileType,
      publishUnixFSWrites,
      openCandidateRoot,
      openVersion,
      openEntry,
      toggleTreeDirectory,
      previewFile,
      downloadFile,
      toggleEntryMenu,
      runEntryAction,
      verificationState,
      requestGatewayProof,
      proofVerificationLabel,
      openVerifierPage,
      downloadAuthenticationProof,
      kindLabel,
      formatSize,
      formatTier,
      get verifierLoaderPromise() {
        return lifetime.verifierLoaderPromise
      },
      activeVerifierDemands,
      formatStorage,
      signing,
      bucketUsagePercent,
      unixFSLayoutRootedV1,
      unixFSLayoutFlatV1,
      canManageBucket,
      canDeleteBucket,
      approvalIdentity
    },
    ['editorDialog', 'appDialog', 'folderNameInput', 'uploadInput']
  )
}
