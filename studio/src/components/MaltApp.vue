<script setup>
import { resolveWriterBinding } from '../lib/writer-lookup.mjs'
import BucketCollection from './BucketCollection.vue'
import BucketIcon from './BucketIcon.vue'
import ConsoleIcon from './ConsoleIcon.vue'
import AppHost from './AppHost.vue'
import AppPicker from './AppPicker.vue'
import AppReview from './AppReview.vue'
import { hasAppLayout, installation, readApplication, dataChanges } from '../apps/bucket.mjs'
import { prepareMigration } from '../apps/migration.mjs'
import { approvalIdentity, checkInstall, createApprovals } from '../apps/packages.mjs'
import { bucketUsagePercent, canDeleteBucket, canManageBucket, formatStorage } from '../lib/bucket-display.mjs'
import BucketBranches from './BucketBranches.vue'
import { createConsoleKMS, launchEncrypted, providerKey } from '../lib/key-provider.mjs'
import { kms as signing } from '@dewebprotocol/malt/kms'
import { browserDeviceName } from '../lib/commit-signing.mjs'
import KeyProviderPicker from './KeyProviderPicker.vue'
import SigningDevices from './SigningDevices.vue'
import MarkdownIt from 'markdown-it'
import { computed, nextTick, onMounted, onUnmounted, ref, shallowReactive, shallowRef, watch } from 'vue'
import {
	appendBucketWriteIntents,
	assertBucketScope,
	beginBucketWriteIntentBatch,
	cancelFailedBucketWriteIntent,
	completeBucketWriteIntentBatch,
  appFallbackStorageKey,
  buildAppStatePath,
	buildBucketURL,
	bucketAllowsWrite,
	bucketCanOpen,
	bucketWriteScopeKey,
	createBucket,
	createBucketScope,
	defaultGatewayURL,
	deleteBucket,
	GatewayAPIError,
	GatewayIdentityError,
	fetchAccountProfile,
  fetchAdminOverview,
  fetchAdminUsers,
	fetchBuckets,
	fetchBucketRefs,
	publicationBucketRefs,
	fetchBranchCommit,
	watchBucketHead,
  fetchGatewayIdentity,
  fetchPasskeys,
  loginAccount,
  logoutAccount,
  joinMaltPath,
	managedGatewayBaseURL,
  normalizeUploadPath,
  pathBasename,
  pathParent,
  parseAppFallbackRoute,
  parseAppStatePath,
  profileStorageKey,
  registerAccount,
	readContentBlob,
	readDirectory,
  resolveUnixFSPathType,
  statPath,
	pushBucketRoot,
	mergeObservedBucketHead,
	materializeUnixFSWriteIntents,
	readBucketWriteIntentQueue,
	preloadUnixFSWriterSession,
	releaseBucketWriteIntentBatch,
	resumeBucketWriteIntents,
  updateAccountProfile,
  updateAdminUserTier,
	updateBucketQuota,
  deletePasskey,
  uploadPathForFile,
	uploadUnixFSPayloads,
	unixFSLayoutFlatV1,
	unixFSLayoutRootedV1,
	UnixFSWriteConflict,
	writerBackendForRoot
} from '../lib/malt-client.mjs'
import {
  createPasskey,
  loginWithPasskey,
  passkeysAvailable
} from '../lib/webauthn.mjs'
import {
  assertCurrentConsoleRelease,
  consoleReleaseChangedCode
} from '../lib/console-release.mjs'
import { writerTransactionID } from '../lib/authentication-batch.mjs'
import { verifyAuthenticatedContent, verifyAuthenticatedStat, withVerifiedUnixFSAbsence } from '../lib/authenticated-unixfs.mjs'
import {
	createBrowserMaltWriter
} from '@dewebprotocol/malt'
import {
	ipaWriterPreferenceStorageKey,
	readIPAWriterPreference
} from '../lib/malt-writer-preference.mjs'
import { createBrowserWriterSnapshotCache } from '../lib/malt-writer-snapshot-cache.mjs'
import { createVerifiedContentCache } from '../lib/verified-content-cache.mjs'
import {
	restoreUnixFSWriterSession,
	snapshotUnixFSWriterSession
} from '../lib/unixfs-writer.mjs'
import {
  createBrowserVerifierLease,
  loadBrowserVerifier,
  releaseBrowserVerifier
} from '@dewebprotocol/malt'

const configuredGatewayURL = String(
  '/api'
)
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
const verifiedContentCache = createVerifiedContentCache({ resolveBinding: activeWriterBinding, version: `${consoleBuildVersion}:${verifierAssetVersion}` })

function withBase(path) {
  return path
}

function verifierAssetURL(filename) {
	const directory = verifierAssetVersion
		? `/verifier/${verifierAssetVersion}`
		: '/verifier'
	return withBase(`${directory}/${filename}`)
}

function writerAssetBaseURL() {
	const directory = writerAssetVersion
		? `/writer/${writerAssetVersion}/`
		: '/writer/'
	return withBase(directory)
}
const baseURL = ref(defaultGatewayURL)
const apiKey = ref('')
const authView = ref('login')
const loginInput = ref('')
const passwordInput = ref('')
const registrationEmail = ref('')
const registrationUsername = ref('')
const registrationDisplayName = ref('')
const registrationPassword = ref('')
const account = ref(null)
const sessionAuthenticated = ref(false)
const accountMenuOpen = ref(false)
const accountPanel = ref('')
const profileDraft = ref({ display_name: '', email: '' })
const passkeys = ref([])
const passkeyName = ref('')
const adminOverview = ref(null)
const adminUsers = ref([])
const tierDrafts = ref({})
const adminStatus = ref('')
const identity = ref(null)
const buckets = ref([])
const bucketID = ref('')
const bucketHead = ref(null)
const bucketRefs = shallowRef(null)
const branchSyncError = ref('')
let publicationGeneration = 0
let refreshedGeneration = 0
let publicationRefresh = null
let unobservedPublication = null
const savedConflicts = computed(() =>
	(bucketRefs.value?.branches ?? []).filter(branch => branch.kind === 'conflict')
)
const localHead = ref(null)
const headSyncError = ref('')
let workspaceEpoch = 0
const bucketHeadScope = ref(null)
const headConnectionStatus = ref('')
const bucketStatus = ref('')
const writeQueues = new Map()
const pendingPushes = shallowReactive(new Map())
const dismissPushID = ref('')
const pendingPush = computed(() => {
	if (!activeProfile.value || !bucketID.value) return null
	return pendingPushes.get(bucketWriteScopeKey(currentBucketScope())) || null
})
const activeProfile = ref('')

const kmsProps = defineProps({ kmsProvider: Function, kmsProviderName: String })
const providerChoice = ref('builtin')
let kms
function kmsAccount() {
  return { gateway:baseURL.value, tenantId:identity.value.tenant_id, principalId:identity.value.principal_id }
}
function storedChoice() {
  if (kmsProps.kmsProvider) return 'custom'
  const saved = window.localStorage.getItem(providerKey(kmsAccount()))
  if (saved && !['builtin','extension'].includes(saved)) throw new Error('Invalid signing provider preference.')
  return saved || 'builtin'
}
function signingClient() {
  if (kms) return kms
  const account = kmsAccount()
  const choice = providerChoice.value
  kms = createConsoleKMS({
    account, choice, factory:kmsProps.kmsProvider,
    current:() => componentActive && sessionAuthenticated.value && baseURL.value === account.gateway &&
      identity.value?.tenant_id === account.tenantId && identity.value?.principal_id === account.principalId &&
      choice === providerChoice.value && choice === storedChoice(),
    lookup:id => buckets.value.find(b => b.id === id)
  })
  return kms
}
function releaseSigningClient() {
  kms?.disconnect()
  kms = null
}
function requireSession(access='read',scope=currentBucketScope()) {
  assertBucketScope({scope},currentBucketScope())
  if (!kms) throw new Error('Reopen the Bucket to start a signing session.')
  return kms.ensure(scope.bucketID,access)
}
async function selectedPublicKey() {
  const key = await signingClient().publicKey()
  return {...key, name:providerChoice.value === 'extension' ? 'MALT Extension' : kmsProps.kmsProviderName || browserDeviceName()}
}
async function selectProvider(choice) {
  if (kmsProps.kmsProvider || !['builtin','extension'].includes(choice) || interactionBusy.value) return
  busy.value = true
  try {
    const key = providerKey(kmsAccount())
    for (const bucket of buckets.value.filter(bucketCanOpen)) {
      const scope = createBucketScope({profile:activeProfile.value,baseURL:baseURL.value,bucketID:bucket.id})
      const scopeKey = bucketWriteScopeKey(scope)
      if (writeQueues.has(scopeKey) || pendingPushes.has(scopeKey)) {
        throw new Error('Finish pending writes in ' + bucket.name + ' before changing your signing provider.')
      }
    }
    if (!componentActive || !sessionAuthenticated.value || key !== providerKey(kmsAccount())) return
    window.localStorage.setItem(key, choice)
    resetBucketWorkspace()
    providerChoice.value = choice
    bucketPickerOpen.value = true
    syncBrowserLocation('replace')
    error.value = ''
  } catch (err) { error.value = err.message }
  finally { busy.value = false }
}
async function openEncryptedFiles(bucket) {
  if (navigationBusy.value || bucket.state === 'archived') return
  busy.value = true
  error.value = ''
  try {
    await launchEncrypted(kmsAccount(),bucket.id)
  } catch (err) {
    error.value = 'Open this encrypted Bucket in MALT Extension. Check the extension and its Gateway address. ' + err.message
  } finally { busy.value = false }
}

const root = ref('')
const currentPath = ref('')
const entries = ref([])
const proofOpen = ref(false)
const treeOpen = ref(false)
const uploadInput = ref(null)
const choosingFiles = ref(false)
const fileQuery = ref('')
const visibleEntries = computed(() => {
  const term = fileQuery.value.trim().toLowerCase()
  return term ? entries.value.filter(entry => entry.name.toLowerCase().includes(term)) : entries.value
})
const directoryCache = ref({})
const loadedTreeDirectories = ref({})
const treeExpanded = ref({ '': true })
const treeDirectoryLoading = ref({})
const treeDirectoryErrors = ref({})
const busy = ref(false)
const logoutPending = ref(false)
const error = ref('')
const uploadResult = ref(null)
const preview = ref(null)
const previewMode = ref('code')
const previewView = ref(false)
watch([bucketID, currentPath, previewView], () => {
  fileQuery.value = ''
  treeOpen.value = false
  proofOpen.value = false
  dismissPushID.value = ''
})
const proofView = ref(null)
const verifiedPaths = ref({})
const bucketPickerOpen = ref(false)
const bucketCreateOpen = ref(false)
const bucketTemplate = ref('files')
const appSession = shallowRef(null)
const appChoice = shallowRef(null)
const localBuild = shallowRef(null)
const localEditing = ref(false)
const showFiles = ref(false)
const appInstaller = shallowRef(null)
const appDialog = ref(null)
const approvals = createApprovals()
watch(appDialog, dialog => dialog?.showModal(), { flush: 'post' })
const appInstalling = ref(false)
const appLoading = ref(false)
const appEditing = ref(false)
const appMode = computed(() => Boolean(appSession.value || appLoading.value || appInstalling.value))
// A display hint for Buckets opened in this session. Selecting any Bucket
// still verifies the manifest at its selected root before mounting the app.
const appBuckets = shallowReactive(new Map())
watch([baseURL, activeProfile, () => account.value?.id, sessionAuthenticated], () => appBuckets.clear())
const editorDialog = ref(null)
watch(editorDialog, dialog => dialog?.showModal(), { flush: 'post' })
const settingsBucket = computed(() => buckets.value.find(bucket => bucket.id === bucketSettingsID.value))
const bucketNameDraft = ref('')
const bucketQuotaDraft = ref(0)
const bucketLayoutDraft = ref(unixFSLayoutFlatV1)
const bucketSettingsID = ref('')
const bucketSettingsQuotaDraft = ref(0)
const bucketDeleteID = ref('')
const bucketDeleteNameDraft = ref('')
const folderCreateOpen = ref(false)
const folderNameDraft = ref('')
const folderNameInput = ref(null)
const entryDeleteTarget = ref(null)
const routeNavigationActive = ref(false)
const rootNavigationActive = ref(false)
const directoryVerification = ref(null)
const pathValidation = ref(null)
const verifierWarmupState = ref('idle')
const writerReadyState = ref({
	kzg: { state: 'idle', phase: '', elapsedMs: 0 },
	ipa: { state: 'idle', phase: '', elapsedMs: 0 }
})
const writerSessionReadyState = ref({ state: 'idle', phase: '', root: '', timing: null })
const ipaWriterPreference = ref(readIPAWriterPreference(typeof window !== 'undefined' ? window.localStorage : null))
const openMenuPath = ref('')
const dropActive = ref(false)
const dragDepth = ref(0)
const uploadStatus = ref('')
const uploadSuccessToast = ref('')
const writeIngressStatus = ref('')
const writeTransactionStatus = ref('')
const writeOperationPending = ref(false)
const queuedWriteIntentCount = ref(0)
const failedWriteIntents = shallowRef([])
const writeIngressPendingCount = ref(0)
const copyFeedbackVisible = ref(false)
const syntaxHighlighter = shallowRef(null)
const entryNameCollator = new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' })
const daemonRequestTimeoutMs = 120_000
const authProbeTimeoutMs = 8_000
const uploadRequestTimeoutMs = 600_000
const copyFeedbackDurationMs = 1500
const uploadSuccessToastDurationMs = 5000
const markdownRenderer = createMarkdownRenderer()
const syntaxThemes = {
  light: 'github-light',
  dark: 'github-dark'
}
const syntaxLanguages = [
  'go',
  'rust',
  'c',
  'cpp',
  'javascript',
  'typescript',
  'jsx',
  'tsx',
  'python',
  'json',
  'jsonl',
  'yaml',
  'toml',
  'shellscript',
  'docker',
  'make',
  'markdown',
  'html',
  'css',
  'xml'
]
const syntaxLanguageSet = new Set(syntaxLanguages)
const previewLanguageByFilename = new Map([
  ['go.mod', 'shellscript'],
  ['go.sum', 'shellscript'],
  ['dockerfile', 'docker'],
  ['makefile', 'make']
])
const previewLanguageByExtension = new Map([
  ['go', 'go'],
  ['rs', 'rust'],
  ['c', 'c'],
  ['h', 'c'],
  ['cpp', 'cpp'],
  ['cc', 'cpp'],
  ['cxx', 'cpp'],
  ['hpp', 'cpp'],
  ['js', 'javascript'],
  ['mjs', 'javascript'],
  ['cjs', 'javascript'],
  ['ts', 'typescript'],
  ['jsx', 'jsx'],
  ['tsx', 'tsx'],
  ['py', 'python'],
  ['json', 'json'],
  ['jsonl', 'jsonl'],
  ['yaml', 'yaml'],
  ['yml', 'yaml'],
  ['toml', 'toml'],
  ['sh', 'shellscript'],
  ['bash', 'shellscript'],
  ['zsh', 'shellscript'],
  ['md', 'markdown'],
  ['markdown', 'markdown'],
  ['html', 'html'],
  ['css', 'css'],
  ['xml', 'xml']
])
const previewLanguageAliases = new Map([
  ['bash', 'shellscript'],
  ['shell', 'shellscript'],
  ['sh', 'shellscript'],
  ['zsh', 'shellscript'],
  ['yml', 'yaml'],
  ['dockerfile', 'docker'],
  ['makefile', 'make'],
  ['md', 'markdown'],
  ['c++', 'cpp'],
  ['cc', 'cpp'],
  ['cxx', 'cpp'],
  ['hpp', 'cpp'],
  ['rs', 'rust'],
  ['py', 'python'],
  ['go.mod', 'shellscript'],
  ['go.sum', 'shellscript']
])
let dragResetTimer = 0
let copyFeedbackTimer = 0
let uploadSuccessToastDismissTimer = 0
let rootNavigationGeneration = 0
let directoryVerificationSequence = 0
let treeDirectoryLoadSequence = 0
const treeDirectoryLoadTasks = new Map()
let verifierLoaderPromise = null
let verifierLoaderLease = null
let explorerVerifierLoaderPromise = null
let explorerVerifierLoaderLease = null
let writerLoaderPromise = null
let writerRuntime = null
const writerBackendReadyPromises = new Map()
let writerSessionGeneration = 0
let writerSessionBinding = null
let writerSessionRetirement = Promise.resolve()
let writerIdleWarmup = null
let writerIdleWarmupGeneration = 0
let writeIntentDrainPromise = null
let syntaxHighlighterPromise = null
let consoleReleaseCheckPromise = null
let accountAccessGeneration = 0
let bucketSelectionGeneration = 0
let componentActive = false
const activeDaemonControllers = new Set()
const activeVerifierDemands = new Set()
const writerReleaseRecheckedErrors = new WeakSet()

const signedIn = computed(() => Boolean(identity.value && sessionAuthenticated.value))
const pathValidationActive = computed(() => Boolean(pathValidation.value))
const workspaceVerificationActive = computed(
	() => Boolean(directoryVerification.value) || pathValidationActive.value
)
const interactionBusy = computed(
	() =>
		logoutPending.value ||
		busy.value ||
		routeNavigationActive.value ||
		rootNavigationActive.value ||
		pathValidationActive.value
)
const navigationBusy = computed(
	() =>
		logoutPending.value ||
		routeNavigationActive.value ||
		writeOperationPending.value ||
		writeIngressPendingCount.value > 0 ||
		((busy.value || rootNavigationActive.value) && !workspaceVerificationActive.value)
)
const bucketConfigured = computed(
  () => Boolean(bucketID.value.trim() && sessionAuthenticated.value)
)
const selectedBucket = computed(() =>
	buckets.value.find((bucket) => bucket.id === bucketID.value) || null
)
// A signed remote observation can advance while this tab keeps a different
// selection. Only localHead supplies a base for new edits. A detached history
// entry or a conflict candidate stays pinned until explicit refresh.
const hasLocalChanges = computed(() => Boolean(
	appEditing.value || appInstaller.value ||
	writeOperationPending.value || writeIngressPendingCount.value || pendingPush.value ||
	queuedWriteIntentCount.value || failedWriteIntents.value.length ||
	folderCreateOpen.value || entryDeleteTarget.value || dropActive.value || choosingFiles.value
))
const newerHeadAvailable = computed(() => Boolean(
	bucketHead.value?.root && !bucketPickerOpen.value && !accountPanel.value &&
	(bucketHead.value.root !== root.value || bucketHead.value.commit_id !== localHead.value?.commit_id ||
	 bucketHead.value.revision !== localHead.value?.revision)
))
const mayFollowHead = computed(() => Boolean(
	localHead.value && (localHead.value.root ?? '') === root.value && newerHeadAvailable.value &&
	!hasLocalChanges.value && !interactionBusy.value && !previewView.value &&
	!openMenuPath.value && !accountMenuOpen.value && !workspaceVerificationActive.value
))

watch(
	[baseURL, bucketID, sessionAuthenticated, activeProfile, () => account.value?.id, apiKey, () => Boolean(bucketRefs.value)],
	(_value, _previous, onCleanup) => {
		verifiedContentCache.clear()
		if (!bucketConfigured.value || !bucketRefs.value) return
		const controller = new AbortController()
		onCleanup(() => controller.abort())
		const scope = currentBucketScope()
		let reading
		// Share reads across focus, the periodic check and live notifications.
		// An event arriving after a read started may need a second check.
		async function read(signal, notified = 0) {
			if (controller.signal.aborted || signal.aborted || !bucketScopeIsCurrent(scope)) throw writerSessionAbortError()
			if (notified && notified <= bucketRefs.value?.revision) return bucketHead.value
			if (!reading || reading.signal.aborted || reading.generation !== publicationGeneration) {
				const job = { signal, notified, generation: publicationGeneration }
				reading = job
				job.promise = syncBucketRefs(scope, signal).finally(() => {
					if (reading === job) reading = null
				})
			}
			const job = reading
			await job.promise
			if (notified > job.notified && notified > bucketRefs.value?.revision) return read(signal, notified)
			return bucketHead.value
		}
		watchBucketHead({
			baseURL: scope.baseURL, bucketID: scope.bucketID, apiKey: apiKey.value, signal: controller.signal,
			read,
			async onHead(head) {
				if (controller.signal.aborted || !bucketScopeIsCurrent(scope)) return
				if (head.refs_revision) {
					// Our own notification can arrive before the Push response.
					// The response often contains the entire requested snapshot.
					if (publicationRefresh) await publicationRefresh
					await read(controller.signal, head.refs_revision)
				} else {
					await verifyAndObserveHead(head, scope, controller.signal)
				}
				if (!controller.signal.aborted) headConnectionStatus.value = ''
			},
			onError: (failure) => {
				if (!controller.signal.aborted) headConnectionStatus.value =
					[401, 403, 410].includes(failure?.status)
						? 'Live updates stopped. Check Bucket access and reopen it.'
						: 'Could not verify the latest version. Keeping your current files.'
			}
		})
	}
)
const canWriteBucket = computed(() => bucketAllowsWrite(selectedBucket.value))
const selectedWriterBackend = computed(() => {
	const selected = selectedBucket.value
	const observed = localHead.value
	if (!canWriteBucket.value || !observed || observed.bucket_id !== selected?.id) return ''
	try {
		return writerBackendForRoot(observed.root)
	} catch {
		return ''
	}
})
const pathBarActivity = computed(() => {
	if (directoryVerification.value || pathValidation.value?.status === 'pending') {
		return {
			kind: 'verification',
			label: 'Verifying the current path locally before enabling file actions'
		}
	}
	return null
})

function verificationClockNow() {
	const clock = globalThis.performance
	return typeof clock?.now === 'function' ? clock.now() : Date.now()
}

function startDirectoryVerificationTiming(path, source) {
	return {
		path: normalizeOptionalPath(path),
		source,
		requestStartedAt: verificationClockNow(),
		requestCompletedAt: null,
		localVerificationStartedAt: null,
		verifierStartedAt: null,
		payloadStartedAt: null,
		completedAt: null
	}
}

function markVerificationTiming(timing, field) {
	if (timing && timing[field] === null) {
		timing[field] = verificationClockNow()
	}
}

function verificationDuration(startedAt, completedAt) {
	if (!Number.isFinite(startedAt) || !Number.isFinite(completedAt)) return null
	return Math.round(Math.max(0, completedAt - startedAt) * 10) / 10
}

function finishDirectoryVerificationTiming(timing, outcome, failure = null) {
	if (!timing || timing.completedAt !== null) return
	timing.completedAt = verificationClockNow()
	const details = {
		path: timing.path,
		source: timing.source,
		outcome,
		requestMs: verificationDuration(timing.requestStartedAt, timing.requestCompletedAt),
		handoffMs: verificationDuration(
			timing.requestCompletedAt,
			timing.localVerificationStartedAt
		),
		verifierQueueMs: verificationDuration(
			timing.localVerificationStartedAt,
			timing.verifierStartedAt
		),
		proofMs: verificationDuration(timing.verifierStartedAt, timing.payloadStartedAt),
		payloadMs: verificationDuration(timing.payloadStartedAt, timing.completedAt),
		localVerifyMs: verificationDuration(
			timing.localVerificationStartedAt,
			timing.completedAt
		),
		totalMs: verificationDuration(timing.requestStartedAt, timing.completedAt)
	}
	if (failure) {
		details.error = failure instanceof Error ? failure.message : String(failure)
	}
	const pathLabel = timing.path ? `/${timing.path}` : '/'
	const durationLabel = details.totalMs === null ? 'unknown duration' : `${details.totalMs} ms total`
	console.info(`[MALT verifier] ${pathLabel} ${outcome} in ${durationLabel}`, details)
}
const writerWarmupMessage = computed(() => {
	const backend = selectedWriterBackend.value
	if (!backend) return ''
	const status = writerReadyState.value[backend] || {}
	const state = status.state
	const label = backend.toUpperCase()
	if (state === 'loading') {
		switch (status.phase) {
		case 'checking-release':
			return `Checking the ${label} writer release…`
		case 'fetching-wasm':
			return `Fetching the ${label} writer WASM…`
		case 'compiling-wasm':
			return `Compiling the ${label} writer WASM…`
		case 'starting-worker':
			return `Starting the ${label} writer Worker…`
		case 'initializing-scheme':
			return `Initializing ${label} commitment parameters…`
		default:
			return `Preparing ${label} writer…`
		}
	}
	if (state === 'fallback') return `Retrying ${label} writer with a compatible profile…`
	return ''
})
const operationStatusMessage = computed(() => {
	if (writeOperationPending.value) {
		const transaction = writerWarmupMessage.value || writeTransactionStatus.value || uploadStatus.value
		return writeIngressPendingCount.value > 0 && writeIngressStatus.value
			? `${transaction} · ${writeIngressStatus.value}`
			: transaction
	}
	if (writeIngressPendingCount.value > 0) return writeIngressStatus.value || uploadStatus.value
	return uploadStatus.value
})
const writeOverlayTitle = computed(() => {
	if (!writeOperationPending.value) return 'Preparing upload'
	const backend = selectedWriterBackend.value
	return backend ? `Updating ${backend.toUpperCase()} root` : 'Updating Bucket root'
})
const writeActivityPending = computed(
	() => writeOperationPending.value || writeIngressPendingCount.value > 0
)
const appLocked = computed(() => Boolean(
	interactionBusy.value || writeActivityPending.value || pendingPush.value ||
	queuedWriteIntentCount.value || failedWriteIntents.value.length || appLoading.value
))
const canInstallApp = computed(() => Boolean(
	canWriteBucket.value && localHead.value && !root.value && !bucketHead.value?.root &&
	!currentPath.value && !appMode.value && !appLocked.value &&
	!folderCreateOpen.value && !dropActive.value && !choosingFiles.value
))
const appWritable = computed(() => canWriteBucket.value && localHead.value?.root === root.value)
const localTarget = computed(() => Boolean(
	root.value && !currentPath.value && !previewView.value && !appMode.value && !appLocked.value &&
	proofView.value?.verification?.valid && proofView.value?.verification?.payloadBound &&
	entries.value.length === 1 && entries.value[0].name === 'data' && entries.value[0].kind === 'dir'
))
const previewNeedsData = computed(() => appSession.value?.source === 'local' && !appSession.value.root &&
	Object.keys(appSession.value.pkg.initial).length > 0)
const sessionWritable = computed(() => Boolean(appWritable.value && appSession.value &&
	(appSession.value.source !== 'local' || (localEditing.value && !previewNeedsData.value)) &&
	(appSession.value.source !== 'embedded' || appSession.value.pkg.manifest.permissions.includes('data.write'))))
const appBusy = computed(() => appLocked.value || root.value !== appSession.value?.root ||
	(Boolean(root.value) && !proofView.value?.verification?.valid) || Boolean(appInstaller.value))
const appStatus = computed(() => {
	if (writeActivityPending.value) return 'Saving…'
	if (appLoading.value) return 'Verifying…'
	return ''
})

watch([root, currentPath, previewView, proofView, bucketID, apiKey, localBuild, showFiles], async (_values, _old, onCleanup) => {
	appLoading.value = false
	const local = localBuild.value
	if (local && !bucketScopeIsCurrent(local.scope)) {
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
	if (proof?.kind !== 'dir' || proof.path !== '' || !proof.verification?.valid || !proof.verification.payloadBound) return
	if (!local && !hasAppLayout(entries.value)) {
		if (root.value === bucketHead.value?.root) appBuckets.delete(bucketID.value)
		appSession.value = null
		return
	}
	const snapshot = captureWorkspaceSnapshot('')
	const controller = new AbortController()
	onCleanup(() => controller.abort())
	function checkSelection() {
		controller.signal.throwIfAborted()
		if (!workspaceSnapshotMatches(snapshot)) throw new DOMException('Bucket changed', 'AbortError')
	}
	async function verified(path, directory) {
		checkSelection()
		const { baseURL, root, bucketID, apiKey, layout } = snapshot
		const payload = await withDaemonTimeout('read application', signal =>
			(directory ? readDirectory : readContentBlob)({
				baseURL, root, bucketID, apiKey, layout, path, contentCache: verifiedContentCache,
				signal: AbortSignal.any([signal, controller.signal])
			}))
		checkSelection()
		const result = await verifyContentAndMark(path, payload, snapshot)
		checkSelection()
		if (!result?.valid || !result.payloadBound) throw new Error('Unverified application content')
		return directory ? payload.entries.map(e => ({ name: e.name, kind: e.type })) : payload.bytes
	}
	appLoading.value = true
	try {
		const app = await readApplication({
			entries: entries.value, signal: controller.signal, local,
			readFile: path => verified(path, false), readDirectory: path => verified(path, true)
		})
		checkSelection()
		appSession.value = app && { ...app, root: snapshot.root, approved: Boolean(local) || approvals.has(snapshot.scope, approvalIdentity(app)) }
		if (!local && snapshot.root === bucketHead.value?.root) {
			if (app) appBuckets.set(snapshot.bucketID, app.pkg.manifest.name)
			else appBuckets.delete(snapshot.bucketID)
		}
	} catch (err) {
		if (!controller.signal.aborted && workspaceSnapshotMatches(snapshot)) {
			appSession.value = null
			if (local) clearPreviewSession()
			error.value = 'Could not open application. ' + err.message
		}
	} finally {
		if (!controller.signal.aborted) appLoading.value = false
	}
})

function trustApp() {
	if (appBusy.value || !appSession.value) return
	approvals.grant(currentBucketScope(), approvalIdentity(appSession.value))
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
	if (current && (current.source !== 'store' || release.pkg.manifest.id !== current.pkg.manifest.id ||
		release.pkg.manifest.dataVersion !== current.pkg.manifest.dataVersion)) return
	if (!current && !canInstallApp.value && !localTarget.value) return
	localEditing.value = false
	localBuild.value = { ...release, scope: currentBucketScope(), boundRoot: current?.release }
}

function enablePreviewEdits() {
	if (!appWritable.value || appBusy.value || appSession.value?.source !== 'local') return
	localEditing.value = window.confirm('Allow this local build to change data in “' + selectedBucket.value.name +
		'”? Changes will sync to other devices. Closing the preview does not undo them.')
}

async function initializePreview() {
	const current = appSession.value
	if (!localEditing.value || !previewNeedsData.value || !appWritable.value || appBusy.value || root.value ||
		bucketPickerOpen.value || accountPanel.value || currentPath.value || previewView.value) return
	const changes = Object.entries(current.pkg.initial).map(([path, value]) => ({ path, value }))
	if (!changes.length) return
	try {
		await writeApp({ message: { type: 'commit', id: newWriteID(), root: '', changes } })
	} catch (err) { error.value = err.message }
}

function openAppInstaller() {
	if (!canInstallApp.value && !localTarget.value && (appSession.value?.source !== 'store' ||
		appBusy.value || !appWritable.value || appEditing.value)) return
	appChoice.value = null
	appInstaller.value = { current: appSession.value, localOnly: localTarget.value, snapshot: captureWorkspaceSnapshot('') }
}

async function confirmInstall() {
	const target = appInstaller.value
	const release = appChoice.value
	if (!target || !release || appLocked.value) return
	appInstaller.value = null
	appChoice.value = null
	if (!workspaceSnapshotMatches(target.snapshot) || target.current !== appSession.value) {
		error.value = 'The Bucket changed. Select the package again.'
		return
	}
	if (release.source === 'local') startPreview(release)
	else if (!target.localOnly) await installApp(release)
}

async function installApp(release) {
	if (appSession.value ? (!appWritable.value || appBusy.value || appEditing.value) : !canInstallApp.value) {
		error.value = 'This Bucket is not ready for app installation.'
		return
	}
	try {
		await writeApp({ release })
	} catch (err) {
		error.value = 'Could not install app. ' + err.message
	}
}

async function commitApp(message, source) {
	if (!source?.approved || source !== appSession.value || !sessionWritable.value || appBusy.value ||
		bucketPickerOpen.value || accountPanel.value || currentPath.value || previewView.value) {
		throw new Error('The application is not writable.')
	}
	await writeApp({ message })
}

async function writeApp({ release, message }) {
	const epoch = workspaceEpoch
	appInstalling.value = Boolean(release)
	writeIngressPendingCount.value++
	error.value = ''
	dismissUploadSuccessToast()
	try {
		const context = captureUploadContext()
		if (context.path || context.root !== (appSession.value?.root ?? '')) throw new Error('Refresh this Bucket before editing.')
		const current = appSession.value
		let verified
		let migration
		if (release) {
			verified = await checkInstall(release)
			if (epoch !== workspaceEpoch || current !== appSession.value || root.value !== context.root) {
				throw new Error('Bucket changed before installation.')
			}
			if (current) migration = await prepareMigration(current, verified)
		}
		const { files, deletions } = release
			? installation(verified, current, migration)
			: dataChanges(current, message)
		if (migration) {
			if (epoch !== workspaceEpoch || current !== appSession.value || root.value !== context.root) {
				throw new Error('Bucket changed during migration.')
			}
			const size = files.reduce((sum, item) => sum + item.file.size, 0)
			const paths = migration.changes.slice(0, 8).map(item => (item.delete ? 'Delete ' : 'Write ') + item.path)
			if (!window.confirm([
				'Apply ' + verified.pkg.manifest.name + ' ' + verified.pkg.manifest.version + ' and upgrade your data?',
				'Previous Bucket Root ' + context.root,
				(files.length - 1) + ' records written, ' + deletions.length + ' deleted. Upload ' + size + ' bytes including the binding.',
				...paths, migration.changes.length > 8 ? '…' : '',
				'Older releases may no longer open this data. Cancel to keep the current version.'
			].filter(Boolean).join('\n'))) return
			await checkInstall(verified)
		}
		await requireSession('write', context.scope)
		if (epoch !== workspaceEpoch || context.root !== root.value || (release && current !== appSession.value)) throw new Error('Bucket changed')
		if (release) approvals.grant(context.scope, approvalIdentity(release))
		await uploadWriteIntents({ ...context, atomic: true }, files, deletions)
		if (release) await writeIntentDrainPromise
	} catch (err) {
		if (epoch === workspaceEpoch && !release) error.value = 'Could not save app data. ' + err.message
		throw err
	} finally {
		if (epoch === workspaceEpoch) {
			appInstalling.value = false
			writeIngressPendingCount.value--
			writeIngressStatus.value = ''
		}
	}
}

const bucketCapacityOptions = computed(() => {
	const accountQuota = Number(account.value?.quota_bytes || 0)
	const presets = [
		10 * 1024 ** 2,
		100 * 1024 ** 2,
		1024 ** 3,
		10 * 1024 ** 3,
		100 * 1024 ** 3,
		1024 ** 4
	]
	return [...new Set([...presets.filter((value) => value <= accountQuota), accountQuota].filter(Boolean))]
		.sort((left, right) => left - right)
})
const isAdmin = computed(
  () => sessionAuthenticated.value && account.value?.system_role === 'admin'
)
const canUsePasskeys = computed(() => passkeysAvailable())
const identityLabel = computed(() => {
	if (account.value) return account.value.display_name || account.value.username
	if (!identity.value) return ''
	const principal = identity.value.principal_id
	const tenant = identity.value.tenant_id
	return principal === tenant ? principal : `${principal} · ${tenant}`
})
const accountInitial = computed(() => {
  const label = account.value?.display_name || account.value?.username || identityLabel.value || 'M'
  return label.slice(0, 1).toUpperCase()
})
const availableTiers = computed(() => {
  const configured = adminOverview.value?.tiers || adminOverview.value?.by_tier
  if (configured && typeof configured === 'object' && !Array.isArray(configured)) {
    const values = Object.keys(configured).filter(Boolean)
    if (values.length) return values
  }
  if (Array.isArray(configured)) {
    const values = configured
      .map((tier) => (typeof tier === 'string' ? tier : tier?.id || tier?.name))
      .map((tier) => String(tier || '').trim())
      .filter(Boolean)
    if (values.length) return values
  }
  return ['free_10mb', 'standard_10gb', 'pro_1tb']
})
const currentLabel = computed(() => (currentPath.value ? `/${currentPath.value}` : '/'))
const proofText = computed(() =>
  proofView.value?.authentication ? JSON.stringify(proofView.value.authentication, null, 2) : ''
)
const treeIndentBasePx = 12
const treeIndentStepPx = 18

const displayPath = computed(() =>
  previewView.value && preview.value?.path ? preview.value.path : currentPath.value
)

const breadcrumbs = computed(() => {
  const crumbs = [{ label: 'All files', path: '' }]
  const segments = displayPath.value ? displayPath.value.split('/').filter(Boolean) : []
  let cursor = ''
  for (const segment of segments) {
    cursor = joinMaltPath(cursor, segment)
    crumbs.push({ label: segment, path: cursor })
  }
  return crumbs
})

const treeRows = computed(() => buildTreeRows(directoryCache.value[''] || [], 0))

const previewTabs = computed(() => {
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

const codeLines = computed(() => {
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

const canCopyPreviewContent = computed(() => typeof preview.value?.body === 'string')

const uploadText = computed(() => {
  if (!uploadResult.value) {
    return ''
  }
  return uploadResult.value.files
    .map((item, index) => `${index + 1}. ${item.path} -> ${item.newRoot}`)
    .join('\n')
})

onMounted(() => {
	componentActive = true
  document.body.classList.add('malt-app-page')
  document.title = 'MALT Console'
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
	void restoreCookieSession(authProbeTimeoutMs, ++accountAccessGeneration)
})

onUnmounted(() => {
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
  window.clearTimeout(dragResetTimer)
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
	if (
		!componentActive ||
		typeof window === 'undefined' ||
		typeof document === 'undefined'
	) {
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
	accountAccessGeneration += 1
}

function accountAccessIsCurrent(generation) {
	return componentActive && generation === accountAccessGeneration
}

function cancelBucketSelection() {
	bucketSelectionGeneration += 1
}

function bucketSelectionIsCurrent(generation) {
	return componentActive && generation === bucketSelectionGeneration
}

function abortActiveDaemonRequests() {
	for (const controller of activeDaemonControllers) {
		controller.abort()
	}
	activeDaemonControllers.clear()
}

function invalidateComponentAsyncWork() {
	componentActive = false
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

async function restoreCookieSession(
	timeoutMs = daemonRequestTimeoutMs,
	generation = accountAccessGeneration,
	expectedAccount = null
) {
	let accountConfirmed = false
  try {
    baseURL.value = browserGatewayBaseURL()
    const user = await withDaemonTimeout(
      'restore account session',
      (signal) => fetchAccountProfile({ baseURL: baseURL.value, signal }),
      timeoutMs
    )
		accountConfirmed = true
		if (!accountAccessIsCurrent(generation)) return
		if (
			expectedAccount &&
			(
				expectedAccount.tenant_id !== user.tenant_id ||
				expectedAccount.principal_id !== user.principal_id
			)
		) {
			throw new SessionIntegrityError(
				'Gateway cookie session changed identity; sign in again'
			)
		}
    await establishAccountSession(
			user,
			timeoutMs,
			() => accountAccessIsCurrent(generation)
		)
  } catch (err) {
    if (!accountAccessIsCurrent(generation)) return
    clearAuthentication({ preserveAuthDrafts: true })
    resetBucketWorkspace()
    bucketPickerOpen.value = false
    if (accountConfirmed) {
      error.value = err instanceof Error ? err.message : String(err)
    }
  }
}

function accountSessionMustFailClosed(err) {
	return (
		err instanceof SessionIntegrityError ||
		err instanceof GatewayIdentityError ||
		(err instanceof GatewayAPIError && err.status === 401)
	)
}

async function retryConfirmedAccountSession(expectedAccount) {
	const generation = ++accountAccessGeneration
	await restoreCookieSession(authProbeTimeoutMs, generation, expectedAccount)
}

function recoverAccountAccessAfterFailure(generation, err, confirmedAccount) {
	if (!accountAccessIsCurrent(generation)) return
	clearAuthentication({ preserveAuthDrafts: true })
	resetBucketWorkspace()
	bucketPickerOpen.value = false
	error.value = err instanceof Error ? err.message : String(err)
	busy.value = false
	if (confirmedAccount && !accountSessionMustFailClosed(err)) {
		void retryConfirmedAccountSession(confirmedAccount)
	}
}

async function submitAccountLogin() {
	if (logoutPending.value || busy.value) return
  const login = loginInput.value.trim()
  const password = passwordInput.value
  if (!login || !password) {
    error.value = 'Email or username and password are required'
    return
  }
	const generation = ++accountAccessGeneration
	let confirmedAccount = null
  error.value = ''
  busy.value = true
  try {
    baseURL.value = selectedGatewayBaseURL()
    const session = await withDaemonTimeout('sign in', (signal) =>
      loginAccount({ baseURL: baseURL.value, login, password, signal })
    )
		if (!accountAccessIsCurrent(generation)) return
		confirmedAccount = session.user
    loginInput.value = ''
    passwordInput.value = ''
    await establishAccountSession(
			session.user,
			daemonRequestTimeoutMs,
			() => accountAccessIsCurrent(generation)
		)
  } catch (err) {
		recoverAccountAccessAfterFailure(generation, err, confirmedAccount)
  } finally {
		if (accountAccessIsCurrent(generation)) {
			busy.value = false
		}
  }
}

async function submitPasskeyLogin() {
	if (logoutPending.value || busy.value) return
	const generation = ++accountAccessGeneration
	let confirmedAccount = null
  error.value = ''
  busy.value = true
  try {
    baseURL.value = selectedGatewayBaseURL()
    const session = await withDaemonTimeout('sign in with passkey', (signal) =>
      loginWithPasskey({ baseURL: baseURL.value, signal })
    )
		if (!accountAccessIsCurrent(generation)) return
		confirmedAccount = session.user
    await establishAccountSession(
			session.user,
			daemonRequestTimeoutMs,
			() => accountAccessIsCurrent(generation)
		)
  } catch (err) {
		recoverAccountAccessAfterFailure(generation, err, confirmedAccount)
  } finally {
		if (accountAccessIsCurrent(generation)) {
			busy.value = false
		}
  }
}

async function submitRegistration() {
	if (logoutPending.value || busy.value) return
  const email = registrationEmail.value.trim()
  const username = registrationUsername.value.trim()
  const password = registrationPassword.value
  if (!email || !username || !password) {
    error.value = 'Email, username, and password are required'
    return
  }
	const generation = ++accountAccessGeneration
	let confirmedAccount = null
  error.value = ''
  busy.value = true
  try {
    baseURL.value = selectedGatewayBaseURL()
    const session = await withDaemonTimeout('register account', (signal) =>
      registerAccount({
        baseURL: baseURL.value,
        email,
        username,
        displayName: registrationDisplayName.value,
        password,
        signal
      })
    )
		if (!accountAccessIsCurrent(generation)) return
		confirmedAccount = session.user
    registrationEmail.value = ''
    registrationUsername.value = ''
    registrationDisplayName.value = ''
    registrationPassword.value = ''
    await establishAccountSession(
			session.user,
			daemonRequestTimeoutMs,
			() => accountAccessIsCurrent(generation)
		)
  } catch (err) {
		recoverAccountAccessAfterFailure(generation, err, confirmedAccount)
  } finally {
		if (accountAccessIsCurrent(generation)) {
			busy.value = false
		}
  }
}

async function establishAccountSession(
	user,
	timeoutMs = daemonRequestTimeoutMs,
	isCurrent = () => componentActive
) {
	if (!isCurrent()) return
	const requestedRoute = currentAppRouteState()
	cancelBucketSelection()
  apiKey.value = ''
  buckets.value = []
  resetBucketWorkspace()

  let nextIdentity
  let nextBuckets
  [nextIdentity, nextBuckets] = await withDaemonTimeout(
    'load account',
    (signal) =>
      Promise.all([
        fetchGatewayIdentity({ baseURL: baseURL.value, apiKey: '', signal }),
        fetchBuckets({ baseURL: baseURL.value, apiKey: '', signal })
      ]),
    timeoutMs
  )
  if (!isCurrent()) return
  assertSessionAccount(nextIdentity, user, nextBuckets)
  error.value = ''
  sessionAuthenticated.value = true
  identity.value = nextIdentity
  account.value = user
  profileDraft.value = {
    display_name: user.display_name,
    email: user.email
  }
  activeProfile.value = `${nextIdentity.tenant_id}/${nextIdentity.principal_id}`
  buckets.value = nextBuckets
  providerChoice.value = storedChoice()
	const requestedBucket = nextBuckets.find(
		(bucket) => bucket.id === requestedRoute?.bucketID && bucketCanOpen(bucket)
	)
	if (requestedBucket) {
		try {
			await openBucketWorkspace(requestedBucket, requestedRoute.path, { syncURL: false })
		} catch (err) {
			if (!isCurrent()) return
			if (accountSessionMustFailClosed(err)) throw err
			resetBucketWorkspace()
			bucketPickerOpen.value = true
			error.value = err instanceof Error ? err.message : String(err)
			syncBrowserLocation('replace')
			return
		}
		if (!isCurrent()) return
		syncBrowserLocation('replace', requestedRoute.path)
		return
	}
  bucketPickerOpen.value = true
  bucketStatus.value = requestedRoute?.bucketID
		? 'The Bucket in this URL is not available to the current account.'
		: bucketListStatus(nextBuckets)
  syncBrowserLocation('replace')
}

function bucketListStatus(values) {
	return values.length
		? 'Choose a Bucket to open its current main root.'
		: 'This account does not have access to any Buckets.'
}

class SessionIntegrityError extends Error {}

function assertSessionAccount(nextIdentity, nextAccount, nextBuckets) {
  if (nextBuckets.some((bucket) => bucket.tenant_id !== nextIdentity.tenant_id)) {
    throw new SessionIntegrityError('Gateway returned a Bucket for a different tenant')
  }
  if (
    nextAccount.tenant_id !== nextIdentity.tenant_id ||
    nextAccount.principal_id !== nextIdentity.principal_id
  ) {
    throw new SessionIntegrityError('Gateway returned an account for a different identity')
  }
  if (nextIdentity.auth_method !== 'session') {
    throw new SessionIntegrityError('Gateway did not establish a cookie session')
  }
}

function verifierAbortError() {
	return new DOMException('local verifier request was cancelled', 'AbortError')
}

async function guardConsoleAssetStart() {
	if (!componentActive) throw verifierAbortError()
	await ensureCurrentConsoleRelease()
	if (!componentActive) throw verifierAbortError()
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

function setWriterBackendState(status = {}) {
	const backend = status.backend
	if (!['kzg', 'ipa'].includes(backend)) return
	writerReadyState.value = { ...writerReadyState.value, [backend]: status }
	if (['idle', 'failed', 'terminated'].includes(status.state)) {
		writerBackendReadyPromises.delete(backend)
	}
	if (['failed', 'terminated'].includes(status.state) && writerSessionBinding?.backend === backend) {
		invalidateBrowserWriterSession(writerSessionBinding)
	}
}

function reportWriterRootStateTiming(phase = {}) {
	if (['fetching-root-state', 'restoring-root-state'].includes(phase.phase)) {
		globalThis.console?.info?.('[malt-writer] candidate loading', {
			backend: phase.backend,
			root: String(phase.root || writerSessionReadyState.value.root || ''),
			source: phase.phase === 'restoring-root-state' ? 'authenticated-snapshot' : 'gateway-candidate'
		})
		return
	}
	if (phase.phase !== 'root-state-ready' || !phase.timing) return
	const detail = Object.freeze({
		backend: phase.backend,
		root: String(phase.root || writerSessionReadyState.value.root || ''),
		source: String(phase.source || 'gateway-candidate'),
		bytes: Number(phase.bytes || 0),
		objects: Number(phase.objects || 0),
		entries: Number(phase.entries || 0),
		fetchMs: Number(phase.timing.fetchMs || 0),
		decodeMs: Number(phase.timing.decodeMs || 0),
		writerLoadMs: Number(phase.timing.writerLoadMs || 0),
		cacheReadMs: Number(phase.timing.cacheReadMs || 0),
		writerRestoreMs: Number(phase.timing.writerRestoreMs || 0),
		snapshotBytes: Number(phase.snapshotBytes || 0),
		cacheHit: Boolean(phase.timing.cacheHit),
		totalMs: Number(phase.timing.totalMs || 0)
	})
	globalThis.console?.info?.('[malt-writer] candidate ready', detail)
	try {
		const end = globalThis.performance?.now?.()
		if (Number.isFinite(end) && typeof globalThis.performance?.measure === 'function') {
			globalThis.performance.measure('malt.writer.root-state', {
				start: Math.max(0, end - detail.totalMs),
				end,
				detail
			})
		}
	} catch {
		// PerformanceMeasure detail is diagnostic-only and browser-dependent.
	}
}

function reportWriterTransactionTiming(phase = {}) {
	if (!['write-paths-ready', 'root-plan-ready', 'root-computed'].includes(phase.phase) || !phase.timing) return
	const label = phase.phase === 'write-paths-ready'
		? 'affected write paths ready'
		: phase.phase === 'root-plan-ready'
			? 'root transaction planned'
			: 'root transaction computed'
	const detail = Object.freeze({
		backend: String(phase.backend || ''),
		directories: Number(phase.timing.directories || 0),
		entries: Number(phase.timing.entries || 0),
		transitions: Number(phase.transitions || 0),
		arcCount: Number(phase.arcCount || 0),
		...phase.timing,
		...(phase.writerTiming ? { writerTiming: phase.writerTiming } : {})
	})
	globalThis.console?.info?.(`[malt-writer] ${label}`, detail)
	try {
		const duration = Number(phase.timing.totalMs ?? phase.timing.planMs ?? 0)
		const end = globalThis.performance?.now?.()
		if (Number.isFinite(duration) && Number.isFinite(end) && typeof globalThis.performance?.measure === 'function') {
			globalThis.performance.measure(`malt.writer.${phase.phase}`, {
				start: Math.max(0, end - duration),
				end,
				detail
			})
		}
	} catch {
		// PerformanceMeasure detail is diagnostic-only and browser-dependent.
	}
}

function writerSessionAbortError(message = 'browser writer session was invalidated') {
	return new DOMException(message, 'AbortError')
}

function freezeBrowserWriterSessionTarget(target) {
	const identity = {
		profile: target.profile,
		baseURL: target.baseURL,
		bucketID: target.bucketID,
		layout: target.layout,
		root: target.root,
		backend: target.backend,
		apiKey: target.apiKey,
		writerRelease: target.writerRelease,
		consoleRelease: target.consoleRelease,
		ipaPreference: target.ipaPreference,
		headRoot: String(target.headRoot || ''),
		headCommitID: String(target.headCommitID || ''),
		headRevision: Number(target.headRevision || 0)
	}
	return Object.freeze({ ...identity, key: JSON.stringify(identity) })
}

function browserWriterSessionTarget(uploadContext = null) {
	if (!signedIn.value || !canWriteBucket.value || !selectedBucket.value) return null
	const selectedRoot = String(uploadContext?.root ?? root.value).trim()
	const selectedScope = uploadContext?.scope || currentBucketScope()
	try {
		assertBucketScope({ scope: selectedScope }, currentBucketScope())
		assertBucketScope({ scope: bucketHeadScope.value }, selectedScope)
	} catch {
		return null
	}
	const observed = uploadContext?.base ?? localHead.value
	if (!observed || bucketHead.value?.bucket_id !== selectedScope.bucketID ||
		String(observed.root || '').trim() !== selectedRoot) return null
	if (uploadContext?.base) {
		try {
			assertBucketScope(uploadContext.base, selectedScope)
		} catch {
			return null
		}
	}
	let backend
	try {
		backend = writerBackendForRoot(selectedRoot)
	} catch {
		return null
	}
	if (!backend) return null
	const target = {
		profile: activeProfile.value,
		baseURL: selectedScope.baseURL,
		bucketID: selectedScope.bucketID,
		layout: selectedBucket.value.layout,
		root: selectedRoot,
		backend,
		apiKey: apiKey.value,
		writerRelease: writerAssetVersion,
		consoleRelease: consoleBuildVersion,
		ipaPreference: ipaWriterPreference.value,
		headRoot: selectedRoot,
		headCommitID: String(observed.commit_id || ''),
		headRevision: Number(observed.revision || 0)
	}
	return freezeBrowserWriterSessionTarget(target)
}

function browserWriterSnapshotIdentity(target, root = target?.root) {
	if (!target) throw new Error('browser writer snapshot target is unavailable')
	return Object.freeze({
		profile: target.profile,
		baseURL: target.baseURL,
		bucketID: target.bucketID,
		layout: target.layout,
		root: String(root || '').trim(),
		backend: target.backend,
		writerRelease: target.writerRelease || 'development',
		consoleRelease: target.consoleRelease || 'development',
		ipaPreference: target.ipaPreference || ''
	})
}

async function persistBrowserWriterSnapshot(binding) {
	if (!writerSnapshotCache.available || !binding || !writerSessionStillCurrent(binding)) return false
	const expectedRoot = String(binding.session.root || '').trim()
	if (!expectedRoot || String(binding.target.root || '').trim() !== expectedRoot) return false
	const identity = browserWriterSnapshotIdentity(binding.target, expectedRoot)
	let secret
	try {
		secret = writerSnapshotCache.createSecret()
		const snapshot = await snapshotUnixFSWriterSession({
			writer: binding.runtime,
			writerSession: binding.session,
			secret
		})
		if (
			!writerSessionStillCurrent(binding) ||
			String(binding.session.root || '').trim() !== expectedRoot ||
			String(binding.target.root || '').trim() !== expectedRoot
		) return false
		await writerSnapshotCache.write(identity, { secret, snapshot })
		globalThis.console?.info?.('[malt-writer] authenticated snapshot stored', {
			backend: binding.backend,
			root: expectedRoot,
			bytes: new TextEncoder().encode(snapshot).byteLength
		})
		return true
	} catch (error) {
		globalThis.console?.warn?.('[malt-writer] authenticated snapshot was not stored', {
			backend: binding.backend,
			root: expectedRoot,
			error: error instanceof Error ? error.message : String(error)
		})
		return false
	} finally {
		secret?.fill?.(0)
	}
}

function retireBrowserWriterSession(binding) {
	if (!binding || binding.retiring) return binding?.retirement || writerSessionRetirement
	binding.retiring = true
	binding.controller.abort(writerSessionAbortError())
	const previousRetirement = writerSessionRetirement
	const retirement = (async () => {
		await Promise.allSettled([previousRetirement, binding.promise])
		try {
			if (binding.session.backend) {
				await binding.runtime?.closeAuthentication?.(binding.backend)
			}
		} catch {
			// A fatal or terminated Worker has already released its private session.
		}
	})()
	binding.retirement = retirement
	writerSessionRetirement = retirement.catch(() => {})
	return retirement
}

function invalidateBrowserWriterSession(expectedBinding = null) {
	if (expectedBinding && writerSessionBinding !== expectedBinding) return writerSessionRetirement
	writerSessionGeneration += 1
	const binding = writerSessionBinding
	writerSessionBinding = null
	writerSessionReadyState.value = { state: 'idle', phase: '', root: '', timing: null }
	return retireBrowserWriterSession(binding)
}

function writerSessionStillCurrent(binding) {
	return (
		componentActive &&
		writerSessionBinding === binding &&
		binding.generation === writerSessionGeneration &&
		writerRuntime === binding.runtime
	)
}

function waitForWriterSessionWithSignal(promise, signal) {
	if (!signal) return promise
	if (signal.aborted) return Promise.reject(signal.reason || writerSessionAbortError())
	return new Promise((resolve, reject) => {
		const onAbort = () => {
			cleanup()
			reject(signal.reason || writerSessionAbortError())
		}
		const cleanup = () => signal.removeEventListener('abort', onAbort)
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

async function ensureBrowserWriterSession(uploadContext = null, { signal, onPhase } = {}) {
	const target = browserWriterSessionTarget(uploadContext)
	if (!target) {
		throw new Error('selected root is not the current observed Bucket head; writer state was not reused')
	}
	const runtime = await ensureBrowserWriterBackend(target.backend, { announce: Boolean(onPhase) })
	const matchesTarget = (candidate) =>
		Boolean(candidate && candidate.target.key === target.key && candidate.runtime === runtime)
	let binding = writerSessionBinding
	if (binding?.updating) {
		// A cancelled follow can finish after an edit starts. Wait for the
		// Worker to settle, then reuse or rebuild the captured edit base.
		await waitForWriterSessionWithSignal(binding.promise, signal)
		if (browserWriterSessionTarget(uploadContext)?.key !== target.key) throw writerSessionAbortError()
		binding = writerSessionBinding
	}
	if (!matchesTarget(binding)) {
		if (binding) invalidateBrowserWriterSession(binding)
		await writerSessionRetirement
		const currentTarget = browserWriterSessionTarget(uploadContext)
		if (!currentTarget || currentTarget.key !== target.key || writerRuntime !== runtime) {
			throw writerSessionAbortError()
		}
		// Several reactive changes can request the same session while an old one is
		// retiring. Reuse the first replacement instead of issuing concurrent load
		// calls against the single stateful writer Worker.
		binding = writerSessionBinding
		if (binding && !matchesTarget(binding)) throw writerSessionAbortError()
	}
	if (!binding) {
		const generation = ++writerSessionGeneration
		binding = {
			generation,
			target,
			backend: target.backend,
			runtime,
			session: {},
			controller: new AbortController(),
			listeners: new Set(),
			lastPhase: null,
			snapshotRestored: false,
			ready: false,
			failure: null,
			promise: null,
			retiring: false
		}
		writerSessionBinding = binding
		writerSessionReadyState.value = {
			state: target.root ? 'loading' : 'ready',
			phase: '',
			root: target.root,
			timing: null
		}
		binding.promise = (async () => {
			const handlePhase = (phase) => {
				binding.lastPhase = phase
				reportWriterRootStateTiming(phase)
				if (writerSessionStillCurrent(binding)) {
					writerSessionReadyState.value = {
						state: 'loading',
						phase: phase.phase,
						root: target.root,
						timing: phase.timing || null
					}
				}
				for (const listener of binding.listeners) listener(phase)
			}
			let restored = false
			if (target.root && writerSnapshotCache.available) {
				const cacheStartedAt = globalThis.performance?.now?.() ?? Date.now()
				let cached = null
				try {
					cached = await writerSnapshotCache.read(browserWriterSnapshotIdentity(target))
				} catch (error) {
					globalThis.console?.warn?.('[malt-writer] authenticated snapshot cache read failed', {
						backend: target.backend,
						root: target.root,
						error: error instanceof Error ? error.message : String(error)
					})
				}
				if (binding.controller.signal.aborted) {
					throw binding.controller.signal.reason || writerSessionAbortError()
				}
				const cacheReadMs = Math.max(
					0,
					(globalThis.performance?.now?.() ?? Date.now()) - cacheStartedAt
				)
				if (cached) {
					try {
						await restoreUnixFSWriterSession({
							lazy: true, root: target.root,
							layout: target.layout,
							writer: runtime,
							writerSession: binding.session,
							snapshot: cached.snapshot,
							secret: cached.secret,
							candidateURL: (selectedRoot) => buildBucketURL(
								target.baseURL,
								target.bucketID,
								['authentication', 'updates', selectedRoot]
							).toString(),
							cacheReadMs,
							onPhase: handlePhase
						})
						restored = true
						binding.snapshotRestored = true
						globalThis.console?.info?.('[malt-writer] authenticated snapshot restored', {
							backend: target.backend,
							root: target.root,
							cacheReadMs,
							writerRestoreMs: Number(binding.session.timing?.writerRestoreMs || 0),
							totalMs: Number(binding.session.timing?.totalMs || 0)
						})
					} catch (error) {
						await writerSnapshotCache.remove(browserWriterSnapshotIdentity(target)).catch(() => {})
						globalThis.console?.warn?.('[malt-writer] authenticated snapshot rejected; fetching candidates', {
							backend: target.backend,
							root: target.root,
							error: error instanceof Error ? error.message : String(error)
						})
					} finally {
						cached.secret.fill(0)
					}
				}
			}
			if (target.root && !restored) {
				await preloadUnixFSWriterSession({
					baseURL: target.baseURL,
					lazy: true, root: target.root,
					bucketID: target.bucketID,
					apiKey: target.apiKey,
					writer: runtime,
					writerSession: binding.session,
					layout: target.layout,
					signal: binding.controller.signal,
					onPhase: handlePhase
				})
			}
			if (!writerSessionStillCurrent(binding)) throw writerSessionAbortError()
			binding.ready = true
			writerSessionReadyState.value = {
				state: 'ready',
				phase: '',
				root: target.root,
				timing: binding.lastPhase?.timing || binding.session.timing || null
			}
			if (!binding.snapshotRestored) void persistBrowserWriterSnapshot(binding)
			return binding.session
		})().catch((err) => {
			binding.failure = err
			if (writerSessionStillCurrent(binding)) {
				writerSessionReadyState.value = {
					state: 'failed',
					phase: binding.lastPhase?.phase || '',
					root: target.root,
					timing: binding.lastPhase?.timing || null
				}
			}
			throw err
		})
	}
	if (onPhase) {
		binding.listeners.add(onPhase)
		if (!binding.ready && binding.lastPhase) onPhase(binding.lastPhase)
	}
	try {
		await waitForWriterSessionWithSignal(binding.promise, signal)
	} catch (err) {
		if (binding.failure) invalidateBrowserWriterSession(binding)
		throw err
	} finally {
		if (onPhase) binding.listeners.delete(onPhase)
	}
	if (!writerSessionStillCurrent(binding) || binding.target.key !== target.key) {
		throw writerSessionAbortError()
	}
	return { writer: runtime, writerSession: binding.session, binding }
}

function advanceBrowserWriterSession(binding, uploadContext, nextRoot) {
	if (!binding || writerSessionBinding !== binding) return false
	const selectedRoot = String(nextRoot || '').trim()
	if (
		binding.target.root !== String(uploadContext?.root || '').trim() ||
		String(binding.session.root || '').trim() !== selectedRoot
	) {
		invalidateBrowserWriterSession(binding)
		return false
	}
	let backend
	try {
		backend = writerBackendForRoot(selectedRoot)
	} catch {
		backend = ''
	}
	if (!backend || backend !== binding.backend) {
		invalidateBrowserWriterSession(binding)
		return false
	}
	binding.target = freezeBrowserWriterSessionTarget({ ...binding.target, root: selectedRoot })
	writerSessionReadyState.value = {
		state: 'ready',
		phase: '',
		root: selectedRoot,
		timing: binding.session.timing || writerSessionReadyState.value.timing || null
	}
	return true
}

function acceptBrowserWriterSessionHead(binding, uploadContext, pushed) {
	if (!binding || writerSessionBinding !== binding) return false
	const observed = pushed?.observedHead
	const sessionRoot = String(binding.session.root || '').trim()
	const base = uploadContext?.base
	if (
		!['fast_forward', 'merged'].includes(pushed?.status) ||
		!observed ||
		observed.bucket_id !== binding.target.bucketID ||
		String(observed.root || '').trim() !== sessionRoot ||
		binding.target.root !== sessionRoot ||
		!String(observed.commit_id || '').trim() ||
		!Number.isSafeInteger(Number(observed.revision)) ||
		Number(observed.revision) <= 0 ||
		binding.target.headRoot !== String(base?.root || '').trim() ||
		binding.target.headCommitID !== String(base?.commit_id || '') ||
		binding.target.headRevision !== Number(base?.revision || 0)
	) {
		invalidateBrowserWriterSession(binding)
		return false
	}
	binding.target = freezeBrowserWriterSessionTarget({
		...binding.target,
		root: sessionRoot,
		headRoot: sessionRoot,
		headCommitID: observed.commit_id,
		headRevision: observed.revision
	})
	writerSessionReadyState.value = {
		state: 'ready',
		phase: '',
		root: sessionRoot,
		timing: binding.session.timing || writerSessionReadyState.value.timing || null
	}
	binding.snapshotRestored = false
	void persistBrowserWriterSnapshot(binding)
	return true
}

function confirmBrowserWriterSession(expectedBinding = null) {
	const target = browserWriterSessionTarget()
	const binding = writerSessionBinding
	if (
		binding &&
		(!target || binding.target.key !== target.key || String(binding.session.root || '') !== target.root)
	) {
		invalidateBrowserWriterSession(binding)
	}
	return Boolean(
		writerSessionBinding &&
		(!expectedBinding || writerSessionBinding === expectedBinding)
	)
}

function reconcileBrowserWriterSession(expectedBinding = null) {
	if (writeOperationPending.value) return
	confirmBrowserWriterSession(expectedBinding)
	const target = browserWriterSessionTarget()
	if (expectedBinding && writerSessionBinding !== expectedBinding) return
	if (target && !writerSessionBinding) scheduleSelectedWriterSessionWarmup()
}

function recheckConsoleReleaseAfterAssetFailure(err) {
	if (
		!componentActive ||
		err?.name === 'AbortError' ||
		err?.code === consoleReleaseChangedCode
	) {
		return
	}
	if (err && typeof err === 'object') {
		if (writerReleaseRecheckedErrors.has(err)) return
		writerReleaseRecheckedErrors.add(err)
	}
	void ensureCurrentConsoleRelease().catch(() => {
		// A release mismatch already triggered a reload. Preserve the original
		// asset failure when the active release is unchanged.
	})
}

function warmBrowserWriter() {
	if (writerLoaderPromise) return writerLoaderPromise
	const initializing = (async () => {
		await guardConsoleAssetStart()
		return createBrowserMaltWriter({
			baseURL: writerAssetBaseURL(),
			browserOrigin: window.location.origin,
			ipaPreference: ipaWriterPreference.value,
			beforeWorkerStart: guardConsoleAssetStart,
			onStatus: (status) => {
				if (!componentActive) return
				setWriterBackendState(status)
				if (status.state === 'failed' && status.error) {
					recheckConsoleReleaseAfterAssetFailure(new Error(status.error))
				}
			}
		})
	})()
	writerLoaderPromise = initializing
	void initializing.then(
		(runtime) => {
			if (writerLoaderPromise !== initializing || !componentActive) {
				runtime.terminate()
				return
			}
			writerRuntime = runtime
		},
		(err) => {
			if (writerLoaderPromise === initializing) {
				writerLoaderPromise = null
			}
			recheckConsoleReleaseAfterAssetFailure(err)
		}
	)
	return initializing
}

function updateIPAWriterPreference() {
	window.localStorage.setItem(ipaWriterPreferenceStorageKey, ipaWriterPreference.value)
	releaseBrowserWriter()
	scheduleSelectedWriterSessionWarmup()
}

function releaseBrowserWriter() {
	cancelSelectedWriterSessionWarmup()
	writerBackendReadyPromises.clear()
	invalidateBrowserWriterSession()
	writerRuntime?.terminate()
	writerRuntime = null
	writerLoaderPromise = null
	writerReadyState.value = {
		kzg: { state: 'idle', phase: '', elapsedMs: 0 },
		ipa: { state: 'idle', phase: '', elapsedMs: 0 }
	}
}

async function browserWriter() {
	return warmBrowserWriter()
}

async function ensureBrowserWriterBackend(backend, { announce = false } = {}) {
	if (!['kzg', 'ipa'].includes(backend)) {
		throw new Error('selected Bucket root uses an unsupported MALT commitment backend')
	}
	if (announce && writerReadyState.value[backend]?.state !== 'ready') {
		uploadStatus.value = `Preparing ${backend.toUpperCase()} writer…`
	}
	const existing = writerBackendReadyPromises.get(backend)
	if (existing) return existing
	const preparing = (async () => {
		const runtime = await browserWriter()
		if (typeof runtime?.whenReady !== 'function') {
			throw new Error('MALT writer router cannot prepare a commitment backend')
		}
		await runtime.whenReady(backend)
		if (!componentActive || writerRuntime !== runtime) throw writerSessionAbortError()
		return runtime
	})()
	writerBackendReadyPromises.set(backend, preparing)
	try {
		return await preparing
	} catch (err) {
		if (writerBackendReadyPromises.get(backend) === preparing) {
			writerBackendReadyPromises.delete(backend)
		}
		throw err
	}
}

function warmSelectedWriterSession() {
	if (!componentActive || !browserWriterSessionTarget()) return
	void ensureBrowserWriterSession().catch((err) => {
		if (err?.name !== 'AbortError') {
			recheckConsoleReleaseAfterAssetFailure(err)
		}
	})
}

function cancelSelectedWriterSessionWarmup() {
	writerIdleWarmupGeneration += 1
	const scheduled = writerIdleWarmup
	writerIdleWarmup = null
	if (!scheduled) return
	if (scheduled.frame) globalThis.cancelAnimationFrame?.(scheduled.frame)
	if (scheduled.idle) globalThis.cancelIdleCallback?.(scheduled.idle)
	if (scheduled.timer) globalThis.clearTimeout?.(scheduled.timer)
}

function scheduleSelectedWriterSessionWarmup() {
	cancelSelectedWriterSessionWarmup()
	if (
		!componentActive ||
		workspaceVerificationActive.value ||
		writeOperationPending.value ||
		!browserWriterSessionTarget()
	) return
	const generation = writerIdleWarmupGeneration
	const scheduled = { generation, frame: 0, idle: 0, timer: 0 }
	writerIdleWarmup = scheduled
	void nextTick().then(() => {
		if (writerIdleWarmup !== scheduled || generation !== writerIdleWarmupGeneration) return
		const afterFirstPaint = () => {
			if (writerIdleWarmup !== scheduled || generation !== writerIdleWarmupGeneration) return
			const run = () => {
				if (writerIdleWarmup !== scheduled || generation !== writerIdleWarmupGeneration) return
				writerIdleWarmup = null
				if (
					componentActive &&
					!workspaceVerificationActive.value &&
					!writeOperationPending.value &&
					browserWriterSessionTarget()
				) {
					if (!queuedWriteIntentCount.value) warmSelectedWriterSession()
				}
			}
			if (typeof globalThis.requestIdleCallback === 'function') {
				scheduled.idle = globalThis.requestIdleCallback(run, { timeout: 2000 })
			} else {
				scheduled.timer = globalThis.setTimeout(run, 0)
			}
		}
		if (typeof globalThis.requestAnimationFrame === 'function') {
			scheduled.frame = globalThis.requestAnimationFrame(afterFirstPaint)
		} else {
			scheduled.timer = globalThis.setTimeout(afterFirstPaint, 0)
		}
	})
}

watch(
	[
		activeProfile,
		bucketID,
		selectedBucket,
		root,
		localHead,
		bucketHeadScope,
		apiKey,
		ipaWriterPreference,
		workspaceVerificationActive
	],
	() => {
		if (writeOperationPending.value) return
		reconcileBrowserWriterSession()
	}
)

function warmLocalVerifier() {
	if (verifierLoaderPromise) {
		return verifierLoaderPromise
	}
	verifierWarmupState.value = 'loading'
	const lease = createBrowserVerifierLease()
	verifierLoaderLease = lease
	const initializing = loadBrowserVerifier({
		...localVerifierOptions(),
		lease
	})
	verifierLoaderPromise = initializing
	void initializing.then(
		() => {
			if (verifierLoaderPromise === initializing && componentActive) {
				verifierWarmupState.value = 'ready'
			}
		},
		(err) => {
			if (verifierLoaderPromise === initializing) {
				verifierLoaderPromise = null
				if (verifierLoaderLease === lease) {
					verifierLoaderLease = null
				}
				releaseBrowserVerifier(lease)
				if (componentActive) {
					verifierWarmupState.value = 'idle'
				}
			}
			if (
				componentActive &&
				err?.name !== 'AbortError' &&
				err?.code !== consoleReleaseChangedCode
			) {
				void ensureCurrentConsoleRelease().catch(() => {
					// A release mismatch already triggered a reload. Preserve the
					// original verifier failure when the active release is unchanged.
				})
			}
		}
	)
	return initializing
}

function localVerifierOptions() {
	return {
		wasmURL: verifierAssetURL('malt-verifier.wasm'),
		beforeWorkerStart: guardConsoleAssetStart
	}
}

function releaseLocalVerifier() {
	if (!verifierLoaderLease) {
		return
	}
	const lease = verifierLoaderLease
	verifierLoaderLease = null
	verifierLoaderPromise = null
	releaseBrowserVerifier(lease)
	verifierWarmupState.value = 'idle'
}

function warmExplorerVerifier() {
	if (explorerVerifierLoaderPromise) {
		return explorerVerifierLoaderPromise
	}
	const lease = createBrowserVerifierLease()
	explorerVerifierLoaderLease = lease
	const initializing = loadBrowserVerifier({
		...localVerifierOptions(),
		channel: 'explorer',
		lease
	})
	explorerVerifierLoaderPromise = initializing
	void initializing.catch((err) => {
		if (explorerVerifierLoaderPromise !== initializing) return
		explorerVerifierLoaderPromise = null
		if (explorerVerifierLoaderLease === lease) {
			explorerVerifierLoaderLease = null
		}
		releaseBrowserVerifier(lease)
		if (
			componentActive &&
			err?.name !== 'AbortError' &&
			err?.code !== consoleReleaseChangedCode
		) {
			void ensureCurrentConsoleRelease().catch(() => {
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

async function signOut() {
	if (logoutPending.value || !canLeaveApp()) return
	const generation = ++accountAccessGeneration
	cancelBucketSelection()
	abortActiveDaemonRequests()
	logoutPending.value = true
	busy.value = false
  const closeServerSession = sessionAuthenticated.value
  const sessionBaseURL = baseURL.value
  error.value = ''
	if (activeProfile.value && typeof window !== 'undefined') {
		window.localStorage.removeItem(profileStorageKey(activeProfile.value))
	}
  clearAuthentication()
  resetBucketWorkspace()
  bucketPickerOpen.value = false
  syncBrowserLocation('replace')
	if (!closeServerSession) {
		if (accountAccessIsCurrent(generation)) {
			logoutPending.value = false
		}
		return
	}
  try {
    await withDaemonTimeout('sign out', (signal) =>
      logoutAccount({ baseURL: sessionBaseURL, signal })
    )
  } catch {
		if (accountAccessIsCurrent(generation)) {
	    error.value =
	      'This tab was cleared, but the Gateway could not confirm sign-out. Retry when connected or clear this site’s cookies before leaving this device.'
		}
  } finally {
		if (accountAccessIsCurrent(generation)) {
			logoutPending.value = false
		}
	}
}

function clearAuthentication({ preserveAuthDrafts = false } = {}) {
	invalidateBrowserWriterSession()
  activeProfile.value = ''
	writeQueues.clear()
	pendingPushes.clear()
	if (!preserveAuthDrafts) {
	  loginInput.value = ''
	  passwordInput.value = ''
	  registrationPassword.value = ''
	}
	identity.value = null
  account.value = null
  sessionAuthenticated.value = false
  accountMenuOpen.value = false
  accountPanel.value = ''
  adminOverview.value = null
  adminUsers.value = []
  tierDrafts.value = {}
  adminStatus.value = ''
  passkeys.value = []
  passkeyName.value = ''
  buckets.value = []
  baseURL.value = browserGatewayBaseURL()
	apiKey.value = ''
}

async function openProfile() {
	if (!canLeaveApp()) return
	closeFolderCreate()
  accountMenuOpen.value = false
  accountPanel.value = 'profile'
  bucketPickerOpen.value = false
  if (!sessionAuthenticated.value) return
  error.value = ''
  busy.value = true
  try {
    const [nextAccount, nextPasskeys] = await withDaemonTimeout('load profile', (signal) =>
      Promise.all([
        fetchAccountProfile({ baseURL: baseURL.value, signal }),
        fetchPasskeys({ baseURL: baseURL.value, signal })
      ])
    )
    account.value = nextAccount
    passkeys.value = nextPasskeys
    profileDraft.value = {
      display_name: account.value.display_name,
      email: account.value.email
    }
  } catch (err) {
    error.value = err instanceof Error ? err.message : String(err)
  } finally {
    busy.value = false
  }
}

async function addPasskey() {
  error.value = ''
  busy.value = true
  try {
    await withDaemonTimeout('create passkey', (signal) =>
      createPasskey({
        baseURL: baseURL.value,
        name: passkeyName.value || 'Passkey',
        signal
      })
    )
    passkeyName.value = ''
    passkeys.value = await withDaemonTimeout('refresh passkeys', (signal) =>
      fetchPasskeys({ baseURL: baseURL.value, signal })
    )
  } catch (err) {
    error.value = err instanceof Error ? err.message : String(err)
  } finally {
    busy.value = false
  }
}

async function removePasskey(passkey) {
  if (!passkey?.id) return
  error.value = ''
  busy.value = true
  try {
    await withDaemonTimeout('delete passkey', (signal) =>
      deletePasskey({ baseURL: baseURL.value, passkeyID: passkey.id, signal })
    )
    passkeys.value = passkeys.value.filter((candidate) => candidate.id !== passkey.id)
  } catch (err) {
    error.value = err instanceof Error ? err.message : String(err)
  } finally {
    busy.value = false
  }
}

async function saveProfile() {
  if (!sessionAuthenticated.value) return
  error.value = ''
  busy.value = true
  try {
    account.value = await withDaemonTimeout('update profile', (signal) =>
      updateAccountProfile({
        baseURL: baseURL.value,
        displayName: profileDraft.value.display_name,
        signal
      })
    )
    profileDraft.value = {
      display_name: account.value.display_name,
      email: account.value.email
    }
  } catch (err) {
    error.value = err instanceof Error ? err.message : String(err)
  } finally {
    busy.value = false
  }
}

async function openConsole() {
  if (!isAdmin.value || !sessionAuthenticated.value || !canLeaveApp()) return
	closeFolderCreate()
  accountMenuOpen.value = false
  accountPanel.value = 'console'
  bucketPickerOpen.value = false
  error.value = ''
  adminStatus.value = ''
  busy.value = true
  try {
    const [overview, users] = await withDaemonTimeout('load admin console', (signal) =>
      Promise.all([
        fetchAdminOverview({ baseURL: baseURL.value, signal }),
        fetchAdminUsers({ baseURL: baseURL.value, signal })
      ])
    )
    adminOverview.value = overview
    adminUsers.value = [...users].sort((left, right) =>
      Number(right.id === account.value?.id) - Number(left.id === account.value?.id)
    )
    tierDrafts.value = Object.fromEntries(users.map((user) => [user.id, user.tier]))
  } catch (err) {
    error.value = err instanceof Error ? err.message : String(err)
  } finally {
    busy.value = false
  }
}

async function changeUserTier(user) {
  if (!isAdmin.value || !sessionAuthenticated.value) return
  error.value = ''
  adminStatus.value = ''
  busy.value = true
  try {
    const updated = await withDaemonTimeout('change user tier', (signal) =>
      updateAdminUserTier({
        baseURL: baseURL.value,
        userID: user.id,
        tier: tierDrafts.value[user.id],
        signal
      })
    )
    adminUsers.value = adminUsers.value.map((candidate) =>
      candidate.id === updated.id ? updated : candidate
    )
    tierDrafts.value[updated.id] = updated.tier
    if (account.value?.id === updated.id) account.value = updated
    adminStatus.value = `Plan updated for ${updated.display_name || updated.username}: ${formatTier(updated.tier)}.`
    adminOverview.value = await withDaemonTimeout('refresh admin statistics', (signal) =>
      fetchAdminOverview({ baseURL: baseURL.value, signal })
    )
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err)
    error.value = adminStatus.value
      ? `The plan was saved, but storage statistics could not be refreshed: ${message}`
      : message
  } finally {
    busy.value = false
  }
}

function closeAccountPanel() {
  accountPanel.value = ''
  bucketPickerOpen.value = !selectedBucket.value
}

function resetBucketWorkspace() {
	workspaceEpoch++
	localBuild.value = null
	localEditing.value = false
	showFiles.value = false
	appSession.value = null
	appInstaller.value = null
	appChoice.value = null
	appInstalling.value = false
	appLoading.value = false
	appEditing.value = false
	publicationRefresh = null
	unobservedPublication = null
	choosingFiles.value = false
	localHead.value = null
	headSyncError.value = ''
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
	bucketStatus.value = ''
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
	const expectedMessage = String(message || '')
	uploadStatus.value = ''
	uploadSuccessToast.value = expectedMessage
	if (!expectedMessage) return
	uploadSuccessToastDismissTimer = window.setTimeout(() => {
		uploadSuccessToastDismissTimer = 0
		if (uploadSuccessToast.value === expectedMessage) uploadSuccessToast.value = ''
	}, uploadSuccessToastDurationMs)
}

function persistProfile() {
  if (!componentActive || !activeProfile.value || typeof window === 'undefined') {
    return
  }
  try {
    window.localStorage.setItem(profileStorageKey(activeProfile.value), JSON.stringify({
      baseURL: baseURL.value,
      bucketID: bucketID.value,
      bucketHead: bucketHead.value,
      bucketHeadScope: bucketHeadScope.value,
      root: root.value,
      currentPath: currentPath.value,
      verifiedPaths: verifiedPaths.value
    }))
  } catch {
    // Remembering the last view is optional, including when storage is full.
  }
}

async function refreshBuckets() {
	if (!signedIn.value) return
	error.value = ''
	busy.value = true
	try {
		const [nextIdentity, nextBuckets, nextAccount] = await withDaemonTimeout('refresh Buckets', (signal) =>
			Promise.all([
				fetchGatewayIdentity({ baseURL: baseURL.value, apiKey: '', signal }),
				fetchBuckets({ baseURL: baseURL.value, apiKey: apiKey.value, signal }),
				fetchAccountProfile({ baseURL: baseURL.value, signal })
			])
		)
		assertSessionAccount(nextIdentity, nextAccount, nextBuckets)
		if (
			identity.value &&
			(
				identity.value.tenant_id !== nextIdentity.tenant_id ||
				identity.value.principal_id !== nextIdentity.principal_id
			)
		) {
			throw new SessionIntegrityError(
				'Gateway cookie session changed identity; sign out and sign in again'
			)
		}
		identity.value = nextIdentity
		activeProfile.value = `${nextIdentity.tenant_id}/${nextIdentity.principal_id}`
		buckets.value = nextBuckets
		account.value = nextAccount
		const settingsBucket = nextBuckets.find(
			(bucket) => bucket.id === bucketSettingsID.value
		)
		if (
			bucketSettingsID.value &&
			(!settingsBucket || (!canManageBucket(settingsBucket) && !canDeleteBucket(settingsBucket)))
		) {
			bucketSettingsID.value = ''
			bucketSettingsQuotaDraft.value = 0
		}
		const currentBucket = nextBuckets.find((bucket) => bucket.id === bucketID.value)
		if (bucketID.value && (!currentBucket || !bucketCanOpen(currentBucket))) {
			resetBucketWorkspace()
			bucketPickerOpen.value = true
			bucketStatus.value =
				currentBucket?.state === 'archived'
					? 'The previously selected Bucket is archived and can no longer be opened.'
					: 'The previously selected Bucket is no longer available.'
		} else if (!bucketID.value) {
			bucketStatus.value = bucketListStatus(nextBuckets)
		}
	} catch (err) {
		if (accountSessionMustFailClosed(err)) {
			clearAuthentication({ preserveAuthDrafts: true })
			resetBucketWorkspace()
			bucketPickerOpen.value = false
			syncBrowserLocation('replace')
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
	bucketLayoutDraft.value = unixFSLayoutFlatV1
	bucketCreateOpen.value = true
}

function beginBucketSettings(value) {
	error.value = ''
	if (!canManageBucket(value) && !canDeleteBucket(value)) return
	bucketCreateOpen.value = false
	cancelBucketDelete()
	bucketSettingsID.value = value.id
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
		const created = await withDaemonTimeout('create Bucket', (signal) =>
			createBucket({
				baseURL: baseURL.value,
				apiKey: apiKey.value,
				name: bucketNameDraft.value,
				quotaBytes: bucketQuotaDraft.value,
				layout: bucketLayoutDraft.value,
				signal
			})
		)
		buckets.value = [...buckets.value, created].sort((left, right) =>
			left.name.localeCompare(right.name)
		)
		bucketStatus.value = `Created ${created.name}.`
		closeBucketEditor()
		if (release) {
			await openBucketWorkspace(created)
			if (bucketID.value === created.id) {
				busy.value = false
				if (release.source === 'local') startPreview(release)
				else await installApp(release)
			}
		}
	} catch (err) {
		error.value = err instanceof Error ? err.message : String(err)
	} finally {
		busy.value = false
	}
}

async function submitBucketQuota() {
	const current = buckets.value.find((value) => value.id === bucketSettingsID.value)
	if (!current || !canManageBucket(current) || interactionBusy.value) return
	error.value = ''
	busy.value = true
	try {
		const updated = await withDaemonTimeout('update Bucket capacity', (signal) =>
			updateBucketQuota({
				baseURL: baseURL.value,
				apiKey: apiKey.value,
				bucketID: current.id,
				quotaBytes: bucketSettingsQuotaDraft.value,
				signal
			})
		)
		buckets.value = buckets.value.map((value) => value.id === updated.id ? updated : value)
		bucketStatus.value = updated.quota_bytes
			? `Updated ${updated.name} capacity to ${formatStorage(updated.quota_bytes)}.`
			: `${updated.name} now uses the account quota without a separate limit.`
		closeBucketEditor()
	} catch (err) {
		error.value = err instanceof Error ? err.message : String(err)
	} finally {
		busy.value = false
	}
}

function formatBucketLayout(value) {
	if (value === unixFSLayoutRootedV1) return 'Rooted (rooted-v1)'
	return value === unixFSLayoutFlatV1 ? 'Flat (flat-v1)' : ''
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
		await withDaemonTimeout('delete Bucket', (signal) =>
			deleteBucket({
				baseURL: baseURL.value,
				apiKey: apiKey.value,
				bucketID: current.id,
				signal
			})
		)
		const wasSelected = bucketID.value === current.id
		buckets.value = buckets.value.filter((value) => value.id !== current.id)
		if (wasSelected) resetBucketWorkspace()
		else closeBucketEditor()
		bucketPickerOpen.value = true
		bucketStatus.value =
			`Deleted ${current.name}. Its immutable history is retained and account storage is not reclaimed automatically.`
		syncBrowserLocation('replace')
	} catch (err) {
		error.value = err instanceof Error ? err.message : String(err)
	} finally {
		busy.value = false
	}
}

function bucketCapacityChoices(value) {
	return [...new Set([...bucketCapacityOptions.value, Number(value?.quota_bytes || 0)].filter(Boolean))]
		.sort((left, right) => left - right)
}

function warnAboutAppDraft(event) {
	if (!appEditing.value) return
	event.preventDefault()
	event.returnValue = true
}

function canLeaveApp() {
	return !appEditing.value || window.confirm('Discard unsaved changes and leave this app?')
}

function toggleBucketPicker() {
	if (!canLeaveApp()) return
	if (bucketPickerOpen.value && !selectedBucket.value && !accountPanel.value) return
	accountMenuOpen.value = false
	closeFolderCreate()
	closeEntryDelete()
	accountPanel.value = ''
	bucketPickerOpen.value = !bucketPickerOpen.value
	syncBrowserLocation('push')
}

function closeBucketPicker() {
	bucketPickerOpen.value = false
	syncBrowserLocation('push')
}

async function openBucketWorkspace(selected, nextPath = '', options = {}) {
	resetBucketWorkspace()
	if (!bucketCanOpen(selected) || selected.encryption) throw new Error('Open encrypted Buckets in MALT Extension.')
	await signingClient().ensure(selected.id)
	bucketID.value = selected.id
	const scope = currentBucketScope()
	bucketPickerOpen.value = false
	await observeBucketHead(scope)
	const selectedRoot = String(options.root || "").trim()
	if (selectedRoot && selectedRoot !== String(bucketHead.value?.root || '').trim()) {
		root.value = selectedRoot
		currentPath.value = ''
		verifiedPaths.value = {}
		entries.value = []
		resetTreeState()
		clearPreview()
		proofView.value = null
		uploadResult.value = null
		bucketStatus.value = 'Using the version restored from this tab history.'
		persistProfile()
		await openWorkspacePath(nextPath, {
			history: options.history || 'replace',
			syncURL: options.syncURL
		})
	} else {
		await useObservedBucketHead(nextPath, options)
	}
	if (!bucketScopeIsCurrent(scope)) return
	cancelSelectedWriterSessionWarmup()
	loadBucketWriteIntents(scope)
	if (!workspaceVerificationActive.value) scheduleSelectedWriterSessionWarmup()
}

async function selectBucket(bucket) {
	const selected = buckets.value.find((candidate) => candidate.id === bucket?.id)
	if (!selected || !bucketCanOpen(selected) || navigationBusy.value) return
	const selectionGeneration = ++bucketSelectionGeneration
	cancelAccountAccessInitialization()
	error.value = ''
	busy.value = true
	try {
		await openBucketWorkspace(selected)
	} catch (err) {
		if (bucketSelectionIsCurrent(selectionGeneration)) {
			error.value = err instanceof Error ? err.message : String(err)
			bucketPickerOpen.value = true
		}
	} finally {
		if (bucketSelectionIsCurrent(selectionGeneration)) {
			busy.value = false
		}
	}
}

function activeWriterBinding(request) {
	const binding = writerSessionBinding
	if (!binding?.ready || !writerSessionStillCurrent(binding) || binding.target.key !== browserWriterSessionTarget()?.key ||
		request.bucketID !== binding.target.bucketID || request.baseURL !== binding.target.baseURL ||
		request.root !== binding.target.root || request.layout !== binding.target.layout) return
	return resolveWriterBinding(binding.session, request)
}

function gatewayAccess() {
	const selected = bucketID.value.trim()
	const token = apiKey.value.trim()
	if (selected && !sessionAuthenticated.value) {
    throw new Error('An authenticated account is required for a managed Bucket')
  }
	return selected ? { bucketID: selected, layout: selectedBucket.value?.layout, contentCache: verifiedContentCache, ...(token ? { apiKey: token } : {}) } : {}
}

// Fetch does not install a working tree. The existing verified selection
// path decides whether this tab can follow main or must keep its local base.
async function syncBucketRefs(scope, signal, publication) {
	const epoch = workspaceEpoch
	const generation = publicationGeneration
	const token = apiKey.value
	const current = () => epoch === workspaceEpoch && token === apiKey.value &&
		!signal?.aborted && bucketScopeIsCurrent(scope)
	if (!current()) throw writerSessionAbortError()
	// A push, another poll or a manual refresh can finish during this read.
	// Only advance the cursor after verifying the snapshot's main commit.
	function checkCoverage(snapshot) {
		if (generation === publicationGeneration && unobservedPublication) {
			publicationBucketRefs({ ...unobservedPublication, bucket_head: snapshot }, scope.bucketID)
		}
	}
	async function observe(next) {
		if (!current()) throw writerSessionAbortError()
		if (next.unchanged || next.revision <= (bucketRefs.value?.revision ?? 0)) return
		checkCoverage(next)
		const main = next.branches.find(branch => branch.name === next.default_branch)
		await verifyAndObserveHead(main, scope, signal)
		if (!current()) throw writerSessionAbortError()
		if (next.revision <= (bucketRefs.value?.revision ?? 0)) return
		if (main.revision < bucketHead.value.revision) throw new Error('Stale Bucket snapshot')
		bucketRefs.value = next
	}
	let covered = false
	if (publication?.bucket_head) {
		try {
			const next = publicationBucketRefs(publication, scope.bucketID)
			await observe(next)
			// A racing notification can have installed a newer snapshot.
			if (bucketRefs.value !== next) checkCoverage(bucketRefs.value)
			covered = true
		} catch {
			// A malformed or unverifiable observation never invalidates a receipt.
			if (!current()) throw writerSessionAbortError()
		}
	}
	if (!covered) {
		const since = bucketRefs.value?.revision
		const next = await withDaemonTimeout('fetch Bucket branches', timeout => fetchBucketRefs({
			baseURL: scope.baseURL, bucketID: scope.bucketID, apiKey: token, since,
			signal: signal ? AbortSignal.any([signal, timeout]) : timeout
		}), 30_000)
		await observe(next)
	}
	if (!current()) throw writerSessionAbortError()
	// A read started before the latest publication cannot acknowledge it.
	if (generation === publicationGeneration) {
		// An unchanged response still has to cover the published ref.
		checkCoverage(bucketRefs.value)
		unobservedPublication = null
		refreshedGeneration = generation
		branchSyncError.value = ''
	}
	return bucketRefs.value.branches
}

function loadBranches(signal) {
	return syncBucketRefs(currentBucketScope(), signal)
}

async function observeBucketHead(scope = currentBucketScope()) {
	if (!bucketConfigured.value) throw new Error('Bucket ID and authenticated account are required')
	const selected = assertBucketScope({ scope }, currentBucketScope())
	await requireSession('read', selected)
	await syncBucketRefs(selected)
	const merged = bucketHead.value
	bucketStatus.value = merged.commit_id
		? `Observed main revision ${merged.revision}. This root is not locally trusted yet.`
		: 'Observed an empty Bucket main branch.'
	persistProfile()
	return merged
}

function recordObservedBucketHead(observed, scope) {
	return storeObservedBucketHead(calculateObservedBucketHead(observed, scope), scope)
}

function calculateObservedBucketHead(observed, scope) {
	return mergeObservedBucketHead(
		bucketHead.value,
		bucketHeadScope.value,
		observed,
		scope
	)
}

function storeObservedBucketHead(observed, scope) {
	bucketHead.value = observed
	bucketHeadScope.value = scope
	return bucketHead.value
}

async function verifyAndObserveHead(head, scope, signal) {
	const merged = calculateObservedBucketHead(head, scope)
	if (bucketHead.value && merged.revision <= bucketHead.value.revision) return bucketHead.value
	const epoch = workspaceEpoch
	if (head.commit_id) {
		await withDaemonTimeout('verify Bucket commit', timeout =>
			fetchBranchCommit({
				baseURL: scope.baseURL, bucketID: scope.bucketID, apiKey: apiKey.value,
				signal: signal ? AbortSignal.any([signal, timeout]) : timeout
			}, head)
		)
	}
	if (epoch !== workspaceEpoch || signal?.aborted || !bucketScopeIsCurrent(scope)) throw writerSessionAbortError()
	return recordObservedBucketHead(head, scope)
}

async function refreshBucketHead() {
	if (hasLocalChanges.value || interactionBusy.value) return
	const epoch = workspaceEpoch
	const preservedPath = displayPath.value
	error.value = ''
	busy.value = true
	try {
		const head = await observeBucketHead()
		if (epoch !== workspaceEpoch || hasLocalChanges.value) return
		if (head.root && head.root !== root.value) {
			await switchVerifiedHead(head, true)
		} else if (localHead.value && localHead.value.revision !== head.revision) {
			// A new revision can reuse the exact same immutable data.
			selectLocalHead(head)
		} else {
			await useObservedBucketHead(preservedPath)
		}
	} catch (err) {
		if (epoch === workspaceEpoch) error.value = err instanceof Error ? err.message : String(err)
	} finally {
		if (epoch === workspaceEpoch) busy.value = false
	}
}

function selectLocalHead(head) {
	localHead.value = head
	root.value = head.root || ''
	headSyncError.value = ''
	const binding = writerSessionBinding
	if (binding?.ready && binding.session.root === head.root && !binding.session.busy) {
		const target = browserWriterSessionTarget()
		if (target && binding.target.key === freezeBrowserWriterSessionTarget({
			...target, root: binding.target.root, headRoot: binding.target.headRoot,
			headRevision: binding.target.headRevision, headCommitID: binding.target.headCommitID
		}).key) {
			binding.target = target
			writerSessionReadyState.value = { ...writerSessionReadyState.value, root: target.root }
			void persistBrowserWriterSnapshot(binding)
		}
	}
	persistProfile()
}

// Verify into a detached view. Until every check passes the existing directory,
// proof panel, path and writer base remain usable.
async function switchVerifiedHead(head, explicit = false, signal) {
	const before = captureWorkspaceSnapshot(currentPath.value)
	const previewPath = previewView.value ? preview.value?.path : ''
	const current = () => !signal?.aborted && workspaceSnapshotMatches(before) &&
		bucketHead.value === head && !hasLocalChanges.value && (explicit || mayFollowHead.value)
	if (!current()) return
	if (head.root === before.root) {
		selectLocalHead(head)
		return
	}
	await requireSession('read', before.scope)
	if (!current()) return
	const next = { ...before, root: head.root }
	const { manifest, loadedEntries } = await loadDirectoryEntries(next.path, { snapshot: next })
	if (!current()) return
	if (!manifest.authentication) throw new Error('Directory is missing authentication evidence')
	const verification = await verifyContentAndMark(next.path, manifest, next)
	if (!current()) return
	// Refresh into the verified directory if the file was deleted or
	// replaced. A directory manifest must never become a file preview.
	const file = previewPath && pathParent(previewPath) === next.path &&
		manifest.entries.some(entry => entry.name === pathBasename(previewPath) && entry.type === 'file')
		? previewPath : ''
	let content, fileVerification
	if (file) {
		content = await withDaemonTimeout('read updated file', signal =>
			readContentBlob({ baseURL: next.baseURL, ...gatewayAccess(), root: next.root, path: file, signal }))
		if (!current()) return
		fileVerification = await verifyContentAndMark(file, content, next)
		if (!current()) return
	}
	const binding = writerSessionBinding
	if (binding?.ready && !binding.session.busy && binding.session.root === before.root &&
		binding.target.key === browserWriterSessionTarget()?.key && binding.backend === writerBackendForRoot(head.root)) {
		// Queue the transition on the same Worker so retirement and new edits
		// wait for its handles. Do not let a late result replace a pinned base.
		const update = withDaemonTimeout('update Writer state', timeout => preloadUnixFSWriterSession({
			baseURL: next.baseURL, bucketID: next.bucketID, layout: next.layout, apiKey: next.apiKey,
			root: head.root, writer: binding.runtime, writerSession: binding.session, lazy: true,
			signal: AbortSignal.any([timeout, binding.controller.signal, ...(signal ? [signal] : [])])
		}), uploadRequestTimeoutMs)
		binding.updating = true
		// Only this follow operation consumes its failure. A waiting edit
		// needs the completion signal, even when verification is cancelled.
		binding.promise = update.catch(() => {})
		try {
			await update
		} finally {
			binding.updating = false
			if (!current() && writerSessionStillCurrent(binding) && binding.session.root !== before.root) {
				invalidateBrowserWriterSession(binding)
			}
		}
		if (!current() || !writerSessionStillCurrent(binding)) return
	}
	resetTreeState()
	clearPreview()
	selectLocalHead(head)
	verifiedPaths.value = {}
	markVerification(next.path, true, head.root)
	entries.value = loadedEntries
	cacheDirectoryEntries(next.path, loadedEntries)
	expandTreeAncestors(next.path)
	proofView.value = { path: next.path, kind: 'dir', authentication: manifest.authentication, verification }
	bucketStatus.value = 'Using main revision ' + head.revision + '.'
	syncBrowserLocation('replace', file || next.path)
	void hydrateExplorerRoute(next.path, captureWorkspaceSnapshot(next.path))
	if (file) {
		markVerification(file, true, head.root)
		await previewFile({ path: file, name: pathBasename(file), kind: 'file' },
			{ syncURL: false, content, verification: fileVerification })
	}
}

watch([mayFollowHead, bucketHead, currentPath], async ([follow, head], _old, onCleanup) => {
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
		assertBucketScope({ scope: bucketHeadScope.value }, currentBucketScope())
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
	resetTreeState()
	clearPreview()
	proofView.value = null
	uploadResult.value = null
	bucketStatus.value = observedRoot
		? `Using main revision ${bucketHead.value.revision}. Reads are verified locally against this root.`
		: 'This Bucket is empty. Drop files to create its first root.'
	persistProfile()
	if (observedRoot) {
		await openWorkspacePath(nextPath, {
			history: options.history || 'replace',
			syncURL: options.syncURL
		})
	} else if (options.syncURL !== false) {
		syncBrowserLocation('replace')
	}
	if (!observedRoot) scheduleSelectedWriterSessionWarmup()
}

function currentBucketScope() {
	return createBucketScope({
		profile: activeProfile.value,
		baseURL: baseURL.value,
		bucketID: bucketID.value
	})
}

function bucketScopeIsCurrent(scope) {
	if (!componentActive) return false
	try {
		assertBucketScope({ scope }, currentBucketScope())
		return true
	} catch {
		return false
	}
}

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
	failedWriteIntents.value = queue.intents.filter(intent =>
		intent.failure && (!intent.atomicGroup || intent.id === intent.atomicGroup))
	queuedWriteIntentCount.value = queue.intents.filter(intent => !intent.failure || intent.retryable).length
	return queue
}

function retryChanges() {
	if (writeActivityPending.value || interactionBusy.value || pendingPush.value || !canWriteBucket.value) return
	error.value = ''
	const scope = currentBucketScope()
	updateQueuedWriteIntentCount(resumeBucketWriteIntents(writeQueues, scope))
	scheduleBucketWriteIntentDrain(scope)
}

function cancelFailedWrite(intentID) {
	updateQueuedWriteIntentCount(cancelFailedBucketWriteIntent(writeQueues, currentBucketScope(), intentID))
}

function loadBucketWriteIntents(scope) {
	return updateQueuedWriteIntentCount(readBucketWriteIntentQueue(writeQueues, scope))
}

async function enqueueBucketWriteIntents(uploadContext, intents) {
	dismissUploadSuccessToast()
	const scope = createBucketScope(uploadContext?.scope || {})
	await requireSession('write', scope)
	assertBucketScope({ scope }, currentBucketScope())
	const base = queuedIntentBase(uploadContext)
	const queued = Array.from(intents || [], (intent) => ({
		...intent,
		id: String(intent?.id || newWriteID()),
		base
	}))
	updateQueuedWriteIntentCount(appendBucketWriteIntents(writeQueues, scope, queued, { atomic: uploadContext.atomic }))
	uploadStatus.value = `Queued ${queued.length} change${queued.length === 1 ? '' : 's'} for the next root transaction.`
	scheduleBucketWriteIntentDrain(scope)
	return queued
}

function writeUploadContextForHead(scope, observed) {
	assertBucketScope({ scope }, currentBucketScope())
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
			scope
		})
	})
}

function scheduleBucketWriteIntentDrain(scope = null) {
	if (writeIntentDrainPromise || !componentActive) return writeIntentDrainPromise
	let selected
	try {
		selected = createBucketScope(scope || currentBucketScope())
		assertBucketScope({ scope: selected }, currentBucketScope())
	} catch {
		return null
	}
	const draining = Promise.resolve().then(() => drainBucketWriteIntentQueue(selected))
	writeIntentDrainPromise = draining
	void draining.catch((err) => {
		if (bucketScopeIsCurrent(selected) && err?.name !== 'AbortError') {
			uploadStatus.value = ''
			error.value = err instanceof Error ? err.message : String(err)
		}
	}).finally(() => {
		if (writeIntentDrainPromise === draining) writeIntentDrainPromise = null
	})
	return draining
}

async function drainBucketWriteIntentQueue(scope) {
	while (bucketScopeIsCurrent(scope) && !pendingPushes.has(bucketWriteScopeKey(scope))) {
		const current = loadBucketWriteIntents(scope)
		if (!current.intents.some(intent => !intent.failure)) return
		const batchID = newWriteID()
		const queue = beginBucketWriteIntentBatch(writeQueues, scope, { id: batchID })
		if (queue.active?.id !== batchID) return
		writeOperationPending.value = true
		cancelSelectedWriterSessionWarmup()
		let operationWriterBinding = null
		try {
			await requireSession('write', scope)
			if (!bucketScopeIsCurrent(scope)) throw new Error('Bucket changed during the write')
			const { root: baseRoot, commitID, revision } = queue.active.base
			const uploadContext = writeUploadContextForHead(scope, {
				bucket_id: scope.bucketID, root: baseRoot, commit_id: commitID, revision
			})
			const selectedIDs = new Set(queue.active.intentIDs)
			const intents = queue.intents.filter((intent) => selectedIDs.has(intent.id))
			if (intents.length !== selectedIDs.size) {
				throw new Error('queued browser write transaction lost one or more intents')
			}

			writeTransactionStatus.value = `Preparing ${intents.length} queued change${intents.length === 1 ? '' : 's'}…`
			const transaction = await withDaemonTimeout(
				`materialize ${intents.length} queued change${intents.length === 1 ? '' : 's'}`,
				async (signal) => {
					const preparedWriter = await ensureBrowserWriterSession(uploadContext, {
						signal,
						onPhase: (phase) => updateUploadPhaseStatus(phase, writeTransactionStatus)
					})
					operationWriterBinding = preparedWriter.binding
					const result = await materializeUnixFSWriteIntents({
						...unixFSWriteOptions(uploadContext.access, uploadContext.root),
						writer: preparedWriter.writer,
						writerSession: preparedWriter.writerSession,
						intents,
						signal,
						onPhase: (phase) => updateUploadPhaseStatus(phase, writeTransactionStatus)
					})
					advanceBrowserWriterSession(operationWriterBinding, uploadContext, result.newRoot)
					return result
				},
				uploadRequestTimeoutMs
			)
			if (!transaction.newRoot) throw new Error('queued write transaction did not include a new root')
			if (!bucketScopeIsCurrent(scope)) throw new Error('Bucket changed during the write')
			// Once the receipt is verified, only the Push may be retried. Never
			// materialize these changes again if publication or refreshing fails.
			updateQueuedWriteIntentCount(completeBucketWriteIntentBatch(writeQueues, scope, batchID))
			writeTransactionStatus.value = ''
			await publishUnixFSWrites({
				mergePolicy: intents[0].atomicGroup ? 'preserve' : undefined,
				uploadContext,
				currentRoot: transaction.newRoot,
				writes: transaction.writes,
				writerBinding: operationWriterBinding,
				successMessage: (result) =>
					`Committed ${intents.length} queued change${intents.length === 1 ? '' : 's'} on main revision ${result.observedHead.revision}.`,
				conflictMessage: (result) =>
					`Gateway preserved the queued transaction on ${result.branch.name}. main was not overwritten.`,
				localMessage: 'Computed a local queued candidate root.'
			})
		} catch (err) {
			if (operationWriterBinding) invalidateBrowserWriterSession(operationWriterBinding)
			if (readBucketWriteIntentQueue(writeQueues, scope).active?.id === batchID) {
				const released = releaseBucketWriteIntentBatch(writeQueues, scope, batchID, err)
				if (bucketScopeIsCurrent(scope)) updateQueuedWriteIntentCount(released)
				if (err instanceof UnixFSWriteConflict) {
					uploadStatus.value = ''
					continue
				}
			}
			throw err
		} finally {
			writeOperationPending.value = false
			writeTransactionStatus.value = ''
			reconcileBrowserWriterSession()
		}
	}
}

function handleBucketStorageChange(event) {
	if (identity.value && !kmsProps.kmsProvider && (event.key == null || event.key === providerKey(kmsAccount()))) {
		resetBucketWorkspace()
		providerChoice.value = storedChoice()
		bucketPickerOpen.value = true
		syncBrowserLocation('replace')
	}
}

function dismissPendingPush() {
	const pending = pendingPush.value
	if (!pending || writeActivityPending.value || interactionBusy.value) return
	if (pending.pushID !== dismissPushID.value) return
	dismissPushID.value = ''
	pendingPushes.delete(bucketWriteScopeKey(pending.scope))
	uploadResult.value = null
	error.value = ''
	uploadStatus.value = 'Retry dismissed. Any changes already published to the Gateway are unchanged.'
}

async function retryPendingPush() {
	const pending = pendingPush.value
	if (!pending || !canWriteBucket.value || writeActivityPending.value || interactionBusy.value) return
	error.value = ''
	busy.value = true
	try {
		const result = await sendPendingPush(pending)
		uploadResult.value = {
			baseRoot: pending.baseRoot, candidateRoot: pending.candidateRoot, newRoot: pending.candidateRoot,
			files: pending.paths.map(path => ({ path, newRoot: pending.candidateRoot })),
			mainRoot: result.observedHead.root, gatewayPush: result, selected: result.status !== 'branched'
		}
		if (result.status === 'branched') {
			uploadStatus.value = `Gateway preserved the queued transaction on ${result.branch.name}. main was not overwritten.`
		} else {
			await selectPublishedHead(result, pending.candidateRoot)
			showTransientUploadSuccess(`Published changes on main revision ${result.observedHead.revision}.`)
		}
		scheduleBucketWriteIntentDrain(pending.scope)
	} catch (err) {
		uploadStatus.value = ''
		error.value = err instanceof Error ? err.message : String(err)
	} finally {
		busy.value = false
	}
}

function sendPendingPush(pending) {
	const epoch = workspaceEpoch
	const result = publishPendingPush(pending)
	const refresh = result.then(async publication => {
		const { scope } = pending
		if (epoch !== workspaceEpoch || !bucketScopeIsCurrent(scope)) return
		const generation = ++publicationGeneration
		const { status, head, branch } = publication
		unobservedPublication = { status, head, branch }
		try {
			await syncBucketRefs(scope, undefined, publication)
		} catch {
			if (epoch === workspaceEpoch && generation === publicationGeneration &&
				refreshedGeneration < generation && bucketScopeIsCurrent(scope)) {
				branchSyncError.value = 'Changes saved. Could not refresh branches. Refresh files to check again.'
			}
		}
	}, () => {})
	publicationRefresh = refresh
	void refresh.finally(() => {
		if (publicationRefresh === refresh) publicationRefresh = null
	})
	return result
}

async function publishPendingPush(pending) {
	const { scope, paths, provider, ...request } = pending
	const key = bucketWriteScopeKey(scope)
	await requireSession('write', scope)
	assertBucketScope(pending, currentBucketScope())
	if (pendingPushes.get(key) !== pending) throw new Error('Pending Bucket push changed')
	if (!pending.retryState.signed && provider !== providerChoice.value) {
		throw new Error('Signing provider changed before this push was signed. Dismiss the retry or use the original provider.')
	}
	uploadStatus.value = 'Publishing the new root to the Bucket…'
	const result = await withDaemonTimeout(
		'push Bucket root',
		(signal) => pushBucketRoot({
			...request,
			kms: signingClient(),
			baseURL: scope.baseURL,
			bucketID: scope.bucketID,
			apiKey: apiKey.value,
			signal
		}),
		uploadRequestTimeoutMs
	)
	// A verified conflict branch also completes publication. A later UI or
	// head refresh error must not resurrect an already accepted Push.
	if (pendingPushes.get(key) === pending) pendingPushes.delete(key)
	assertBucketScope(pending, currentBucketScope())
	let observedHead = result.head
	if (result.status === 'branched') {
		// The receipt authenticated our branch, not the competing main commit.
		try {
			observedHead = await verifyAndObserveHead(result.head, scope)
		} catch {
			assertBucketScope(pending, currentBucketScope())
			headConnectionStatus.value = 'Your branch was saved. Could not verify the latest main version.'
			observedHead = bucketHead.value
		}
	} else {
		recordObservedBucketHead(result.head, scope)
	}
	persistProfile()
	return { ...result, observedHead }
}

function pushUploadedCandidate(candidateRoot, base, transactionID, write, writes, mergePolicy) {
	const scope = assertBucketScope(base, currentBucketScope())
	const receipt = write?.response?.receipt
	if (!transactionID || receipt?.transaction_id !== transactionID || receipt.root !== candidateRoot ||
		write.newRoot !== candidateRoot || write.oldRoot !== base.root || (base.root && receipt.base !== base.root)) {
		throw new Error('Writer receipt does not match the Bucket transaction')
	}
	const key = bucketWriteScopeKey(scope)
	if (pendingPushes.has(key)) throw new Error('Retry the pending Bucket push first')
	const pending = Object.freeze({
		scope,
		provider: providerChoice.value,
		...(mergePolicy ? { mergePolicy } : {}),
		retryState: {},
		paths: writes.map(item => item.path),
		pushID: `web_writer_${transactionID}`,
		createdAt: new Date().toISOString(),
		baseCommit: base.commit_id,
		baseRoot: base.root,
		baseRevision: base.revision,
		candidateRoot,
		message: 'web upload'
	})
	pendingPushes.set(key, pending)
	return sendPendingPush(pending)
}

async function loadRoot(nextPath = '', options = {}) {
  if (!root.value.trim()) {
    error.value = 'root is required'
    return
  }
	closeFolderCreate()
	closeEntryDelete()
	if (!options.preservePendingTree && pathValidation.value?.treeState) {
		restoreTreeState(pathValidation.value.treeState)
	}
	const routePath = normalizeOptionalPath(nextPath)
	const verificationTiming = options.verificationTiming || startDirectoryVerificationTiming(
		routePath,
		options.content ? 'prefetched-content' : 'directory-request'
	)
	const generation = advanceTreeNavigationGeneration()
	directoryVerificationSequence += 1
	directoryVerification.value = null
	const previousTreeState = captureTreeState()
	currentPath.value = routePath
	const snapshot = captureWorkspaceSnapshot(routePath, generation, previousTreeState)
	pathValidation.value = {
		generation,
		path: routePath,
		root: snapshot.root,
		status: 'pending',
		treeState: previousTreeState
	}
	rootNavigationActive.value = true
	try {
		if (options.routeValidationContext) {
			options.routeValidationContext.snapshot = snapshot
			cacheVerifiedRouteDirectories(options.routeValidationContext.directories, snapshot)
		}
  openMenuPath.value = ''
  if (!options.deferExplorerHydration) {
    seedTreePath(currentPath.value)
  }
  expandTreeAncestors(currentPath.value)
  if (options.syncURL !== false) {
    syncBrowserLocation(options.history || 'push')
  }
		const targetResult = await refreshDirectory(snapshot, options.content, {
			suppressError: Boolean(options.routeValidationFactory),
			verificationTiming
		})
		if (!workspaceSnapshotMatches(snapshot)) {
			return null
		}
		// A verified target ProofList binds the complete path to the selected root,
		// and refreshDirectory also verifies the current manifest payload bytes.
		// Do not re-read ancestor manifests for a directory that already passed that
		// target-local gate. The route fallback is only needed to distinguish a file
		// deep link after directory parsing fails.
		let routeValidationTask = null
		if (
			!targetResult.loaded &&
			!targetResult.directoryParsed &&
			options.routeValidationFactory
		) {
			routeValidationTask = settleAsync(
				Promise.resolve().then(() => options.routeValidationFactory())
			)
		}
		void finalizeDirectoryNavigation(snapshot, targetResult, routeValidationTask, options)
		return targetResult.loaded ? snapshot : null
	} catch (err) {
		if (workspaceSnapshotMatches(snapshot)) {
			failDirectoryNavigation(snapshot, err)
		}
		return null
	} finally {
		if (generation === rootNavigationGeneration) {
			rootNavigationActive.value = false
		}
	}
}

function settleAsync(task) {
	return Promise.resolve(task).then(
		(value) => ({ status: 'fulfilled', value }),
		(reason) => ({ status: 'rejected', reason })
	)
}

async function finalizeDirectoryNavigation(snapshot, targetResult, routeValidationTask, options) {
	try {
		if (!workspaceSnapshotMatches(snapshot)) {
			return
		}
		if (!targetResult.loaded && routeValidationTask) {
			const routeValidationResult = await routeValidationTask
			if (!workspaceSnapshotMatches(snapshot)) {
				return
			}
			if (routeValidationResult.status === 'rejected') {
				failDirectoryNavigation(snapshot, routeValidationResult.reason)
				return
			}
			const routeValidation = routeValidationResult.value
			cacheVerifiedRouteDirectories(routeValidation.directories, snapshot)
			if (!workspaceSnapshotMatches(snapshot)) {
				return
			}
			if (routeValidation.routeType === 'file') {
				invalidateCachedDirectory(snapshot.path)
				entries.value = []
				proofView.value = null
				await openVerifiedFileRoute(snapshot, routeValidation, options.routeContent)
				return
			}
		}

		if (!targetResult.loaded) {
			failDirectoryNavigation(
				snapshot,
				targetResult.error || new Error('current directory verification did not complete')
			)
			return
		}
		cacheDirectoryEntries(snapshot.path, targetResult.loadedEntries)
		pathValidation.value = null
		void hydrateExplorerRoute(snapshot.path, snapshot)
		persistProfile()
		scheduleSelectedWriterSessionWarmup()
	} catch (err) {
		if (workspaceSnapshotMatches(snapshot)) {
			failDirectoryNavigation(snapshot, err)
		}
	}
}

function cacheVerifiedRouteDirectories(directories, snapshot) {
	for (const directory of directories || []) {
		if (!workspaceSnapshotMatches(snapshot)) {
			return
		}
		const directoryPath = normalizeOptionalPath(directory.path)
		const loadedEntries = directory.manifest.entries
			.map((entry) => lazyDirectoryEntry(directoryPath, entry))
			.sort(compareEntries)
		cacheDirectoryEntries(directoryPath, loadedEntries)
		markVerification(directoryPath, true, snapshot.root)
	}
}

function invalidateCachedDirectory(path) {
	const directoryPath = normalizeOptionalPath(path)
	const nextCache = { ...directoryCache.value }
	const nextLoaded = { ...loadedTreeDirectories.value }
	delete nextCache[directoryPath]
	delete nextLoaded[directoryPath]
	directoryCache.value = nextCache
	loadedTreeDirectories.value = nextLoaded
}

function failDirectoryNavigation(snapshot, failure) {
	if (!workspaceSnapshotMatches(snapshot)) {
		return
	}
	restoreTreeState(snapshot.treeState)
	entries.value = []
	proofView.value = null
	error.value = failure instanceof Error ? failure.message : String(failure || 'UnixFS path validation failed')
	pathValidation.value = {
		generation: snapshot.generation,
		path: snapshot.path,
		root: snapshot.root,
		status: 'failed',
		treeState: snapshot.treeState
	}
}

async function openVerifiedFileRoute(snapshot, routeValidation, content) {
	if (!workspaceSnapshotMatches(snapshot)) {
		return
	}
	const routePath = snapshot.path
	const parentPath = pathParent(routePath)
	const parentDirectory = (routeValidation.directories || []).find(
		(directory) => normalizeOptionalPath(directory.path) === parentPath
	)
	const parentSnapshot = await loadRoot(parentPath, {
		syncURL: false,
		content: parentDirectory?.manifest,
		preservePendingTree: true
	})
	if (!parentSnapshot || !workspaceSnapshotMatches(parentSnapshot)) {
		return
	}
	await previewFile(
		{
			name: pathBasename(routePath),
			path: routePath,
			kind: 'file',
			storageKind: content.storageKind,
			key: content.key,
			payload: content.payload,
			size: content.bytes.byteLength,
			error: ''
		},
		{ syncURL: false, content }
	)
}


function captureTreeState() {
	return Object.freeze({
		directoryCache: { ...directoryCache.value },
		loadedTreeDirectories: { ...loadedTreeDirectories.value },
		treeExpanded: { ...treeExpanded.value }
	})
}

function restoreTreeState(state) {
	if (!state) {
		return
	}
	directoryCache.value = { ...state.directoryCache }
	loadedTreeDirectories.value = { ...state.loadedTreeDirectories }
	treeExpanded.value = { ...state.treeExpanded }
}

function captureWorkspaceSnapshot(
	path,
	generation = rootNavigationGeneration,
	treeState = null
) {
	const scope = currentBucketScope()
	return Object.freeze({
		generation,
		baseURL: scope.baseURL,
		bucketID: scope.bucketID,
		apiKey: apiKey.value,
		layout: selectedBucket.value?.layout,
		root: root.value.trim(),
		path: normalizeOptionalPath(path),
		treeState,
		scope
	})
}

function workspaceSnapshotMatches(snapshot) {
	if (
		!componentActive ||
		!snapshot ||
		snapshot.generation !== rootNavigationGeneration ||
		snapshot.root !== root.value.trim() ||
		snapshot.path !== currentPath.value ||
		snapshot.apiKey !== apiKey.value ||
		snapshot.layout !== selectedBucket.value?.layout
	) {
		return false
	}
	return bucketScopeIsCurrent(snapshot.scope)
}

async function openWorkspacePath(nextPath = '', options = {}) {
	const routePath = normalizeOptionalPath(nextPath)
	if (!routePath) {
		await loadRoot('', options)
		return
	}
	await openAppRouteState(
		{
			bucketID: bucketID.value,
			path: routePath
		},
		options
	)
}

async function openAppRouteState(routeState, options = {}) {
  if (!routeState) {
    return
  }
  const routePath = normalizeOptionalPath(routeState.path)
	if (!routeState.bucketID) {
		bucketPickerOpen.value = true
		if (options.syncURL !== false) {
			syncBrowserLocation(options.history || 'replace')
		}
		return
	}
	const routeBucket = buckets.value.find(
		(candidate) => candidate.id === routeState.bucketID && bucketCanOpen(candidate)
	)
	if (!routeBucket) {
		bucketPickerOpen.value = true
		bucketStatus.value = 'The Bucket in this URL is not available to the current account.'
		syncBrowserLocation('replace')
		return
	}
	bucketPickerOpen.value = false
	if (routeBucket.id !== bucketID.value) {
		await openBucketWorkspace(routeBucket, routePath, {
			root: options.root,
			syncURL: false
		})
		if (options.syncURL !== false) {
			syncBrowserLocation(options.history || 'replace', routePath)
		}
		return
	}
	const restoredRoot = String(options.root || '').trim()
	if (restoredRoot && restoredRoot !== root.value.trim()) {
		localHead.value = restoredRoot === bucketHead.value?.root ? bucketHead.value : null
		root.value = restoredRoot
		verifiedPaths.value = {}
		entries.value = []
		resetTreeState()
		clearPreview()
		proofView.value = null
		bucketStatus.value = 'Using the version restored from this tab history.'
		persistProfile()
	}
  if (!root.value) {
    currentPath.value = ''
    entries.value = []
    resetTreeState()
    clearPreview()
    proofView.value = null
    if (options.syncURL !== false) {
      syncBrowserLocation(options.history || 'replace')
    }
    persistProfile()
    return
  }
  if (!routePath) {
    await loadRoot('', { syncURL: false })
    if (options.syncURL !== false) {
      syncBrowserLocation(options.history || 'replace')
    }
    return
  }
  busy.value = true
	let verificationTiming = null
  try {
		const request = {
			baseURL: baseURL.value,
			root: root.value,
			path: routePath,
			...gatewayAccess()
		}
		await requireSession()
		verificationTiming = startDirectoryVerificationTiming(routePath, 'route-content-request')
		const contentResult = await settleAsync(
			withDaemonTimeout('read route path', (signal) =>
				readContentBlob({ ...request, signal })
			)
		)
		if (contentResult.status === 'rejected') {
			throw contentResult.reason
		}
		markVerificationTiming(verificationTiming, 'requestCompletedAt')
		const routeValidationContext = { snapshot: null, directories: [] }
		const routeValidationFactory = () =>
			withDaemonTimeout('resolve UnixFS route type', async (signal) => {
				const routeType = await resolveUnixFSPathType({
					...request,
					signal,
					verifyDirectory: async (path, manifest) => {
						await verifyContentAndMark(path, manifest, { root: request.root })
						const directory = { path, manifest }
						routeValidationContext.directories.push(directory)
						if (
							routeValidationContext.snapshot &&
							workspaceSnapshotMatches(routeValidationContext.snapshot)
						) {
							cacheVerifiedRouteDirectories([directory], routeValidationContext.snapshot)
						}
					},
				})
				return { routeType, directories: routeValidationContext.directories }
			})
		busy.value = false
		await loadRoot(routePath, {
			syncURL: false,
			content: contentResult.value,
			deferExplorerHydration: true,
			routeContent: contentResult.value,
			routeValidationContext,
			routeValidationFactory,
			verificationTiming
		})
		if (options.syncURL !== false) {
			syncBrowserLocation(options.history || 'replace', routePath)
		}
		return
  } catch (err) {
		finishDirectoryVerificationTiming(verificationTiming, 'failed', err)
    busy.value = false
    error.value = err instanceof Error ? err.message : String(err)
    if (options.syncURL !== false) {
      syncBrowserLocation(options.history || 'replace', routePath)
    }
    return
  }
}

async function refreshDirectory(
  snapshot = captureWorkspaceSnapshot(currentPath.value),
  prefetchedContent = null,
	options = {}
) {
  if (!workspaceSnapshotMatches(snapshot)) {
    return { loaded: false, loadedEntries: [] }
  }
	const directoryPath = snapshot.path
	const verificationID = ++directoryVerificationSequence
	let directoryParsed = false
	directoryVerification.value = null
  error.value = ''
  clearPreview()
  proofView.value = null
  try {
    await requireSession()
    const { manifest, loadedEntries } = await loadDirectoryEntries(directoryPath, {
      snapshot,
      content: prefetchedContent
    })
		markVerificationTiming(options.verificationTiming, 'requestCompletedAt')
		directoryParsed = true
    if (!manifest.authentication) {
      throw new Error('directory response did not include ProofList material')
    }
		if (!workspaceSnapshotMatches(snapshot)) {
			return { loaded: false, loadedEntries: [] }
		}
		// Render the untrusted directory names immediately, but keep the workspace
		// locked and uncached until local proof and payload verification succeeds.
		entries.value = loadedEntries
		directoryVerification.value = {
			id: verificationID,
			path: directoryPath,
			root: snapshot.root
		}
		proofView.value = {
			path: directoryPath,
			kind: 'dir',

      authentication: manifest.authentication,
			pending: true,
			verification: null
		}
		await nextTick()
		if (!workspaceSnapshotMatches(snapshot)) {
			return { loaded: false, loadedEntries: [] }
		}
    const verification = await verifyContentAndMark(
			directoryPath,
			manifest,
			snapshot,
			options.verificationTiming
		)
		if (!workspaceSnapshotMatches(snapshot)) {
			return { loaded: false, loadedEntries: [] }
		}
    proofView.value = {
      path: directoryPath,
      kind: 'dir',

      authentication: manifest.authentication,
			pending: false,
      verification
    }
		return { loaded: true, loadedEntries, directoryParsed }
  } catch (err) {
		if (workspaceSnapshotMatches(snapshot)) {
			entries.value = []
			proofView.value = null
			if (!options.suppressError) {
				error.value = err instanceof Error ? err.message : String(err)
			}
		}
		return { loaded: false, loadedEntries: [], directoryParsed, error: err }
  } finally {
		if (directoryVerification.value?.id === verificationID) {
			directoryVerification.value = null
		}
  }
}

async function loadDirectoryEntries(path, options = {}) {
  const directoryPath = normalizeOptionalPath(path)
	const request = options.snapshot
		? {
				baseURL: options.snapshot.baseURL,
				bucketID: options.snapshot.bucketID,
				apiKey: options.snapshot.apiKey,
				layout: options.snapshot.layout,
				contentCache: verifiedContentCache,
				root: options.snapshot.root
			}
		: {
				baseURL: baseURL.value,
				...gatewayAccess(),
				root: root.value
			}
  const manifest = await withDaemonTimeout('read directory', (signal) =>
    readDirectory({
			...request,
      path: directoryPath,
      signal,
      content: options.content
    })
  )
  const loadedEntries = manifest.entries.map((entry) => lazyDirectoryEntry(directoryPath, entry))
  return {
    manifest,
    loadedEntries: loadedEntries.sort(compareEntries)
  }
}

function lazyDirectoryEntry(directoryPath, manifestEntry) {
  const name = manifestEntry.name
  const path = joinMaltPath(directoryPath, name)
  return {
    name,
    path,
    kind: manifestEntry.type || knownWriteKind(path),
    storageKind: '',
    key: '',
    payload: '',
    size: null,
    error: ''
  }
}

function knownWriteKind(path) {
  const result = uploadResult.value
  const selectedRoot = String(root.value || '').trim()
  const resultRoot = String(result?.mainRoot || result?.candidateRoot || '').trim()
  if (!result?.selected || !selectedRoot || selectedRoot !== resultRoot) {
    return 'unknown'
  }
  const cleanPath = normalizeOptionalPath(path)
  const write = (result.files || []).find(
    (item) => normalizeOptionalPath(item?.path) === cleanPath
  )
  if (write?.kind === 'directory' || write?.kind === 'dir') {
    return 'dir'
  }
  if (write?.kind === 'file') {
    return 'file'
  }
  return 'unknown'
}

function invalidateTreeDirectoryTransientState() {
	treeDirectoryLoadTasks.clear()
	treeDirectoryLoading.value = {}
	treeDirectoryErrors.value = {}
}

function advanceTreeNavigationGeneration() {
	rootNavigationGeneration += 1
	invalidateTreeDirectoryTransientState()
	return rootNavigationGeneration
}

function resetTreeState() {
	advanceTreeNavigationGeneration()
	rootNavigationActive.value = false
	directoryVerificationSequence += 1
	directoryVerification.value = null
	pathValidation.value = null
  directoryCache.value = {}
  loadedTreeDirectories.value = {}
  treeExpanded.value = { '': true }
}

function cacheDirectoryEntries(path, nextEntries) {
  const cleanPath = normalizeOptionalPath(path)
  directoryCache.value = {
    ...directoryCache.value,
    [cleanPath]: nextEntries
  }
  loadedTreeDirectories.value = {
    ...loadedTreeDirectories.value,
    [cleanPath]: true
  }
  if (!Object.prototype.hasOwnProperty.call(treeExpanded.value, cleanPath)) {
    treeExpanded.value = {
      ...treeExpanded.value,
      [cleanPath]: true
    }
  }
}

function explorerDirectoryPaths(path) {
	const paths = ['']
	const segments = normalizeOptionalPath(path).split('/').filter(Boolean)
	let cursor = ''
	for (const segment of segments) {
		cursor = joinMaltPath(cursor, segment)
		paths.push(cursor)
	}
	return paths
}

function treeDirectoryTaskKey(path, snapshot) {
	return [
		snapshot.generation,
		snapshot.root,
		snapshot.bucketID,
		snapshot.path,
		normalizeOptionalPath(path)
	].join('\n')
}

function setTreeDirectoryLoading(path, token = '') {
	const directoryPath = normalizeOptionalPath(path)
	const next = { ...treeDirectoryLoading.value }
	if (token) {
		next[directoryPath] = token
	} else {
		delete next[directoryPath]
	}
	treeDirectoryLoading.value = next
}

function setTreeDirectoryError(path, failure = null) {
	const directoryPath = normalizeOptionalPath(path)
	const next = { ...treeDirectoryErrors.value }
	if (failure) {
		next[directoryPath] = failure instanceof Error ? failure.message : String(failure)
	} else {
		delete next[directoryPath]
	}
	treeDirectoryErrors.value = next
}

async function loadVerifiedTreeDirectory(path, snapshot) {
	const directoryPath = normalizeOptionalPath(path)
	if (!workspaceSnapshotMatches(snapshot)) {
		return false
	}
	if (loadedTreeDirectories.value[directoryPath]) {
		return true
	}
	const taskKey = treeDirectoryTaskKey(directoryPath, snapshot)
	const existingTask = treeDirectoryLoadTasks.get(taskKey)
	if (existingTask) {
		return existingTask
	}
	const token = String(++treeDirectoryLoadSequence)
	setTreeDirectoryLoading(directoryPath, token)
	setTreeDirectoryError(directoryPath)
	const task = (async () => {
		try {
			await requireSession()
			const { manifest, loadedEntries } = await loadDirectoryEntries(directoryPath, {
				snapshot
			})
			if (!workspaceSnapshotMatches(snapshot)) {
				return false
			}
			if (!manifest.authentication) {
				throw new Error('directory response did not include ProofList material')
			}
			await verifyContentAndMark(
				directoryPath,
				manifest,
				snapshot,
				null,
				withExplorerVerifier
			)
			if (!workspaceSnapshotMatches(snapshot)) {
				return false
			}
			cacheDirectoryEntries(directoryPath, loadedEntries)
			return true
		} catch (err) {
			if (
				workspaceSnapshotMatches(snapshot) &&
				treeDirectoryLoading.value[directoryPath] === token
			) {
				setTreeDirectoryError(directoryPath, err)
			}
			throw err
		} finally {
			if (treeDirectoryLoadTasks.get(taskKey) === task) {
				treeDirectoryLoadTasks.delete(taskKey)
			}
			if (treeDirectoryLoading.value[directoryPath] === token) {
				setTreeDirectoryLoading(directoryPath)
			}
		}
	})()
	treeDirectoryLoadTasks.set(taskKey, task)
	return task
}

async function hydrateExplorerRoute(path, snapshot) {
	for (const directoryPath of explorerDirectoryPaths(path)) {
		if (!workspaceSnapshotMatches(snapshot)) {
			return
		}
		if (loadedTreeDirectories.value[directoryPath]) {
			continue
		}
		try {
			const loaded = await loadVerifiedTreeDirectory(directoryPath, snapshot)
			if (!loaded) {
				return
			}
		} catch {
			return
		}
	}
}

function seedTreePath(path) {
  const segments = normalizeOptionalPath(path).split('/').filter(Boolean)
  if (segments.length === 0) {
    return
  }

  const nextCache = { ...directoryCache.value }
  let parentPath = ''
  let cursor = ''
	for (const segment of segments) {
		cursor = joinMaltPath(cursor, segment)
		const parentEntries = nextCache[parentPath] || []
		if (
			!loadedTreeDirectories.value[parentPath] &&
			!parentEntries.some((entry) => entry.path === cursor)
		) {
      nextCache[parentPath] = [
        ...parentEntries,
        {
          name: segment,
          path: cursor,
          kind: 'dir',
          storageKind: '',
          key: '',
          payload: '',
          size: null,
          error: ''
        }
      ].sort(compareEntries)
    }
    parentPath = cursor
  }
  directoryCache.value = nextCache
}

function expandTreeAncestors(path) {
  const next = { ...treeExpanded.value, '': true }
  const segments = normalizeOptionalPath(path).split('/').filter(Boolean)
  let cursor = ''
  for (const segment of segments) {
    cursor = joinMaltPath(cursor, segment)
    next[cursor] = true
  }
  treeExpanded.value = next
}

function buildTreeRows(parentEntries, depth) {
  const rows = []
  for (const entry of parentEntries) {
    const expanded = Boolean(treeExpanded.value[entry.path])
    rows.push({
      entry,
      depth,
      expanded
    })
    if (entry.kind === 'dir' && expanded) {
      rows.push(...buildTreeRows(directoryCache.value[entry.path] || [], depth + 1))
    }
  }
  return rows
}

function treeRowStyle(depth) {
  const level = Number.isFinite(depth) ? Math.max(0, depth) : 0
  return {
    '--tree-indent': `${treeIndentBasePx + level * treeIndentStepPx}px`
  }
}

async function openRootDirectory() {
  if (!displayPath.value) {
    return
  }
  await loadRoot('')
}

async function openParentDirectory() {
  if (!currentPath.value) {
    return
  }
  await loadRoot(pathParent(currentPath.value))
}

async function openBreadcrumbPath(crumb) {
  if (crumb.path === displayPath.value) {
    return
  }
  await loadRoot(crumb.path)
}

async function copyPreviewContent() {
  if (!canCopyPreviewContent.value || typeof navigator === 'undefined' || !navigator.clipboard) {
    return
  }
  error.value = ''
  try {
    await navigator.clipboard.writeText(preview.value.body)
    showCopyFeedback()
  } catch (err) {
    resetCopyFeedback()
    error.value = err instanceof Error ? err.message : String(err)
  }
}

function showCopyFeedback() {
  window.clearTimeout(copyFeedbackTimer)
  copyFeedbackVisible.value = true
  copyFeedbackTimer = window.setTimeout(() => {
    copyFeedbackVisible.value = false
  }, copyFeedbackDurationMs)
}

function resetCopyFeedback() {
  window.clearTimeout(copyFeedbackTimer)
  copyFeedbackTimer = 0
  copyFeedbackVisible.value = false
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
    canWriteBucket.value &&
    !accountPanel.value &&
    !interactionBusy.value
  )
}

function schedulePageDragReset() {
  window.clearTimeout(dragResetTimer)
  dragResetTimer = window.setTimeout(() => {
    dragDepth.value = 0
    dropActive.value = false
  }, 160)
}

function cancelPageDrag() {
  window.clearTimeout(dragResetTimer)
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

function currentAppRouteState() {
  if (typeof window === 'undefined') {
    return null
  }
  const appBasePath = withBase('/')
  const routeState = parseAppStatePath(appBasePath, window.location.pathname)
  if (routeState && !routeState.bucketID) {
    const fallbackRoute = consumeAppFallbackRoute(appBasePath)
    if (fallbackRoute?.bucketID) {
      return fallbackRoute
    }
  }
  return routeState
}

function consumeAppFallbackRoute(appBasePath) {
  try {
    const raw = window.sessionStorage.getItem(appFallbackStorageKey)
    if (!raw) {
      return null
    }
    const routeState = parseAppFallbackRoute(appBasePath, raw)
    window.sessionStorage.removeItem(appFallbackStorageKey)
    return routeState
  } catch {
    return null
  }
}

function syncBrowserLocation(mode = 'push', pathOverride = currentPath.value) {
  if (!componentActive || typeof window === 'undefined') {
    return
  }
	const workspaceVisible = Boolean(selectedBucket.value) && !bucketPickerOpen.value
  const state = workspaceVisible
		? {
				bucketID: bucketID.value.trim(),
				root: root.value.trim(),
				path: normalizeOptionalPath(pathOverride)
			}
		: { bucketID: '', root: '', path: '' }
  const url = new URL(window.location.href)
  url.pathname = buildAppStatePath(withBase('/'), state.bucketID, state.path)
  url.search = ''
  url.hash = ''
  if (
    mode !== 'replace' &&
    url.pathname === window.location.pathname &&
    !window.location.search &&
    !window.location.hash
  ) {
    return
  }
  if (mode === 'replace') {
    window.history.replaceState(state, '', url)
    return
  }
  window.history.pushState(state, '', url)
}

async function handleAppPopState(event) {
  if (!signedIn.value) {
    return
  }
  const routeState = currentAppRouteState()
  if (!routeState) {
    return
  }
  const historyState = event?.state
	const restoredRoot =
		historyState?.bucketID === routeState.bucketID &&
		normalizeOptionalPath(historyState?.path) === normalizeOptionalPath(routeState.path)
			? String(historyState.root || '').trim()
			: ''
  if (navigationBusy.value || !canLeaveApp()) {
    syncBrowserLocation('replace')
    return
  }
  routeNavigationActive.value = true
  try {
    await openAppRouteState(routeState, { syncURL: false, root: restoredRoot })
  } finally {
    routeNavigationActive.value = false
  }
}

async function beginFolderCreate() {
	if (!canWriteBucket.value || interactionBusy.value) return
	error.value = ''
	folderNameDraft.value = ''
	folderCreateOpen.value = true
	await nextTick()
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
	clearPreview()
	openMenuPath.value = ''
	try {
		const uploadContext = captureUploadContext()
		await enqueueBucketWriteIntents(uploadContext, [{
			kind: 'delete-path',
			path: target.path,
			expectedKind: target.kind
		}])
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
	clearPreview()
	openMenuPath.value = ''
	uploadStatus.value = ''
	try {
		const folderName = immediateFolderName(folderNameDraft.value)
		const uploadContext = captureUploadContext()
		const folderPath = targetUploadPath(folderName, uploadContext.path)
		await enqueueBucketWriteIntents(uploadContext, [{
			kind: 'create-directory',
			path: folderPath
		}])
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
  if (entry.kind !== 'file') return kindLabel(entry)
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
    .map((item) =>
      typeof item.webkitGetAsEntry === 'function' ? item.webkitGetAsEntry() : null
    )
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
	const scope = currentBucketScope()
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
    contentCache: verifiedContentCache,
    verifyExistingContent: (existingPath, payload, signal) => verifiedContentCache.verify(
      { root: writeBaseRoot, path: existingPath, layout: access.layout, payload },
      (candidate, local) => withLocalVerifier(signal, provider => verifyAuthenticatedContent({
        payload: candidate, local, expectedRoot: writeBaseRoot, expectedPath: existingPath, layout: access.layout, provider, signal
      }))
    ),
    verifyExistingResolve: (existingPath, stat, signal) => verifyStatResolve(stat, writeBaseRoot, signal, existingPath, access.layout)
  }
}


async function verifyStatResolve(stat, expectedRoot, signal, expectedPath = '', layout = unixFSLayoutFlatV1) {
  return withLocalVerifier(signal, (provider) => verifyAuthenticatedStat({ stat, expectedRoot, expectedPath, layout, provider, signal }))
}


async function publishUnixFSWrites({
	mergePolicy,
	uploadContext,
	currentRoot,
	writes,
	writerBinding,
	successMessage,
	conflictMessage,
	localMessage
}) {
	const {
		root: materializationRoot,
		scope: materializationScope,
		base: bucketBase
	} = uploadContext
	uploadResult.value = {
		baseRoot: materializationRoot,
		candidateRoot: currentRoot,
		newRoot: currentRoot,
		mainRoot: '',
		selected: false,
		files: writes
	}
	const finalWrite = writes.findLast(write => writerTransactionID(write))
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
		persistProfile()
		confirmBrowserWriterSession(writerBinding)
		return { status: 'unchanged', observedHead: bucketHead.value }
	}
	let publication = null
	if (bucketConfigured.value) {
		assertBucketScope({ scope: materializationScope }, currentBucketScope())
		const pushed = await pushUploadedCandidate(currentRoot, bucketBase, finalTransactionID, finalWrite, writes, mergePolicy)
		publication = pushed
		uploadResult.value = {
			...uploadResult.value,
			mainRoot: pushed.observedHead.root,
			gatewayPush: pushed
		}
		if (pushed.status === 'branched') {
			invalidateBrowserWriterSession(writerBinding)
			uploadStatus.value = conflictMessage(pushed)
		} else {
			acceptBrowserWriterSessionHead(writerBinding, uploadContext, pushed)
			uploadResult.value = { ...uploadResult.value, selected: true }
			const completedMessage = pushed.status === 'merged'
				? 'Gateway merged your changes into main.'
				: successMessage(pushed)
			uploadStatus.value = 'Refreshing and verifying the uploaded directory…'
			await selectPublishedHead(pushed, currentRoot)
			confirmBrowserWriterSession(writerBinding)
			showTransientUploadSuccess(completedMessage)
		}
	} else {
		invalidateBrowserWriterSession(writerBinding)
		uploadStatus.value = localMessage
	}
	persistProfile()
	return publication
}

async function uploadDropped(uploadItems, uploadContext) {
  error.value = ''
  uploadResult.value = null
  proofView.value = null
  clearPreview()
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
		const {
			path: materializationPath,
			scope: materializationScope
		} = uploadContext
		await requireSession('write',materializationScope)
		const transactionFiles = uploadItems.map((item) => {
			assertBucketScope({ scope: materializationScope }, currentBucketScope())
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
	const transaction = files.length ? await withDaemonTimeout(
		`upload ${files.length} item${files.length === 1 ? '' : 's'}`,
		(signal) => uploadUnixFSPayloads({
			...context.access, files, signal,
			onPhase: (phase) => updateUploadPhaseStatus(phase, writeIngressStatus)
		}),
		uploadRequestTimeoutMs
	) : []
	const puts = transaction.map(({ path, payloadCID }) => ({ kind: 'put-file', path, payloadCID }))
	if (puts.length || deletions.length) await enqueueBucketWriteIntents(context, [...puts, ...deletions])
}

function updateUploadPhaseStatus(status = {}, target = uploadStatus) {
	const { phase, kind, index, total, path, backend, count } = status
	reportWriterTransactionTiming(status)
	const position =
		Number.isSafeInteger(index) && Number.isSafeInteger(total)
			? `${index + 1}/${total}`
			: ''
	switch (phase) {
	case 'preparing':
		target.value = 'Preparing upload…'
		break
	case 'reading-file':
		target.value = `Reading ${position}: ${path}`
		break
	case 'uploading-cas':
		if (kind === 'file') {
			target.value = `Uploading CAS ${position}: ${path}`
		} else if (kind === 'file-batch') {
			const first = Number.isSafeInteger(index) ? index + 1 : 1
			const last = Number.isSafeInteger(count) ? first + count - 1 : first
			target.value = `Uploading CAS ${first}–${last}/${total}…`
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
		target.value = `Prepared the queued transaction for ${String(backend || '').toUpperCase()} computation.`
		break
	case 'computing-root':
		target.value = `Computing the new ${String(backend || '').toUpperCase()} root commitment…`
		break
	case 'root-computed':
		target.value = `Computed the new ${String(backend || '').toUpperCase()} root commitment.`
		break
	case 'submitting-root':
		target.value = 'Submitting the new root materialization…'
		break
	case 'validating-root':
		target.value = 'Validating the new root receipt…'
		break
	}
}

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
	resetTreeState()
	clearPreview()
	proofView.value = null
	syncBrowserLocation('replace')
	persistProfile()
	await loadRoot(currentPath.value, { history: 'replace' })
}

async function openCandidateRoot() {
  const candidate = String(uploadResult.value?.candidateRoot || '').trim()
  if (!candidate || uploadResult.value?.selected) {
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
  await loadRoot(entry.path, options)
}

async function openEntry(entry, options = {}) {
  openMenuPath.value = ''
	closeFolderCreate()
	closeEntryDelete()
	if (
		!entry ||
		normalizeOptionalPath(entry.path) === normalizeOptionalPath(displayPath.value)
	) {
		return
	}
  if (entry.kind === 'unknown') {
    error.value = ''
    busy.value = true
    let content
    try {
      await requireSession()
      content = await withDaemonTimeout('read path', (signal) =>
        readContentBlob({
          baseURL: baseURL.value,
          ...gatewayAccess(),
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
  if (snapshot && !workspaceSnapshotMatches(snapshot)) {
    return null
  }
  if (!options.silent) {
    error.value = ''
    busy.value = true
  }
  try {
		await requireSession()
		if (snapshot && !workspaceSnapshotMatches(snapshot)) return null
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
					...gatewayAccess(),
					root: root.value
				}
    const stat = await withDaemonTimeout('stat path', (signal) =>
			statPath({ ...request, path: entry.path, signal })
    )
		if (snapshot && !workspaceSnapshotMatches(snapshot)) {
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
		if (snapshot && !workspaceSnapshotMatches(snapshot)) {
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
    (items || []).map((item) => (item.path === nextEntry.path ? nextEntry : item)).sort(compareEntries)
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

async function toggleTreeDirectory(entry) {
  if (!entry) {
    return
  }
  const path = normalizeOptionalPath(entry.path)
  const snapshot = captureWorkspaceSnapshot(currentPath.value)
  if (entry.kind === 'unknown') {
		const token = String(++treeDirectoryLoadSequence)
		setTreeDirectoryLoading(path, token)
		setTreeDirectoryError(path)
		try {
			entry = await statEntry(entry, { silent: true, snapshot })
			if (!workspaceSnapshotMatches(snapshot)) {
				return
			}
			if (!entry || entry.kind === 'unknown') {
				setTreeDirectoryError(path, entry?.error || 'path type could not be resolved')
				return
			}
		} finally {
			if (treeDirectoryLoading.value[path] === token) {
				setTreeDirectoryLoading(path)
			}
		}
  }
  if (!entry || entry.kind !== 'dir') {
    return
  }
  const expanded = Boolean(treeExpanded.value[path])
  const hasLoadError = Boolean(treeDirectoryErrors.value[path])
  if (expanded && !hasLoadError) {
    treeExpanded.value = {
      ...treeExpanded.value,
      [path]: false
    }
    return
  }
  treeExpanded.value = {
    ...treeExpanded.value,
    [path]: true
  }
  if (loadedTreeDirectories.value[path]) {
    return
  }
  try {
    await loadVerifiedTreeDirectory(path, snapshot)
    void hydrateExplorerRoute(currentPath.value, snapshot)
  } catch {
    // The row keeps its own retryable error state; current content remains usable.
  }
}

async function previewFile(entry, options = {}) {
  openMenuPath.value = ''
  if (entry.kind !== 'file') {
    return
  }
  error.value = ''
  proofView.value = null
  clearPreview()
  if (options.syncURL !== false) {
    syncBrowserLocation(options.history || 'push', entry.path)
  }
  busy.value = true
  try {
    await requireSession()
    const payload = options.content ??
      await withDaemonTimeout('read file', (signal) =>
        readContentBlob({
          baseURL: baseURL.value,
          ...gatewayAccess(),
          root: root.value,
          path: entry.path,
          signal
        })
      )
    if (!payload.authentication) {
      throw new Error('file response did not include ProofList material')
    }
		const verification = options.verification ??
			await verifyContentAndMark(entry.path, payload, null, options.verificationTiming)
    proofView.value = {
      path: entry.path,
      kind: 'file',

      authentication: payload.authentication,
      verification
    }
    const blob = payload.blob
    const contentType = payload.contentType || blob.type || ''
    if (isMarkdownPreview(entry.name, contentType, blob.size)) {
      const body = await blob.text()
      const language = inferPreviewLanguage(entry.name, contentType) || 'markdown'
      showPreview({
        path: entry.path,
        name: entry.name,
        kind: 'markdown',
        language,
        contentType,
        size: blob.size,
        body,
        markup: renderMarkdown(body),
        codeMarkup: highlightCode(body, language)
      })
      return
    }
    if (isImagePreview(entry.name, contentType)) {
      showPreview({
        path: entry.path,
        name: entry.name,
        kind: 'image',
        contentType,
        size: blob.size,
        url: URL.createObjectURL(blob)
      })
      return
    }
    if (isVideoPreview(entry.name, contentType)) {
      showPreview({
        path: entry.path,
        name: entry.name,
        kind: 'video',
        contentType,
        size: blob.size,
        url: URL.createObjectURL(blob)
      })
      return
    }
    if (isAudioPreview(entry.name, contentType)) {
      showPreview({
        path: entry.path,
        name: entry.name,
        kind: 'audio',
        contentType,
        size: blob.size,
        url: URL.createObjectURL(blob)
      })
      return
    }
    if (isPDFPreview(entry.name, contentType)) {
      showPreview({
        path: entry.path,
        name: entry.name,
        kind: 'pdf',
        contentType,
        size: blob.size,
        url: URL.createObjectURL(blob.slice(0, blob.size, 'application/pdf'))
      })
      return
    }
    if (isTextPreview(entry.name, contentType, blob.size)) {
      const body = await blob.text()
      const language = inferPreviewLanguage(entry.name, contentType)
      showPreview({
        path: entry.path,
        name: entry.name,
        kind: 'text',
        language,
        contentType,
        size: blob.size,
        body,
        codeMarkup: highlightCode(body, language)
      })
      return
    }
    showPreview({
      path: entry.path,
      name: entry.name,
      kind: 'binary',
      contentType,
      size: blob.size
    })
  } catch (err) {
    error.value = err instanceof Error ? err.message : String(err)
  } finally {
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
  try {
    await requireSession()
    const payload = await withDaemonTimeout('download file', (signal) =>
      readContentBlob({
		baseURL: baseURL.value,
		...gatewayAccess(),
		root: root.value,
        path: entry.path,
        signal
      })
    )
    if (!payload.authentication) {
      throw new Error('file response did not include ProofList material')
    }
    await verifyContentAndMark(entry.path, payload)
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
    busy.value = false
  }
}

async function showProof(target) {
  openMenuPath.value = ''
  error.value = ''
  proofView.value = null
  busy.value = true
  try {
    await requireSession()
    const path = target?.path ?? currentPath.value
    const payload = await withDaemonTimeout('read proof content', (signal) =>
      readContentBlob({ baseURL: baseURL.value, root: root.value, path, ...gatewayAccess(), signal })
    )
    const kind = target?.kind || (target?.path ? (payload.targetKind === 'prefix' ? 'dir' : 'file') : 'dir')
    if (!payload.authentication) {
      throw new Error('response did not include ProofList material')
    }
    const verification = await verifyContentAndMark(path, payload)
    proofView.value = {
      path,
      kind,

      authentication: payload.authentication,
      verification
    }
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
  } catch (err) {
    error.value = err instanceof Error ? err.message : String(err)
  } finally {
    busy.value = false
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
		beginEntryDelete(entry)
	} else if (action === 'open') {
    await openDirectory(entry)
  } else if (action === 'download') {
    await downloadFile(entry)
  }
}

async function verifyContentAndMark(
	path,
	payload,
	snapshot = null,
	timing = null,
	verifierRunner = withLocalVerifier
) {
	const verificationRoot = snapshot?.root || root.value.trim()
	return verifiedContentCache.verify(
		{ root: verificationRoot, path, layout: snapshot?.layout || selectedBucket.value?.layout, payload },
		(candidate, local) => verifyUncachedContentAndMark(path, candidate, snapshot, timing, verifierRunner, verificationRoot, local)
	).then((result) => {
		if (snapshot ? workspaceSnapshotMatches(snapshot) : root.value.trim() === verificationRoot) markVerification(path, true, verificationRoot)
		finishDirectoryVerificationTiming(timing, 'verified')
		return result
	}).catch((error) => {
		if (snapshot ? workspaceSnapshotMatches(snapshot) : root.value.trim() === verificationRoot) markVerification(path, false, verificationRoot)
		finishDirectoryVerificationTiming(timing, 'failed', error)
		throw error
	})
}

async function verifyUncachedContentAndMark(path, payload, snapshot, timing, verifierRunner, verificationRoot, local) {
  try {
    return await withDaemonTimeout('verify proof and payload locally', async (signal) => {
      markVerificationTiming(timing, 'localVerificationStartedAt')
      if (local) {
        return verifyAuthenticatedContent({ payload, expectedRoot: verificationRoot, expectedPath: path,
          layout: local.layout, local, signal })
      }
      return verifierRunner(signal, (provider) => {
        markVerificationTiming(timing, 'verifierStartedAt')
        return verifyAuthenticatedContent({ payload, expectedRoot: verificationRoot, expectedPath: path, layout: snapshot?.layout || selectedBucket.value?.layout, provider, signal,
          onPayloadVerification: () => markVerificationTiming(timing, 'payloadStartedAt') })
      })
    })
  } catch (error) {
    if (!snapshot || workspaceSnapshotMatches(snapshot)) markVerification(path, false, verificationRoot)
    finishDirectoryVerificationTiming(timing, 'failed', error)
    throw error
  }
}





async function withDaemonTimeout(label, operation, timeoutMs = daemonRequestTimeoutMs) {
	if (!componentActive) {
		throw new Error(`${label} cancelled because the page was closed`)
	}
  const controller = new AbortController()
	activeDaemonControllers.add(controller)
  const timeout = window.setTimeout(() => controller.abort(), timeoutMs)
  try {
    const result = await withVerifiedUnixFSAbsence(operation, withLocalVerifier, controller.signal)
		if (!componentActive) {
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
	if (!componentActive) return
  verifiedPaths.value = {
    ...verifiedPaths.value,
    [verificationKey(verificationRoot, path)]: Boolean(valid)
  }
  persistProfile()
}

function verificationState(path) {
  const key = verificationKey(root.value, path)
  if (!(key in verifiedPaths.value)) {
    return null
  }
  return verifiedPaths.value[key]
}

function verificationKey(rootValue, path) {
  return `${rootValue || ''}\n${normalizeOptionalPath(path)}`
}

function showPreview(nextPreview) {
  resetCopyFeedback()
  preview.value = nextPreview
  previewMode.value = nextPreview.kind === 'text' ? 'code' : 'preview'
  previewView.value = true
  if (nextPreview.body && (nextPreview.kind === 'markdown' || nextPreview.kind === 'text')) {
    void initializeSyntaxHighlighter()
  }
}

function proofViewMatches(path) {
  return proofView.value?.path === normalizeOptionalPath(path)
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
  resetCopyFeedback()
  if (preview.value?.url) {
    URL.revokeObjectURL(preview.value.url)
  }
  preview.value = null
  previewMode.value = 'code'
  previewView.value = false
}

function openVerifierPage() {
  if (typeof window === 'undefined' || !docsURL) return
  window.open(new URL('tools/verify', `${docsURL.replace(/\/+$/, '')}/`).toString(), '_blank', 'noopener,noreferrer')
}

async function downloadAuthenticationProof() {
  const selected = proofView.value
  let authentication = selected?.authentication
  if (!authentication) return
  // A local binding has no portable path proof. Obtain and verify one only
  // when the user explicitly requests the downloadable evidence.
  if (authentication.source === 'Writer ArcSet') {
    const snapshot = captureWorkspaceSnapshot(currentPath.value)
    busy.value = true
    try {
      await requireSession()
      if (!workspaceSnapshotMatches(snapshot)) return
      const stat = await withDaemonTimeout('fetch path proof', signal => statPath({
        ...snapshot, path: selected.path, signal
      }))
      await withDaemonTimeout('verify path proof', signal =>
        verifyStatResolve(stat, snapshot.root, signal, selected.path, snapshot.layout))
      if (!workspaceSnapshotMatches(snapshot) || proofView.value !== selected) return
      if (stat.key !== authentication.target || stat.payload !== authentication.payload) {
        throw new Error('Path proof differs from the verified Writer binding')
      }
      authentication = stat.authentication
      proofView.value = { ...selected, authentication }
    } catch (err) {
      if (workspaceSnapshotMatches(snapshot)) error.value = err instanceof Error ? err.message : String(err)
      return
    } finally {
      if (workspaceSnapshotMatches(snapshot)) busy.value = false
    }
  }
  const evidence = {}
  for (const name of ['node', 'payload', 'range']) {
    const pair = authentication[name]
    if (pair) evidence[name] = { request: pair.request, result: pair.result }
  }
  const url = URL.createObjectURL(new Blob([JSON.stringify(evidence, null, 2)], { type: 'application/json' }))
  const anchor = document.createElement('a')
  anchor.href = url; anchor.download = 'malt-authentication.json'; anchor.click()
  window.setTimeout(() => URL.revokeObjectURL(url), 1000)
}


function normalizeOptionalPath(path) {
  return String(path || '')
    .replace(/\\/g, '/')
    .split('/')
    .map((segment) => segment.trim())
    .filter(Boolean)
    .join('/')
}

async function initializeSyntaxHighlighter() {
  if (syntaxHighlighter.value) {
    return syntaxHighlighter.value
  }
  if (!syntaxHighlighterPromise) {
    syntaxHighlighterPromise = ensureCurrentConsoleRelease()
      .then(() => import('shiki'))
      .then(({ createHighlighter }) =>
        createHighlighter({
          themes: Object.values(syntaxThemes),
          langs: syntaxLanguages
        })
      )
      .then((highlighter) => {
        syntaxHighlighter.value = highlighter
        refreshPreviewRendering()
        return highlighter
      })
      .catch((err) => {
        console.warn('MALT syntax highlighting is unavailable', err)
        syntaxHighlighterPromise = null
        return null
      })
  }
  return syntaxHighlighterPromise
}

function refreshPreviewRendering() {
  if (!preview.value?.body) {
    return
  }
  const language =
    preview.value.language || inferPreviewLanguage(preview.value.name, preview.value.contentType)
  if (preview.value.kind === 'markdown') {
    preview.value = {
      ...preview.value,
      language: language || 'markdown',
      markup: renderMarkdown(preview.value.body),
      codeMarkup: highlightCode(preview.value.body, language || 'markdown')
    }
    return
  }
  if (preview.value.kind === 'text') {
    preview.value = {
      ...preview.value,
      language,
      codeMarkup: highlightCode(preview.value.body, language)
    }
  }
}

function createMarkdownRenderer() {
  const renderer = new MarkdownIt({
    breaks: false,
    html: false,
    linkify: true,
    typographer: false,
    highlight: highlightMarkdownFence
  })
  const defaultLinkOpen =
    renderer.renderer.rules.link_open ||
    ((tokens, idx, options, _env, self) => self.renderToken(tokens, idx, options))
  renderer.renderer.rules.link_open = (tokens, idx, options, env, self) => {
    const token = tokens[idx]
    token.attrSet('target', '_blank')
    token.attrSet('rel', 'noopener noreferrer')
    return defaultLinkOpen(tokens, idx, options, env, self)
  }
  return renderer
}

function renderMarkdown(source) {
  return markdownRenderer.render(String(source || ''))
}

function inferPreviewLanguage(name = '', contentType = '') {
  const cleanName = pathBasename(name).toLowerCase()
  const cleanContentType = String(contentType || '').toLowerCase()
  if (previewLanguageByFilename.has(cleanName)) {
    return previewLanguageByFilename.get(cleanName)
  }
  if (cleanContentType.includes('json')) {
    return 'json'
  }
  if (cleanContentType.includes('yaml') || cleanContentType.includes('yml')) {
    return 'yaml'
  }
  if (cleanContentType.includes('toml')) {
    return 'toml'
  }
  if (cleanContentType.includes('javascript')) {
    return 'javascript'
  }
  if (cleanContentType.includes('typescript')) {
    return 'typescript'
  }
  const extension = cleanName.includes('.') ? cleanName.split('.').pop() : ''
  return previewLanguageByExtension.get(extension) || ''
}

function highlightCode(source, language) {
  const text = String(source || '').replace(/\r\n/g, '\n')
  const normalizedLanguage = normalizePreviewLanguage(language)
  if (!syntaxHighlighter.value || !normalizedLanguage) {
    return plainCodeLineMarkup(text)
  }
  try {
    const html = syntaxHighlighter.value.codeToHtml(text, {
      lang: normalizedLanguage,
      themes: syntaxThemes,
      defaultColor: false
    })
    return extractShikiLines(html)
  } catch {
    return plainCodeLineMarkup(text)
  }
}

function highlightMarkdownFence(source, info) {
  const text = String(source || '').replace(/\r\n/g, '\n')
  const language = normalizePreviewLanguage(String(info || '').trim().split(/\s+/)[0])
  if (!syntaxHighlighter.value || !language) {
    return `<pre class="malt-app__markdown-code malt-app__plain-code"><code>${escapeHTML(text)}</code></pre>`
  }
  try {
    return syntaxHighlighter.value
      .codeToHtml(text, {
        lang: language,
        themes: syntaxThemes,
        defaultColor: false
      })
      .replace('<pre class="shiki', '<pre class="shiki malt-app__markdown-code')
  } catch {
    return `<pre class="malt-app__markdown-code malt-app__plain-code"><code>${escapeHTML(text)}</code></pre>`
  }
}

function normalizePreviewLanguage(language) {
  const raw = String(language || '')
    .replace(/^language-/, '')
    .trim()
    .toLowerCase()
  if (!raw) {
    return ''
  }
  const aliased = previewLanguageAliases.get(raw) || raw
  return syntaxLanguageSet.has(aliased) ? aliased : ''
}

function extractShikiLines(html) {
  if (typeof DOMParser !== 'undefined') {
    const document = new DOMParser().parseFromString(html, 'text/html')
    const lines = Array.from(document.querySelectorAll('.line')).map(
      (line) => line.innerHTML || '&nbsp;'
    )
    if (lines.length > 0) {
      return lines
    }
  }
  const code = String(html).match(/<code>([\s\S]*)<\/code>/)?.[1] || ''
  if (!code) {
    return []
  }
  return code.split('\n').map((line) => {
    const content = line.replace(/^<span class="line">/, '').replace(/<\/span>$/, '')
    return content || '&nbsp;'
  })
}

function plainCodeLineMarkup(source) {
  return String(source || '')
    .replace(/\r\n/g, '\n')
    .split('\n')
    .map((line) => escapeHTML(line) || '&nbsp;')
}

function escapeHTML(source) {
  return String(source || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;')
}

function isMarkdownPreview(name, contentType, size) {
  if (size > 1024 * 1024) {
    return false
  }
  return /markdown/i.test(contentType) || /\.(md|markdown)$/i.test(name)
}

function isTextPreview(name, contentType, size) {
  if (size > 512 * 1024) {
    return false
  }
  const cleanName = pathBasename(name)
  const cleanContentType = String(contentType || '').toLowerCase()
  if (/^(go\.mod|go\.sum|Dockerfile|Makefile)$/i.test(cleanName)) {
    return true
  }
  if (cleanContentType.startsWith('text/') || cleanContentType.includes('json')) {
    return true
  }
  return /\.(txt|md|json|js|ts|tsx|jsx|go|rs|c|h|cc|cpp|cxx|hpp|py|css|html|xml|yaml|yml|toml|sh|bash|zsh)$/i.test(name)
}

function isImagePreview(name, contentType) {
  return contentType.startsWith('image/') || /\.(png|jpe?g|gif|webp|svg)$/i.test(name)
}

function isVideoPreview(name, contentType) {
  return contentType.startsWith('video/') || /\.(mp4|webm|ogv|mov|m4v)$/i.test(name)
}

function isAudioPreview(name, contentType) {
  return contentType.startsWith('audio/') || /\.(mp3|wav|ogg|oga|m4a|flac)$/i.test(name)
}

function isPDFPreview(name, contentType) {
  return contentType === 'application/pdf' || /\.pdf$/i.test(name)
}

function kindLabel(entry) {
  if (entry.kind === 'unknown') {
    return 'Load entry'
  }
  if (entry.kind === 'dir') {
    return 'Folder'
  }
  if (entry.kind === 'file') {
    return 'File'
  }
  return 'Unknown'
}

function entryKindOrder(entry) {
  if (entry.kind === 'dir') {
    return 0
  }
  if (entry.kind === 'file') {
    return 1
  }
  return 2
}

function compareEntries(left, right) {
  const kindDiff = entryKindOrder(left) - entryKindOrder(right)
  if (kindDiff !== 0) {
    return kindDiff
  }
  return entryNameCollator.compare(left.name, right.name)
}

function formatSize(size) {
  if (size == null) {
    return ''
  }
  if (size < 1024) {
    return `${size} B`
  }
  if (size < 1024 * 1024) {
    return `${(size / 1024).toFixed(1)} KB`
  }
  return `${(size / 1024 / 1024).toFixed(1)} MB`
}

function formatTier(tier) {
  return {
    free_10mb: 'Free · 10 MiB',
    standard_10gb: 'Standard · 10 GiB',
    pro_1tb: 'Pro · 1 TiB'
  }[String(tier || '')] || String(tier || '—')
}

</script>

<template>
  <section
    class="malt-app"
    :class="{ 'is-login': !signedIn, 'is-dropping': dropActive }"
    aria-label="MALT app"
  >
    <section v-if="!signedIn" class="malt-app__login" aria-label="Account access">
      <div class="malt-app__login-brand">
        <div class="malt-app__login-name">
          <img src="../assets/malt-wordmark.svg" alt="MALT" width="98" height="24" />
          <span>Console</span>
        </div>
        <svg class="malt-app__login-art" viewBox="0 0 480 450" aria-hidden="true">
          <g stroke="#111215" stroke-linejoin="round" stroke-width="2">
            <path d="M38 304 240 405 442 304M38 148V304M442 148V304M240 249V405"
              fill="none" stroke-dasharray="3 6" />
            <g v-for="offset in [144, 72, 0]" :key="offset" :transform="`translate(0 ${offset})`">
              <path d="M40 135v18l200 100 200-100v-18L240 235Z" fill="#111215" />
              <path d="M40 135 240 35l200 100-200 100Z" :fill="offset ? '#ceff62' : '#faffed'" />
              <path d="M70 159l8 4m9 4.5 8 4m9 4.5 8 4" stroke="#ceff62" stroke-width="4" />
            </g>
          </g>
          <image href="../assets/malt-mark.svg" width="120" height="120" transform="matrix(1 .5 -1 .5 240 75)" />
        </svg>
      </div>

      <div class="malt-app__login-panel">
        <h1>{{ authView === 'login' ? 'Sign in to MALT' : 'Create account' }}</h1>
        <p class="malt-app__login-switch">
          {{ authView === 'login' ? 'New to MALT?' : 'Already have an account?' }}
          <button
            type="button"
            :disabled="interactionBusy"
            @click="authView = authView === 'login' ? 'register' : 'login'; error = ''"
          >
            {{ authView === 'login' ? 'Register' : 'Sign in' }}
          </button>
        </p>

        <form v-if="authView === 'login'" class="malt-app__auth-form" @submit.prevent="submitAccountLogin">
          <label>
            <span>Email or username</span>
            <input
              v-model="loginInput"
              :disabled="interactionBusy"
              autocomplete="username"
              autocapitalize="none"
              spellcheck="false"
              maxlength="254"
              required
            />
          </label>
          <label>
            <span>Password</span>
            <input
              v-model="passwordInput"
              :disabled="interactionBusy"
              type="password"
              autocomplete="current-password"
              maxlength="1024"
              required
            />
          </label>
          <button type="submit" :disabled="interactionBusy">
            {{ busy ? 'Signing in…' : 'Sign in' }}
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true">
              <path d="M3 12h17m-7-7 7 7-7 7" />
            </svg>
          </button>
          <template v-if="canUsePasskeys">
            <div class="malt-app__login-divider">or</div>
            <button type="button" :disabled="interactionBusy" @click="submitPasskeyLogin">
              <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true">
                <circle cx="8.5" cy="6.5" r="3.5" />
                <path d="M2 20v-1.5c0-6 7-6.5 10-5" />
                <circle cx="18" cy="12" r="3" />
                <path d="M18 15v7m0-4h3m-3 3h2" />
              </svg>
              Sign in with a passkey
            </button>
          </template>
        </form>

        <form v-else class="malt-app__auth-form" @submit.prevent="submitRegistration">
          <label>
            <span>Email</span>
            <input
              v-model="registrationEmail"
              :disabled="interactionBusy"
              type="email"
              autocomplete="email"
              spellcheck="false"
              maxlength="254"
              required
            />
          </label>
          <label>
            <span>Username</span>
            <input
              v-model="registrationUsername"
              :disabled="interactionBusy"
              autocomplete="username"
              autocapitalize="none"
              spellcheck="false"
              minlength="3"
              maxlength="64"
              title="Start with a letter or number. Use 3–64 letters, numbers, periods, underscores or hyphens."
              pattern="[A-Za-z0-9][A-Za-z0-9._\-]{2,63}"
              required
            />
          </label>
          <label>
            <span>Display name <small>(optional)</small></span>
            <input
              v-model="registrationDisplayName"
              :disabled="interactionBusy"
              autocomplete="name"
              maxlength="128"
            />
          </label>
          <label>
            <span>Password <small>(at least 10 characters)</small></span>
            <input
              v-model="registrationPassword"
              :disabled="interactionBusy"
              type="password"
              autocomplete="new-password"
              minlength="10"
              maxlength="1024"
              required
            />
          </label>
          <button type="submit" :disabled="interactionBusy">
            {{ busy ? 'Creating account…' : 'Create account' }}
          </button>
        </form>

        <p v-if="error" class="malt-app__error" role="alert">{{ error }}</p>
      </div>
    </section>

    <template v-else>
      <header class="malt-app__topbar">
        <div class="malt-app__top-actions">
          <div class="brand-stamp"><img src="../assets/malt-wordmark.svg" width="76" alt="MALT" /></div>
          <span class="nav-separator" aria-hidden="true">/</span>
          <button type="button" class="home-link" :disabled="navigationBusy"
            :aria-current="bucketPickerOpen && !accountPanel ? 'page' : undefined" @click="toggleBucketPicker">
            Buckets
          </button>
          <template v-if="accountPanel || (selectedBucket && !bucketPickerOpen)">
            <span class="nav-separator" aria-hidden="true">/</span>
            <strong class="current-location">{{ accountPanel ? (accountPanel === 'profile' ? 'Profile' : 'Administration') : selectedBucket.name }}</strong>
          </template>
        </div>
        <div class="user-tools">
          <span class="account-name">{{ identityLabel }}</span>
          <div class="malt-app__account-menu" @focusout="closeAccountMenuOnBlur">
            <button
              type="button"
              class="malt-app__avatar"
              :disabled="navigationBusy"
              aria-label="Account menu"
              :aria-expanded="accountMenuOpen"
              @click="accountMenuOpen = !accountMenuOpen"
            >
              {{ accountInitial }}
            </button>
            <div v-if="accountMenuOpen" class="malt-app__account-popover" role="menu">
              <div class="malt-app__account-summary">
                <strong>{{ identityLabel }}</strong>
                <span v-if="account?.username">@{{ account.username }}</span>
                <span v-else>Gateway session</span>
              </div>
              <button
                v-if="sessionAuthenticated"
                type="button"
                role="menuitem"
                :disabled="interactionBusy"
                @click="openProfile"
              >
                Profile
              </button>
              <button
                v-if="sessionAuthenticated && isAdmin"
                type="button"
                role="menuitem"
                :disabled="interactionBusy"
                @click="openConsole"
              >
                Administration
              </button>
              <button type="button" role="menuitem" :disabled="navigationBusy" @click="signOut">
                Sign out
              </button>
            </div>
          </div>
        </div>
      </header>

      <div v-if="newerHeadAvailable" class="malt-app__bucket-status" role="status">
        <span v-if="headSyncError">{{ headSyncError }}</span>
        <span v-else-if="hasLocalChanges">A newer Bucket version is available. Your edits keep their original base.</span>
        <span v-else-if="mayFollowHead">Verifying the latest version…</span>
        <span v-else>A newer Bucket version is available. This version stays open until you refresh.</span>
        <button v-if="!mayFollowHead || headSyncError" type="button" :disabled="interactionBusy || hasLocalChanges" @click="refreshBucketHead">Refresh to latest</button>
      </div>
      <p v-if="headConnectionStatus" class="malt-app__bucket-status" role="status">{{ headConnectionStatus }}</p>
      <p v-if="branchSyncError" class="malt-app__bucket-status" role="status">{{ branchSyncError }}</p>

      <section
        v-if="accountPanel === 'profile'"
        class="malt-app__account-panel"
        aria-label="Profile"
      >
        <div class="malt-app__account-panel-head">
          <div>
            <h2>Profile</h2>
            <p>Manage your account, signing devices and sign-in methods.</p>
          </div>
          <button type="button" :disabled="interactionBusy" @click="closeAccountPanel">Close</button>
        </div>
        <p v-if="error" class="malt-app__error" role="alert">{{ error }}</p>
        <div class="profile-sections">
        <form class="malt-app__profile-form" @submit.prevent="saveProfile">
          <h3>Account details</h3>
          <label>
            <span>Display name</span>
            <input v-model="profileDraft.display_name" :disabled="interactionBusy" autocomplete="name" />
          </label>
          <label>
            <span>Email</span>
            <input v-model="profileDraft.email" disabled type="email" />
          </label>
          <label>
            <span>Username</span>
            <input :value="account?.username" disabled />
          </label>
          <label>
            <span>IPA writer performance</span>
            <select v-model="ipaWriterPreference" :disabled="interactionBusy" @change="updateIPAWriterPreference">
              <option value="auto">Auto (recommended)</option>
              <option value="direct">Direct · lowest memory</option>
              <option value="compact">Compact · balanced</option>
              <option value="fast">Fast · high-memory opt-in</option>
            </select>
            <small>
              Fast is used only when the browser reports at least 8 GiB memory and 8 logical processors.
              IPA failures fall back to smaller IPA profiles, never to KZG.
            </small>
          </label>
          <div class="malt-app__profile-facts">
            <span>
              <strong>Plan</strong>{{ formatTier(account?.tier) }}
              <button v-if="isAdmin" type="button" :disabled="interactionBusy" @click="openConsole">
                Change plan
              </button>
            </span>
            <span><strong>Storage used</strong>{{ formatStorage(account?.used_bytes) }}</span>
            <span><strong>Storage quota</strong>{{ formatStorage(account?.quota_bytes) }}</span>
          </div>
          <div class="malt-app__button-row">
            <button type="submit" :disabled="interactionBusy">Save profile</button>
          </div>
        </form>
        <div class="profile-security">
        <KeyProviderPicker v-if="sessionAuthenticated && identity"
          :model-value="providerChoice" :probe="signing.probeExtension" :disabled="interactionBusy"
          :custom-name="kmsProps.kmsProviderName" @update:model-value="selectProvider" />
        <SigningDevices
          v-if="sessionAuthenticated && identity"
          :key="activeProfile + '-' + providerChoice"
          :public-key="selectedPublicKey"
          :baseURL="baseURL"
          :author="identity.principal_id"
          :tenant="identity.tenant_id"
          :disabled="interactionBusy"
        />
        </div>
        <section class="malt-app__passkeys" aria-label="Passkeys">
          <div>
            <h3>Passkeys</h3>
            <p>Use your device screen lock, fingerprint, or security key for phishing-resistant sign-in.</p>
          </div>
          <div v-if="canUsePasskeys" class="malt-app__passkey-create">
            <input
              v-model="passkeyName"
              :disabled="interactionBusy"
              maxlength="64"
              autocomplete="off"
              placeholder="This device"
              aria-label="Passkey name"
            />
            <button type="button" :disabled="interactionBusy" @click="addPasskey">
              Add passkey
            </button>
          </div>
          <p v-else class="malt-app__status-line">
            Passkeys require HTTPS and a browser with WebAuthn support.
          </p>
          <div v-if="passkeys.length" class="malt-app__passkey-list">
            <div v-for="passkey in passkeys" :key="passkey.id">
              <span>
                <strong>{{ passkey.name }}</strong>
                <small>
                  Added {{ passkey.created_at || '—' }}
                  <template v-if="passkey.last_used_at"> · last used {{ passkey.last_used_at }}</template>
                </small>
              </span>
              <button type="button" :disabled="interactionBusy" @click="removePasskey(passkey)">
                Remove
              </button>
            </div>
          </div>
          <p v-else class="malt-app__empty">No passkeys registered yet.</p>
        </section>
        </div>
      </section>

      <section
        v-else-if="accountPanel === 'console' && isAdmin"
        class="malt-app__account-panel"
        aria-label="Administrator console"
      >
        <div class="malt-app__account-panel-head">
          <div>
            <h2>Administration</h2>
            <p>Manage plans and storage quotas for all accounts, including your own.</p>
          </div>
          <button type="button" :disabled="interactionBusy" @click="closeAccountPanel">Close</button>
        </div>
        <div v-if="adminOverview" class="malt-app__admin-stats">
          <span><strong>{{ adminOverview.users ?? adminUsers.length }}</strong>Users</span>
          <span><strong>{{ adminOverview.active_users ?? '—' }}</strong>Active</span>
          <span><strong>{{ adminOverview.pending_users ?? '—' }}</strong>Pending</span>
          <span><strong>{{ adminOverview.failed_users ?? '—' }}</strong>Failed</span>
          <span>
            <strong>{{ formatStorage(adminOverview.total_used_bytes) }}</strong>
            Stored
          </span>
          <span>
            <strong>{{ formatStorage(adminOverview.reserved_bytes) }}</strong>
            Reserved
          </span>
          <span>
            <strong>{{ formatStorage(adminOverview.total_quota_bytes) }}</strong>
            Allocated quota
          </span>
        </div>
        <p class="malt-app__status-line">
          Administrators also use an account plan. Changing a plan updates the account's total storage limit.
          Existing Bucket capacities can be adjusted separately in Buckets → Settings.
        </p>
        <p v-if="adminStatus" class="malt-app__status-line" role="status">{{ adminStatus }}</p>
        <div class="malt-app__admin-table-wrap">
          <table class="malt-app__admin-table">
            <thead>
              <tr>
                <th>User</th>
                <th>Registration</th>
                <th>Usage</th>
                <th>Plan</th>
                <th></th>
              </tr>
            </thead>
            <tbody>
              <tr v-for="user in adminUsers" :key="user.id">
                <td>
                  <strong>{{ user.display_name || user.username }}<template v-if="user.id === account?.id"> (you)</template></strong>
                  <span>{{ user.email }} · @{{ user.username }}</span>
                </td>
                <td>
                  <strong>{{ user.provisioning_state || 'active' }}</strong>
                  <span>{{ user.created_at || '—' }}</span>
                </td>
                <td>{{ formatStorage(user.used_bytes) }} / {{ formatStorage(user.quota_bytes) }}</td>
                <td>
                  <select v-model="tierDrafts[user.id]" :disabled="interactionBusy" :aria-label="`Plan for ${user.username}`">
                    <option v-for="tier in availableTiers" :key="tier" :value="tier">
                      {{ formatTier(tier) }}
                    </option>
                  </select>
                </td>
                <td>
                  <button
                    type="button"
                    :disabled="interactionBusy || tierDrafts[user.id] === user.tier"
                    @click="changeUserTier(user)"
                  >
                    Save plan
                  </button>
                </td>
              </tr>
            </tbody>
          </table>
        </div>
        <p v-if="error" class="malt-app__error">{{ error }}</p>
      </section>

      <section v-else-if="bucketPickerOpen" class="malt-app__settings malt-app__bucket-picker" aria-label="Buckets">
        <div class="collection">
          <div class="collection-title">
            <h1>Your Buckets <span>{{ buckets.length }}</span></h1>
            <div class="collection-actions">
              <button type="button" class="icon-tool" title="Refresh list" :disabled="interactionBusy" @click="refreshBuckets">
                <ConsoleIcon name="refresh" /><span class="malt-app__sr-only">Refresh list</span>
              </button>
              <button type="button" class="primary" :disabled="interactionBusy" @click="beginBucketCreate">
                <ConsoleIcon name="plus" />Create Bucket
              </button>
              <button v-if="selectedBucket" type="button" class="icon-tool" title="Return to files" :disabled="interactionBusy" @click="closeBucketPicker">
                <ConsoleIcon name="close" /><span class="malt-app__sr-only">Close</span>
              </button>
            </div>
          </div>
          <div class="storage-band" aria-label="Account storage summary">
            <span class="storage-icon"><ConsoleIcon name="disk" :size="23" /></span>
            <div class="usage-copy">
              <strong>Account storage</strong>
              <span>{{ formatStorage(account?.used_bytes || 0) }} of {{ formatStorage(account?.quota_bytes || 0) }} used</span>
            </div>
            <div class="storage-track" aria-hidden="true"><i :style="{ width: bucketUsagePercent(account) + '%' }"></i></div>
            <span class="usage-number">{{ Math.round(bucketUsagePercent(account)) }}%</span>
            <div class="plan-label">
              <span>Plan</span><strong>{{ formatTier(account?.tier) }}</strong>
              <button v-if="isAdmin" type="button" :disabled="interactionBusy" @click="openConsole">Change plan</button>
            </div>
          </div>
          <p v-if="error && !bucketCreateOpen && !bucketSettingsID" class="malt-app__error" role="alert">{{ error }}</p>
          <dialog v-if="bucketCreateOpen || bucketSettingsID" ref="editorDialog" class="bucket-dialog"
            :aria-label="bucketCreateOpen ? 'Create Bucket' : 'Bucket settings'"
            @cancel.prevent="!interactionBusy && (bucketDeleteID ? cancelBucketDelete() : closeBucketEditor())">
            <p v-if="error" class="malt-app__error" role="alert">{{ error }}</p>
				<form v-if="bucketCreateOpen" class="malt-app__bucket-editor" @submit.prevent="submitBucketCreate">
					<div>
						<h3>Create Bucket</h3>
						<p>Buckets share your account storage by default. You can set a separate limit now or later.</p>
					</div>
					<label>
						Name
						<input v-model="bucketNameDraft" autofocus placeholder="Bucket name" :disabled="interactionBusy" maxlength="256" required />
					</label>
					<div>
						<div class="bucket-template" role="group" aria-label="Bucket application">
							<button type="button" :aria-pressed="bucketTemplate === 'files'" :disabled="interactionBusy" @click="bucketTemplate = 'files'; appChoice = null">
								<ConsoleIcon name="folder" /> Files
							</button>
							<button type="button" :aria-pressed="bucketTemplate === 'apps'" :disabled="interactionBusy" @click="bucketTemplate = 'apps'">
								<ConsoleIcon name="grid" /> Apps
							</button>
						</div>
						<AppPicker v-if="bucketTemplate === 'apps'" v-model="appChoice" :disabled="interactionBusy" />
						<a v-if="bucketTemplate === 'apps' && !interactionBusy" class="desktop-obsidian"
							href="?app=obsidian" target="_blank" rel="noopener noreferrer">
							<strong>Obsidian ↗</strong>
							<span>Encrypted vaults · Open with MALT Sync for desktop</span>
						</a>
					</div>
					<label>
						Storage limit
						<select v-model.number="bucketQuotaDraft" :disabled="interactionBusy" required>
							<option :value="0">Account quota only</option>
							<option v-for="capacity in bucketCapacityOptions" :key="capacity" :value="capacity">
								{{ formatStorage(capacity) }}
							</option>
						</select>
					</label>
					<label>
						Layout
						<select v-model="bucketLayoutDraft" :disabled="interactionBusy" required>
							<option :value="unixFSLayoutRootedV1">Rooted — direct directory relations</option>
							<option :value="unixFSLayoutFlatV1">Flat — one authenticated path map</option>
						</select>
						<small>Flat is the default and minimizes dependent commitment updates.</small>
					</label>
					<div class="malt-app__button-row">
						<button type="submit" :disabled="interactionBusy || (bucketTemplate === 'apps' && !appChoice)">{{ bucketTemplate === 'apps' && appChoice?.source === 'local' ? 'Create & preview' : 'Create' }}</button>
						<button type="button" :disabled="interactionBusy" @click="closeBucketEditor">Cancel</button>
					</div>
				</form>
				<form v-if="bucketSettingsID && !bucketDeleteID" class="malt-app__bucket-editor" @submit.prevent="submitBucketQuota">
					<div>
						<h3>Bucket capacity</h3>
            <strong>{{ settingsBucket?.name }}</strong>
            <code>{{ bucketSettingsID }}</code>
						<p>The account quota remains the overall storage limit across all Buckets.</p>
					</div>
					<label>
						Storage limit
						<select
							v-model.number="bucketSettingsQuotaDraft"
							:disabled="
								interactionBusy ||
								!canManageBucket(settingsBucket)
							"
							required
						>
							<option :value="0">Account quota only</option>
							<option
								v-for="capacity in bucketCapacityChoices(settingsBucket)"
								:key="capacity"
								:value="capacity"
							>
								{{ formatStorage(capacity) }}
							</option>
						</select>
					</label>
					<label>
						Layout
						<input
							:value="formatBucketLayout(settingsBucket?.layout)"
							disabled
						/>
						<small>Layout is fixed when the Bucket is created.</small>
					</label>
					<div class="malt-app__button-row">
						<button
							type="submit"
							:disabled="
								interactionBusy ||
								!canManageBucket(settingsBucket)
							"
						>
							Save capacity
						</button>
						<button type="button" :disabled="interactionBusy" @click="closeBucketEditor">Cancel</button>
					</div>
					<div
						v-if="canDeleteBucket(settingsBucket)"
						class="malt-app__danger-zone"
					>
						<div>
							<strong>Delete Bucket</strong>
							<p>Access ends immediately. Immutable history and account storage charges are retained.</p>
						</div>
						<button
							type="button"
							class="malt-app__danger-button"
							:disabled="interactionBusy"
							@click="beginBucketDelete(settingsBucket)"
						>
							Delete Bucket
						</button>
					</div>
				</form>
				<div
					v-if="bucketDeleteID"
					class="malt-app__folder-create-backdrop"
					@mousedown.self="cancelBucketDelete"
				>
					<form
						class="malt-app__folder-create malt-app__delete-confirm"
						role="dialog"
						aria-modal="true"
						aria-labelledby="malt-delete-bucket-title"
						@submit.prevent="submitBucketDelete"
						@keydown.esc.stop.prevent="cancelBucketDelete"
					>
						<div class="malt-app__folder-create-head">
							<div class="malt-app__folder-create-title">
								<strong id="malt-delete-bucket-title">Delete Bucket?</strong>
								<span>This cannot be restored through the Console.</span>
							</div>
							<button
								type="button"
								class="malt-app__folder-create-close"
								:disabled="interactionBusy"
								aria-label="Close delete Bucket confirmation"
								@click="cancelBucketDelete"
							>
								×
							</button>
						</div>
						<p>
							The Bucket will disappear from your list and become inaccessible. Immutable history remains
							retained, so account storage is not reclaimed automatically.
						</p>
						<label>
							<span>
								Type
								<code>{{ buckets.find((value) => value.id === bucketDeleteID)?.name }}</code>
								to confirm
							</span>
							<input
								v-model="bucketDeleteNameDraft"
								type="text"
								autocomplete="off"
								:disabled="interactionBusy"
								required
							/>
						</label>
						<div class="malt-app__folder-create-actions">
							<button type="button" :disabled="interactionBusy" @click="cancelBucketDelete">Cancel</button>
							<button
								type="submit"
								class="malt-app__danger-button"
								:disabled="
									interactionBusy ||
									bucketDeleteNameDraft !== buckets.find((value) => value.id === bucketDeleteID)?.name
								"
							>
								{{ busy ? 'Deleting…' : 'Delete Bucket' }}
							</button>
						</div>
					</form>
				</div>
          </dialog>
          <p v-if="bucketStatus && bucketStatus !== bucketListStatus(buckets) && !bucketStatus.startsWith('Observed ')"
             class="malt-app__status-line" role="status">{{ bucketStatus }}</p>
          <BucketCollection v-if="buckets.length" :buckets="buckets" :selected="bucketID" :app-buckets="appBuckets"
            :busy="interactionBusy" :navigation-busy="navigationBusy" @settings="beginBucketSettings"
            @open="bucket => bucket.encryption === 'e2ee' ? openEncryptedFiles(bucket) : selectBucket(bucket)" />
          <div v-else class="empty-collection">
            <BucketIcon />
            <h2>No Buckets yet</h2>
            <p>Create a Bucket for your files or an app.</p>
            <button type="button" class="primary" :disabled="interactionBusy" @click="beginBucketCreate">
              <ConsoleIcon name="plus" />Create Bucket
            </button>
          </div>
        </div>
      </section>

      <div v-show="dropActive" class="malt-app__dropzone" aria-live="polite">
        <strong>Drop files or folders</strong>
        <span>{{ root ? `Target: ${currentLabel}` : 'Target: new root' }}</span>
      </div>

      <main v-if="selectedBucket && !accountPanel && !bucketPickerOpen" class="malt-app__main" :class="{ 'app-open': appMode }">
        <aside v-if="!appMode" class="malt-app__sidebar" :class="{ 'tree-open': treeOpen }" aria-label="File tree" id="file-tree">
          <div class="tree-summary">
            <BucketIcon />
            <div><strong>{{ selectedBucket.name }}</strong><small>{{ canWriteBucket ? 'UnixFS' : 'Read only' }} · main</small></div>
          </div>
          <div class="malt-app__sidebar-head">
            <button
              type="button"
              class="malt-app__sidebar-root"
              :class="{ 'is-loading': Boolean(treeDirectoryLoading['']), 'has-load-error': Boolean(treeDirectoryErrors['']) }"
              :aria-current="displayPath ? undefined : 'page'"
              :aria-busy="treeDirectoryLoading[''] ? 'true' : 'false'"
              :disabled="interactionBusy"
              :title="
                treeDirectoryErrors[''] ||
                (displayPath ? 'Show files at the Bucket root' : 'Bucket root')
              "
              @click="openRootDirectory"
            >
              <span class="malt-app__sidebar-icon" aria-hidden="true">
                <svg class="malt-app__octicon" viewBox="0 0 16 16" width="16" height="16">
                  <path
                    d="M2 2.75C2 1.784 2.784 1 3.75 1h8.5C13.216 1 14 1.784 14 2.75v10.5A1.75 1.75 0 0 1 12.25 15h-8.5A1.75 1.75 0 0 1 2 13.25Zm1.75-.25a.25.25 0 0 0-.25.25v10.5c0 .138.112.25.25.25H6.5v-11Zm4.25 11h4.25a.25.25 0 0 0 .25-.25V2.75a.25.25 0 0 0-.25-.25H8Z"
                  />
                </svg>
              </span>
              <strong>Files</strong>
              <span
                v-if="treeDirectoryLoading['']"
                class="malt-app__tree-load-state"
                aria-hidden="true"
              >
                <svg class="malt-app__tree-spinner" viewBox="0 0 16 16" width="16" height="16">
                  <circle cx="8" cy="8" r="5.5" fill="none" stroke="currentColor" stroke-width="1.5" stroke-dasharray="24 12" />
                </svg>
              </span>
              <span
                v-else-if="treeDirectoryErrors['']"
                class="malt-app__tree-load-state is-error"
                aria-hidden="true"
              >!</span>
            </button>
          </div>
          <div class="malt-app__tree">
            <p v-if="treeRows.length === 0" class="malt-app__tree-empty">
              {{
                treeDirectoryLoading['']
                  ? 'Loading files…'
                  : treeDirectoryErrors['']
                    ? 'Unable to load files'
                    : root ? 'No files' : 'Empty Bucket'
              }}
            </p>
            <div
              v-for="node in treeRows"
              v-else
              :key="node.entry.path"
              class="malt-app__tree-row"
              :class="{
                'is-active': node.entry.path === displayPath,
                'is-dir': node.entry.kind === 'dir',
                'is-file': node.entry.kind === 'file',
                'is-loading': Boolean(treeDirectoryLoading[node.entry.path]),
                'has-load-error': Boolean(treeDirectoryErrors[node.entry.path])
              }"
              :aria-busy="treeDirectoryLoading[node.entry.path] ? 'true' : 'false'"
              :title="treeDirectoryErrors[node.entry.path] || undefined"
              :style="treeRowStyle(node.depth)"
            >
              <button
                v-if="node.entry.kind === 'dir'"
                type="button"
                class="malt-app__tree-toggle"
                :disabled="interactionBusy"
                :aria-label="
                  treeDirectoryLoading[node.entry.path]
                    ? `Loading ${node.entry.name}`
                    : treeDirectoryErrors[node.entry.path]
                      ? `Retry loading ${node.entry.name}`
                      : node.expanded ? 'Collapse folder' : 'Expand folder'
                "
                @click="toggleTreeDirectory(node.entry)"
              >
                <svg
                  v-if="treeDirectoryLoading[node.entry.path]"
                  class="malt-app__tree-spinner"
                  viewBox="0 0 16 16"
                  width="16"
                  height="16"
                >
                  <circle cx="8" cy="8" r="5.5" fill="none" stroke="currentColor" stroke-width="1.5" stroke-dasharray="24 12" />
                </svg>
                <svg
                  v-else
                  class="malt-app__octicon"
                  :class="{ 'is-expanded': node.expanded }"
                  viewBox="0 0 16 16"
                  width="16"
                  height="16"
                >
                  <path
                    d="M6.22 3.22a.75.75 0 0 1 1.06 0l4.25 4.25a.75.75 0 0 1 0 1.06l-4.25 4.25a.75.75 0 1 1-1.06-1.06L9.94 8 6.22 4.28a.75.75 0 0 1 0-1.06Z"
                  />
                </svg>
              </button>
              <span v-else class="malt-app__tree-toggle-spacer" aria-hidden="true"></span>
              <button
                type="button"
                class="malt-app__tree-link"
                :disabled="interactionBusy"
                @click="openEntry(node.entry)"
              >
                <span
                  class="malt-app__file-icon"
                  :class="{ 'is-dir': node.entry.kind === 'dir', 'is-file': node.entry.kind === 'file' }"
                  aria-hidden="true"
                >
                  <svg
                    v-if="node.entry.kind === 'dir'"
                    class="malt-app__octicon"
                    viewBox="0 0 16 16"
                    width="16"
                    height="16"
                  >
                    <path
                      d="M1.75 1A1.75 1.75 0 0 0 0 2.75v10.5C0 14.216.784 15 1.75 15h12.5A1.75 1.75 0 0 0 16 13.25v-8.5A1.75 1.75 0 0 0 14.25 3H7.5a.25.25 0 0 1-.2-.1l-.9-1.2A1.75 1.75 0 0 0 5 1Zm0 1.5H5c.079 0 .153.037.2.1l.9 1.2c.331.441.85.7 1.4.7h6.75a.25.25 0 0 1 .25.25v8.5a.25.25 0 0 1-.25.25H1.75a.25.25 0 0 1-.25-.25V2.75a.25.25 0 0 1 .25-.25Z"
                    />
                  </svg>
                  <svg v-else-if="node.entry.kind === 'file'" class="malt-app__octicon" viewBox="0 0 16 16" width="16" height="16">
                    <path
                      d="M2 1.75C2 .784 2.784 0 3.75 0h6.586c.464 0 .909.184 1.237.513l2.914 2.914c.329.328.513.773.513 1.237v9.586A1.75 1.75 0 0 1 13.25 16h-9.5A1.75 1.75 0 0 1 2 14.25Zm1.75-.25a.25.25 0 0 0-.25.25v12.5c0 .138.112.25.25.25h9.5a.25.25 0 0 0 .25-.25V6h-2.75A1.75 1.75 0 0 1 9 4.25V1.5Zm6.75.062V4.25c0 .138.112.25.25.25h2.688Z"
                    />
                  </svg>
                  <svg v-else class="malt-app__octicon" viewBox="0 0 16 16" width="16" height="16">
                    <circle cx="8" cy="8" r="5.25" fill="none" stroke="currentColor" stroke-width="1.5" />
                  </svg>
                </span>
                <span class="malt-app__tree-name">{{ node.entry.name }}</span>
              </button>
            </div>
          </div>
        </aside>

        <section class="malt-app__content" :aria-label="appMode ? 'Application' : 'Current directory'">
          <p v-if="error" class="malt-app__error">{{ error }}</p>
          <p v-if="pendingPush && !writeActivityPending" class="malt-app__status-line" role="status">
            <template v-if="dismissPushID === pendingPush.pushID">
              Stop retrying? Check main and branches before repeating the change. This cannot undo an accepted push.
              <button type="button" @click="dismissPushID = ''">Keep pending</button>
              <button type="button" class="malt-app__danger-button" :disabled="interactionBusy" @click="dismissPendingPush">Stop retrying</button>
            </template>
            <template v-else>
              Publication is pending in this tab. Retry before closing or reloading the page.
              <button type="button" :disabled="interactionBusy || !canWriteBucket" @click="retryPendingPush">Retry push</button>
              <button type="button" :disabled="interactionBusy" @click="dismissPushID = pendingPush.pushID">Dismiss retry</button>
            </template>
          </p>
          <p v-else-if="queuedWriteIntentCount && !writeActivityPending" class="malt-app__status-line">
            {{ queuedWriteIntentCount }} pending changes in this tab.
            <button type="button" :disabled="interactionBusy || !canWriteBucket" @click="retryChanges">Retry changes</button>
          </p>
          <p v-for="intent in failedWriteIntents" :key="intent.id" class="malt-app__error" role="alert">
            <template v-if="intent.atomicGroup">Could not save app changes. {{ intent.failure }}</template>
            <template v-else>
              Failed to {{ intent.kind === 'put-file' ? 'upload' : intent.kind === 'delete-path' ? 'delete' : 'create' }}
              “{{ intent.path }}” — {{ intent.failure }}.
            </template>
            <button type="button" @click="cancelFailedWrite(intent.id)">{{ intent.atomicGroup ? 'Cancel app changes' : 'Cancel failed change' }}</button>
          </p>
          <p
            v-if="operationStatusMessage && !writeActivityPending"
            class="malt-app__status-line"
            :class="{ 'malt-app__operation-status': writeActivityPending }"
            role="status"
            aria-live="polite"
            :aria-busy="writeActivityPending ? 'true' : 'false'"
          >
            {{ operationStatusMessage }}
          </p>


          <div class="malt-app__repo-bar malt-app__crumbbar">
            <button v-if="!appMode" class="tree-toggle icon-tool" type="button" aria-label="Toggle file tree" aria-controls="file-tree" :aria-expanded="treeOpen" @click="treeOpen = !treeOpen">
              <ConsoleIcon name="tree" />
            </button>
            <BucketBranches
              :authorize="requireSession"
              :key="selectedBucket.id"
              :access="{ baseURL, bucketID: selectedBucket.id, apiKey, layout: selectedBucket.layout }"
              :load-branches="loadBranches"
              :root="root"
              :conflict="uploadResult?.gatewayPush?.branch?.name || savedConflicts[0]?.name"
              :conflict-count="savedConflicts.length"
              :writable="canWriteBucket"
              :verify="withLocalVerifier"
            />
            <span class="file-heading-spacer"></span>
            <template v-if="appSession">
              <span class="installed-app">{{ appSession.pkg.manifest.name }} · {{ appSession.pkg.manifest.version }}</span>
              <template v-if="appSession.source === 'local'">
                <span class="local-label">Local · {{ localEditing && !previewNeedsData ? 'Editing' : 'Preview' }}</span>
                <button v-if="appWritable && !localEditing" type="button" :disabled="appBusy" @click="enablePreviewEdits">Enable edits</button>
                <button v-if="localEditing && previewNeedsData" type="button" :disabled="appBusy" @click="initializePreview">Initialize test data</button>
                <button type="button" :disabled="appBusy" @click="stopPreview">Close preview</button>
              </template>
              <template v-else>
                <button v-if="appWritable && appSession.source === 'store'" type="button" :disabled="appBusy || appEditing" @click="openAppInstaller">
                  {{ appSession.update ? 'Update to ' + appSession.update.manifest.version : 'Versions' }}
                </button>
                <button type="button" :disabled="appBusy || appEditing" @click="showFiles = true">Files</button>
              </template>
            </template>
            <button v-else-if="showFiles && !currentPath && !previewView" type="button" :disabled="appLocked" @click="showFiles = false">Open app</button>
            <button v-else-if="localTarget" type="button" @click="openAppInstaller">Local preview</button>
            <button class="icon-tool" :title="appMode ? 'Refresh app' : 'Refresh files'" type="button" :disabled="interactionBusy || hasLocalChanges" @click="refreshBucketHead">
              <ConsoleIcon name="refresh" /><span class="malt-app__sr-only">{{ appMode ? 'Refresh app' : 'Refresh files' }}</span>
            </button>
            <button v-if="!appMode" type="button" class="proof-toggle" :class="{ valid: proofView?.verification?.valid, invalid: proofView?.verification?.valid === false }"
              :aria-expanded="proofOpen" :title="proofVerificationLabel(proofView)" @click="proofOpen = !proofOpen">
              <ConsoleIcon name="proof" />
              <span>{{ proofView?.verification?.valid ? 'Verified' : proofView?.verification?.valid === false ? 'Invalid proof' : 'Proof' }}</span>
            </button>
            <div v-if="!appMode && canWriteBucket && !previewView" class="malt-app__crumb-actions">
              <button type="button" :disabled="interactionBusy" @click="beginFolderCreate">
                <ConsoleIcon name="folder" />New folder
              </button>
              <input ref="uploadInput" type="file" hidden multiple aria-label="Choose files to upload" @change="chooseFiles" @cancel="choosingFiles = false" />
              <button type="button" class="primary" :disabled="interactionBusy" @click="showFileChooser">
                <ConsoleIcon name="upload" />Upload files
              </button>
            </div>
          </div>
          <dialog v-if="appInstaller" ref="appDialog" class="bucket-dialog" aria-label="App installation" @cancel.prevent="appInstaller = null">
            <form class="malt-app__bucket-editor" @submit.prevent="confirmInstall">
              <h3>{{ appInstaller.localOnly ? 'Preview local app' : appInstaller.current ? 'App versions' : 'Install app' }}</h3>
              <AppPicker v-model="appChoice" :current="appInstaller.current" :local-only="appInstaller.localOnly" :disabled="appLocked" />
              <div class="malt-app__button-row">
                <button type="submit" :disabled="appLocked || !appChoice">{{ appChoice?.source === 'local' ? 'Open preview' : appInstaller.current && appChoice && appInstaller.current.pkg.manifest.dataVersion !== appChoice.pkg.manifest.dataVersion ? 'Review migration' : appInstaller.current ? 'Switch version' : 'Install app' }}</button>
                <button type="button" @click="appInstaller = null">Cancel</button>
              </div>
            </form>
          </dialog>
          <AppHost v-if="appSession?.approved" :key="selectedBucket.id + approvalIdentity(appSession)" :session="appSession" :name="selectedBucket.name"
            :busy="appBusy" :writable="sessionWritable" :status="appStatus"
            :commit="commitApp" @editing="appEditing = $event" />
          <div v-else-if="appSession" class="app-consent">
            <h2>Review app access</h2>
            <p>This release has not been approved for this Bucket in this browser.</p>
            <AppReview :release="appSession" />
            <button type="button" class="primary" :disabled="appBusy" @click="trustApp">Trust and open</button>
          </div>
          <p v-else-if="appMode" class="malt-app__status-line" role="status">{{ appInstalling ? 'Installing application…' : 'Verifying application…' }}</p>
          <template v-else>
          <div class="directory-tools">
            <nav class="malt-app__breadcrumb" aria-label="breadcrumb">
              <template v-for="(crumb, index) in breadcrumbs" :key="crumb.path">
                <button
                  type="button"
                  :disabled="navigationBusy || crumb.path === displayPath"
                  @click="openBreadcrumbPath(crumb)"
                >
                  {{ crumb.label }}
                </button>
                <span v-if="index < breadcrumbs.length - 1" aria-hidden="true">/</span>
              </template>
            </nav>
            <span
              v-if="pathBarActivity"
              class="malt-app__path-activity"
              :class="`is-${pathBarActivity.kind}`"
              role="status"
              aria-live="polite"
              :aria-label="pathBarActivity.label"
              :title="pathBarActivity.label"
            >
              <span class="malt-app__path-activity-spinner" aria-hidden="true"></span>
            </span>
            <label v-if="!previewView && entries.length" class="search-field">
              <ConsoleIcon name="search" :size="16" />
              <input v-model="fileQuery" type="search" placeholder="Filter this folder" aria-label="Filter this folder" @input="openMenuPath = ''" />
            </label>
          </div>
					<div
						v-if="folderCreateOpen"
						class="malt-app__folder-create-backdrop"
						@mousedown.self="cancelFolderCreate"
					>
						<form
							class="malt-app__folder-create"
							role="dialog"
							aria-modal="true"
							aria-labelledby="malt-new-folder-title"
							aria-describedby="malt-new-folder-help"
							@submit.prevent="submitFolderCreate"
							@keydown.esc.stop.prevent="cancelFolderCreate"
						>
							<div class="malt-app__folder-create-head">
								<span class="malt-app__folder-create-icon" aria-hidden="true">
									<svg class="malt-app__octicon" viewBox="0 0 16 16" width="18" height="18">
										<path
											d="M1.75 1A1.75 1.75 0 0 0 0 2.75v10.5C0 14.216.784 15 1.75 15h12.5A1.75 1.75 0 0 0 16 13.25v-8.5A1.75 1.75 0 0 0 14.25 3H7.5a.25.25 0 0 1-.2-.1l-.9-1.2A1.75 1.75 0 0 0 5 1Zm0 1.5H5c.079 0 .153.037.2.1l.9 1.2c.331.441.85.7 1.4.7h6.75a.25.25 0 0 1 .25.25v8.5a.25.25 0 0 1-.25.25H1.75a.25.25 0 0 1-.25-.25V2.75a.25.25 0 0 1 .25-.25Z"
										/>
									</svg>
								</span>
								<div class="malt-app__folder-create-title">
									<strong id="malt-new-folder-title">New folder</strong>
									<span>Inside <code>{{ currentLabel }}</code></span>
								</div>
								<button
									type="button"
									class="malt-app__folder-create-close"
									:disabled="interactionBusy"
									aria-label="Close new folder form"
									title="Close"
									@click="cancelFolderCreate"
								>
									<svg class="malt-app__octicon" viewBox="0 0 16 16" width="16" height="16" aria-hidden="true">
										<path
											d="M3.72 3.72a.75.75 0 0 1 1.06 0L8 6.94l3.22-3.22a.75.75 0 1 1 1.06 1.06L9.06 8l3.22 3.22a.75.75 0 1 1-1.06 1.06L8 9.06l-3.22 3.22a.75.75 0 0 1-1.06-1.06L6.94 8 3.72 4.78a.75.75 0 0 1 0-1.06Z"
										/>
									</svg>
								</button>
							</div>
							<label for="malt-new-folder-name">
								<span>Folder name</span>
								<input
									id="malt-new-folder-name"
									ref="folderNameInput"
									v-model="folderNameDraft"
									type="text"
									autocomplete="off"
									maxlength="255"
									placeholder="e.g. docs"
									aria-describedby="malt-new-folder-help"
									:disabled="interactionBusy"
									required
								/>
							</label>
							<p id="malt-new-folder-help" class="malt-app__folder-create-help">
								Use one name only. You can open the new folder and create another folder inside it.
							</p>
							<div class="malt-app__folder-create-actions">
								<button type="button" :disabled="interactionBusy" @click="cancelFolderCreate">
									Cancel
								</button>
								<button
									type="submit"
									class="malt-app__folder-create-submit"
									:disabled="interactionBusy"
								>
									{{ busy ? 'Creating…' : 'Create folder' }}
								</button>
							</div>
						</form>
					</div>
					<div
						v-if="entryDeleteTarget"
						class="malt-app__folder-create-backdrop"
						@mousedown.self="cancelEntryDelete"
					>
						<form
							class="malt-app__folder-create malt-app__delete-confirm"
							role="dialog"
							aria-modal="true"
							aria-labelledby="malt-delete-entry-title"
							@submit.prevent="submitEntryDelete"
							@keydown.esc.stop.prevent="cancelEntryDelete"
						>
							<div class="malt-app__folder-create-head">
								<div class="malt-app__folder-create-title">
									<strong id="malt-delete-entry-title">
										Delete {{ entryDeleteTarget.kind === 'dir' ? 'folder' : 'file' }}?
									</strong>
									<span><code>/{{ entryDeleteTarget.path }}</code></span>
								</div>
								<button
									type="button"
									class="malt-app__folder-create-close"
									:disabled="interactionBusy"
									aria-label="Close delete confirmation"
									@click="cancelEntryDelete"
								>
									×
								</button>
							</div>
							<p v-if="entryDeleteTarget.kind === 'dir'">
								The folder and every item inside it will be removed from the new main version.
							</p>
							<p v-else>The file will be removed from the new main version.</p>
							<p>Earlier immutable Bucket history is retained.</p>
							<div class="malt-app__folder-create-actions">
								<button type="button" :disabled="interactionBusy" @click="cancelEntryDelete">Cancel</button>
								<button type="submit" class="malt-app__danger-button" :disabled="interactionBusy">
									{{ busy ? 'Deleting…' : `Delete ${entryDeleteTarget.kind === 'dir' ? 'folder' : 'file'}` }}
								</button>
							</div>
						</form>
					</div>

        <section v-if="previewView && preview" class="malt-app__preview" aria-label="File preview">
          <div class="malt-app__preview-layout" :class="{ expanded: proofOpen }">
            <div class="malt-app__preview-body">
              <div class="malt-app__preview-toolbar">
                <div class="malt-app__preview-tabs" role="tablist" aria-label="File preview modes">
                  <button
                    v-for="tab in previewTabs"
                    :key="tab.id"
                    type="button"
                    role="tab"
                    :aria-selected="previewMode === tab.id"
                    :class="{ 'is-active': previewMode === tab.id }"
                    @click="previewMode = tab.id"
                  >
                    {{ tab.label }}
                  </button>
                </div>
                <div class="malt-app__file-actions" aria-label="File actions">
                  <button
                    type="button"
                    class="malt-app__icon-button"
                    :class="{ 'is-copied': copyFeedbackVisible }"
                    :disabled="interactionBusy || !canCopyPreviewContent"
                    :title="copyFeedbackVisible ? 'Copied!' : 'Copy file content'"
                    :aria-label="copyFeedbackVisible ? 'Copied!' : 'Copy file content'"
                    @click="copyPreviewContent"
                  >
                    <span v-if="copyFeedbackVisible" class="malt-app__copy-toast" role="status">Copied!</span>
                    <svg
                      v-if="!copyFeedbackVisible"
                      class="malt-app__octicon"
                      viewBox="0 0 16 16"
                      width="16"
                      height="16"
                      aria-hidden="true"
                    >
                      <path
                        d="M0 6.75C0 5.784.784 5 1.75 5h1a.75.75 0 0 1 0 1.5h-1a.25.25 0 0 0-.25.25v7.5c0 .138.112.25.25.25h7.5a.25.25 0 0 0 .25-.25v-1a.75.75 0 0 1 1.5 0v1A1.75 1.75 0 0 1 9.25 16h-7.5A1.75 1.75 0 0 1 0 14.25Z"
                      />
                      <path
                        d="M5 1.75C5 .784 5.784 0 6.75 0h7.5C15.216 0 16 .784 16 1.75v7.5A1.75 1.75 0 0 1 14.25 11h-7.5A1.75 1.75 0 0 1 5 9.25Zm1.75-.25a.25.25 0 0 0-.25.25v7.5c0 .138.112.25.25.25h7.5a.25.25 0 0 0 .25-.25v-7.5a.25.25 0 0 0-.25-.25Z"
                      />
                    </svg>
                    <svg
                      v-else
                      class="malt-app__octicon"
                      viewBox="0 0 16 16"
                      width="16"
                      height="16"
                      aria-hidden="true"
                    >
                      <path
                        d="M13.78 4.22a.75.75 0 0 1 0 1.06l-7.25 7.25a.75.75 0 0 1-1.06 0L2.22 9.28a.75.75 0 0 1 1.06-1.06L6 10.94l6.72-6.72a.75.75 0 0 1 1.06 0Z"
                      />
                    </svg>
                  </button>
                  <button
                    type="button"
                    class="malt-app__icon-button"
                    :disabled="interactionBusy"
                    title="Download file"
                    aria-label="Download file"
                    @click="downloadFile({ name: preview.name, path: preview.path, kind: 'file' })"
                  >
                    <svg class="malt-app__octicon" viewBox="0 0 16 16" width="16" height="16" aria-hidden="true">
                      <path
                        d="M2.75 14A1.75 1.75 0 0 1 1 12.25v-2.5a.75.75 0 0 1 1.5 0v2.5c0 .138.112.25.25.25h10.5a.25.25 0 0 0 .25-.25v-2.5a.75.75 0 0 1 1.5 0v2.5A1.75 1.75 0 0 1 13.25 14Z"
                      />
                      <path
                        d="M7.25 1.75a.75.75 0 0 1 1.5 0v6.69l2.22-2.22a.75.75 0 1 1 1.06 1.06l-3.5 3.5a.75.75 0 0 1-1.06 0l-3.5-3.5a.75.75 0 0 1 1.06-1.06l2.22 2.22Z"
                      />
                    </svg>
                  </button>
									<button
										v-if="canWriteBucket"
										type="button"
										class="malt-app__icon-button malt-app__danger-icon"
										:disabled="interactionBusy"
										title="Delete file"
										aria-label="Delete file"
										@click="beginEntryDelete({ name: preview.name, path: preview.path, kind: 'file' })"
									>
										<svg class="malt-app__octicon" viewBox="0 0 16 16" width="16" height="16" aria-hidden="true">
											<path d="M5.75 1.5a.75.75 0 0 0-.75.75V3H2.75a.75.75 0 0 0 0 1.5h.558l.665 9.306A1.75 1.75 0 0 0 5.719 15.5h4.562a1.75 1.75 0 0 0 1.746-1.694l.665-9.306h.558a.75.75 0 0 0 0-1.5H11v-.75a.75.75 0 0 0-.75-.75Zm.75 1.5h3v-.75h-3Zm-1.688 1.5h6.376l-.657 9.199a.25.25 0 0 1-.25.241H5.719a.25.25 0 0 1-.25-.241Z" />
										</svg>
									</button>
                </div>
              </div>
              <div
                v-if="preview.kind === 'markdown' && previewMode === 'preview'"
                class="malt-app__markdown"
                v-html="preview.markup"
              ></div>
              <div
                v-else-if="
                  (preview.kind === 'markdown' && previewMode === 'code') ||
                  preview.kind === 'text'
                "
                class="malt-app__code-view"
                role="table"
                aria-label="Code preview"
              >
                <div v-for="(line, index) in codeLines" :key="index" class="malt-app__code-line" role="row">
                  <span class="malt-app__code-line-number" role="cell">{{ index + 1 }}</span>
                  <code role="cell" v-html="line.markup"></code>
                </div>
              </div>
              <div v-else-if="preview.kind === 'image'" class="malt-app__media-stage is-image">
                <img class="malt-app__image" :src="preview.url" :alt="preview.name" />
              </div>
              <div v-else-if="preview.kind === 'video'" class="malt-app__media-stage is-video">
                <video controls class="malt-app__media" :src="preview.url"></video>
              </div>
              <div v-else-if="preview.kind === 'audio'" class="malt-app__media-stage is-audio">
                <audio controls class="malt-app__audio" :src="preview.url"></audio>
              </div>
              <div v-else-if="preview.kind === 'pdf'" class="malt-app__media-stage is-pdf">
                <iframe class="malt-app__pdf" :src="preview.url" :title="preview.name"></iframe>
              </div>
              <p v-else class="malt-app__empty">Binary preview is not available. Use Download.</p>
            </div>
            <aside v-show="proofOpen" class="malt-app__proof-sidebar" aria-label="File ProofList">
              <div class="malt-app__proof-head">
                <h2>ProofList</h2>
                <span :class="{ 'is-valid': proofViewMatches(preview.path) && proofView?.verification?.valid }">
                  {{ proofStatusLabel(preview.path) }}
                </span>
              </div>
              <template v-if="proofViewMatches(preview.path)">
                <dl>
                  <div>
                    <dt>Path</dt>
                    <dd>{{ proofView.path || '/' }}</dd>
                  </div>
                </dl>
                <div class="proof-actions">
                <button v-if="proofView?.authentication" type="button" :disabled="interactionBusy" @click="downloadAuthenticationProof">Download proof JSON</button>
                <button v-if="docsURL" type="button" :disabled="interactionBusy" @click="openVerifierPage">Verify page</button>
              </div>
              <pre v-if="proofOpen" class="malt-app__proof-json">{{ proofText }}</pre>
              </template>
              <p v-else class="malt-app__empty">ProofList is not available for this file preview.</p>
            </aside>
          </div>
        </section>

        <div v-else class="malt-app__browser-layout" :class="{ expanded: proofOpen }">
          <section
            class="malt-app__browser malt-app__file-list"
            aria-label="File browser"
            :class="{ 'is-write-locked': writeActivityPending }"
            :aria-busy="writeActivityPending ? 'true' : 'false'"
          >
            <div class="malt-app__file-list-content" :inert="writeActivityPending ? '' : null">
            <div v-if="entries.length" class="item-heading" aria-hidden="true">
              <span>Name · {{ visibleEntries.length }}</span><span>Type</span><span>Size</span><span></span>
            </div>
            <div v-if="entries.length && !visibleEntries.length" class="malt-app__empty">
              No matching files or folders. <button type="button" @click="fileQuery = ''">Clear filter</button>
            </div>
            <div v-if="entries.length === 0" class="malt-app__empty empty-folder">
              <BucketIcon />
              <strong>{{ root ? 'This folder is empty' : 'This Bucket is empty' }}</strong>
              <span v-if="canWriteBucket">{{ root ? 'No entries yet. Upload files or create a folder.' : 'Drop files to add them to this Bucket' }}</span>
              <button v-if="canInstallApp" type="button" @click="openAppInstaller"><ConsoleIcon name="grid" />Install app</button>
            </div>
            <div v-if="currentPath && !fileQuery" class="malt-app__row">
              <button
                type="button"
                class="malt-app__name"
                :disabled="navigationBusy"
                title="Parent directory"
                @click="openParentDirectory"
              >
                <span class="malt-app__file-icon is-dir" aria-hidden="true">
                  <svg class="malt-app__octicon" viewBox="0 0 16 16" width="16" height="16">
                    <path
                      d="M1.75 1A1.75 1.75 0 0 0 0 2.75v10.5C0 14.216.784 15 1.75 15h12.5A1.75 1.75 0 0 0 16 13.25v-8.5A1.75 1.75 0 0 0 14.25 3H7.5a.25.25 0 0 1-.2-.1l-.9-1.2A1.75 1.75 0 0 0 5 1Zm0 1.5H5c.079 0 .153.037.2.1l.9 1.2c.331.441.85.7 1.4.7h6.75a.25.25 0 0 1 .25.25v8.5a.25.25 0 0 1-.25.25H1.75a.25.25 0 0 1-.25-.25V2.75a.25.25 0 0 1 .25-.25Z"
                    />
                  </svg>
                </span>
                <span class="malt-app__name-text">..</span>
              </button>
              <span class="malt-app__row-spacer" aria-hidden="true"></span>
              <span class="malt-app__size"></span>
              <span class="malt-app__row-menu"></span>
            </div>
            <div v-for="entry in visibleEntries" :key="entry.path" class="malt-app__row">
              <button
                type="button"
                class="malt-app__name"
                :disabled="interactionBusy"
                :title="kindLabel(entry)"
                @click="openEntry(entry)"
              >
                <span
                  class="malt-app__file-icon" :data-kind="fileType(entry)"
                  :class="{ 'is-dir': entry.kind === 'dir', 'is-file': entry.kind === 'file' }"
                  aria-hidden="true"
                >
                  <svg
                    v-if="entry.kind === 'dir'"
                    class="malt-app__octicon"
                    viewBox="0 0 16 16"
                    width="16"
                    height="16"
                  >
                    <path
                      d="M1.75 1A1.75 1.75 0 0 0 0 2.75v10.5C0 14.216.784 15 1.75 15h12.5A1.75 1.75 0 0 0 16 13.25v-8.5A1.75 1.75 0 0 0 14.25 3H7.5a.25.25 0 0 1-.2-.1l-.9-1.2A1.75 1.75 0 0 0 5 1Zm0 1.5H5c.079 0 .153.037.2.1l.9 1.2c.331.441.85.7 1.4.7h6.75a.25.25 0 0 1 .25.25v8.5a.25.25 0 0 1-.25.25H1.75a.25.25 0 0 1-.25-.25V2.75a.25.25 0 0 1 .25-.25Z"
                    />
                  </svg>
                  <svg v-else-if="entry.kind === 'file'" class="malt-app__octicon" viewBox="0 0 16 16" width="16" height="16">
                    <path
                      d="M2 1.75C2 .784 2.784 0 3.75 0h6.586c.464 0 .909.184 1.237.513l2.914 2.914c.329.328.513.773.513 1.237v9.586A1.75 1.75 0 0 1 13.25 16h-9.5A1.75 1.75 0 0 1 2 14.25Zm1.75-.25a.25.25 0 0 0-.25.25v12.5c0 .138.112.25.25.25h9.5a.25.25 0 0 0 .25-.25V6h-2.75A1.75 1.75 0 0 1 9 4.25V1.5Zm6.75.062V4.25c0 .138.112.25.25.25h2.688Z"
                    />
                  </svg>
                  <svg v-else class="malt-app__octicon" viewBox="0 0 16 16" width="16" height="16">
                    <circle cx="8" cy="8" r="5.25" fill="none" stroke="currentColor" stroke-width="1.5" />
                  </svg>
                </span>
                <span class="malt-app__name-text">{{ entry.name }}</span>
                <span
                  class="verified-dot"
                  :class="{
                    'is-valid': verificationState(entry.path) === true,
                    'is-invalid': verificationState(entry.path) === false
                  }"
                ></span>
              </button>
              <span class="malt-app__row-spacer">{{ fileType(entry) }}</span>
              <span class="malt-app__size">{{ formatSize(entry.size) || '—' }}</span>
              <span class="malt-app__row-menu">
                <button
                  type="button"
                  class="malt-app__more"
                  :disabled="interactionBusy"
                  :aria-expanded="openMenuPath === entry.path"
                  aria-label="Actions"
                  @click="toggleEntryMenu(entry)"
                >
                  <svg class="malt-app__octicon" viewBox="0 0 16 16" width="16" height="16" aria-hidden="true">
                    <path
                      d="M8 3a1.5 1.5 0 1 1 0-3 1.5 1.5 0 0 1 0 3Zm0 6.5a1.5 1.5 0 1 1 0-3 1.5 1.5 0 0 1 0 3ZM9.5 14.5a1.5 1.5 0 1 1-3 0 1.5 1.5 0 0 1 3 0Z"
                    />
                  </svg>
                </button>
                <span v-if="openMenuPath === entry.path" class="malt-app__menu">
                  <button v-if="entry.kind === 'dir'" type="button" @click="runEntryAction('open', entry)">
                    Open
                  </button>
                  <button v-if="entry.kind === 'file'" type="button" @click="runEntryAction('download', entry)">
                    Download
                  </button>
                  <button type="button" @click="runEntryAction('proof', entry)">Proof</button>
									<button
										v-if="canWriteBucket"
										type="button"
										class="malt-app__menu-danger"
										@click="runEntryAction('delete', entry)"
									>
										Delete
									</button>
                </span>
              </span>
            </div>
            </div>
            <div
              v-if="writeActivityPending"
              class="malt-app__write-overlay"
              role="status"
              aria-live="polite"
            >
              <div class="malt-app__write-overlay-card">
                <span class="malt-app__write-spinner" aria-hidden="true"></span>
                <div>
                  <strong>{{ writeOverlayTitle }}</strong>
                  <span>{{ operationStatusMessage || 'Preparing the next root state…' }}</span>
                  <small>New drops can still upload and wait for the next transaction.</small>
                </div>
              </div>
            </div>
          </section>

          <aside v-show="proofOpen" class="malt-app__proof-sidebar" aria-label="Directory ProofList">
            <div class="malt-app__proof-head">
              <h2>ProofList</h2>
              <span :class="{ 'is-valid': proofView?.verification?.valid }">
                {{ proofVerificationLabel(proofView) }}
              </span>
            </div>
            <template v-if="proofView">
              <dl>
                <div>
                  <dt>Path</dt>
                  <dd>{{ proofView.path || '/' }}</dd>
                </div>
              </dl>
              <div class="proof-actions">
                <button v-if="proofView?.authentication" type="button" :disabled="interactionBusy" @click="downloadAuthenticationProof">Download proof JSON</button>
                <button v-if="docsURL" type="button" :disabled="interactionBusy" @click="openVerifierPage">Verify page</button>
              </div>
              <pre v-if="proofOpen" class="malt-app__proof-json">{{ proofText }}</pre>
            </template>
            <p v-else class="malt-app__empty">ProofList is not available for this directory.</p>
          </aside>
        </div>

          </template>
        <section v-if="uploadResult && !uploadResult.selected" class="malt-app__result">
          <dl>
            <div>
              <dt>Candidate root</dt>
              <dd>{{ uploadResult.candidateRoot }}</dd>
            </div>
            <div>
              <dt>Changes</dt>
              <dd>{{ uploadResult.files.length }}</dd>
            </div>
			<div v-if="uploadResult.gatewayPush?.branch">
				<dt>Conflict branch</dt>
				<dd>{{ uploadResult.gatewayPush.branch.name }}</dd>
			</div>
          </dl>
          <p v-if="!uploadResult.selected" class="malt-app__status-line">
            <template v-if="uploadResult.gatewayPush?.status === 'branched'">
              This candidate is preserved on a conflict branch. Opening it locally does not replace main.
            </template>
            <template v-else>
              Write receipts do not authenticate a root transition. Review this candidate before opening it.
            </template>
          </p>
          <div v-if="!uploadResult.selected" class="malt-app__button-row">
            <button type="button" :disabled="interactionBusy" @click="openCandidateRoot">
              {{ uploadResult.gatewayPush?.status === 'branched' ? 'Open conflict candidate' : 'Open candidate root' }}
            </button>
          </div>
          <div class="malt-app__panel">
            <h2>Changes</h2>
            <pre>{{ uploadText }}</pre>
          </div>
        </section>
        </section>
      </main>
    </template>

		<Transition name="malt-app-success-toast">
			<div
				v-if="uploadSuccessToast"
				class="malt-app__success-toast"
				role="status"
				aria-live="polite"
				aria-atomic="true"
			>
				<svg viewBox="0 0 16 16" width="16" height="16" aria-hidden="true">
					<path d="M8 16A8 8 0 1 0 8 0a8 8 0 0 0 0 16Zm3.78-9.72-4.25 4.25a.75.75 0 0 1-1.06 0L4.22 8.28a.75.75 0 0 1 1.06-1.06L7 8.94l3.72-3.72a.75.75 0 0 1 1.06 1.06Z" />
				</svg>
				<span>{{ uploadSuccessToast }}</span>
			</div>
		</Transition>
  </section>
</template>
