import { sharedIdentity } from './shared-bucket.mjs'
import { watchHead, readHeadEvents } from '@dewebprotocol/malt/sync'
import { browserDeviceName, signingKeyID, signPush, verifyCommit } from './commit-signing.mjs'
import { authenticationBatchShape, writerTransactionID } from './authentication-batch.mjs'
import { authenticationLocation, readAuthenticatedContent } from './authenticated-unixfs.mjs'
import { inlineRawBytes, inlineRawTarget } from './inline-raw.mjs'
import { resolveWriterBinding } from './writer-lookup.mjs'
import { CID } from 'multiformats/cid'
import { sha256 } from 'multiformats/hashes/sha2'
import { createCASBlockStager, maxCASPutBatchBlocks, maxCASPutBatchDecodedBytes } from './cas-upload.mjs'
import { fetchImmutableWithRetry } from './immutable-fetch.mjs'
import { maltRootLayoutFromCID } from './malt-root.mjs'
import {
	authenticationDirectoryEntries,
	loadUnixFSWriterDirectory,
	loadUnixFSWriterSession,
	materializeUnixFSWithWriter,
	writerBackendForRoot
} from './unixfs-writer.mjs'
import {
	normalizeUnixFSLayout,
	unixFSLayoutFlatV1,
	unixFSLayoutRootedV1
} from './unixfs-layout.mjs'

export { unixFSLayoutFlatV1, unixFSLayoutRootedV1, writerBackendForRoot }

export const casPutBatchProfile = 'cas.put-batch/v0alpha1'
export const defaultGatewayURL = 'http://127.0.0.1:8080'
export const defaultCASURL = defaultGatewayURL
export const appFallbackStorageKey = 'malt-app-fallback-path'

export class GatewayAPIError extends Error {
  constructor(status, message) {
    super(message)
    this.name = 'GatewayAPIError'
    this.status = status
  }
}

export class GatewayIdentityError extends Error {
  constructor(message) {
    super(message)
    this.name = 'GatewayIdentityError'
  }
}

function monotonicMilliseconds() {
	return globalThis.performance?.now?.() ?? Date.now()
}

function elapsedMilliseconds(startedAt) {
	return Math.max(0, monotonicMilliseconds() - startedAt)
}

export const maltManifestCodecV2 = 0x310002

export function managedGatewayBaseURL(configuredURL, browserOrigin, fallback = defaultGatewayURL) {
	const selected = String(configuredURL || '').trim()
	if (!selected) return canonicalGatewayBaseURL(fallback)
	return canonicalGatewayBaseURL(new URL(selected, browserOrigin).toString())
}

export function bucketAllowsWrite(bucket) {
	return (
		!bucket?.encryption && bucket?.state === 'active' &&
		['writer', 'admin', 'owner'].includes(String(bucket?.role || ''))
	)
}

export function bucketCanOpen(bucket) {
	return Boolean(bucket?.id) && !bucket.encryption && bucket.state !== 'archived'
}


function buildSnapshotURL(baseURL, root, segments, bucketID) {
	const url = buildGatewayURL(baseURL, ['resolve', root])
	if (segments.length) url.pathname += '/' + segments.map(encodeURIComponent).join('/')
	if (bucketID) url.searchParams.set('bucket', String(bucketID).trim())
	return url
}







export function buildCASURL(baseURL, cid = '', bucketID = '') {
	return buildNativeGatewayURL(baseURL, bucketID, ['cas', ...(cid ? [cid] : [])])
}


export function buildBucketURL(baseURL, bucketID, suffix = []) {
	const selected = String(bucketID || '').trim()
	if (!selected) throw new Error('Bucket ID is required')
	return buildGatewayURL(baseURL, ['v1', 'buckets', selected, ...suffix])
}

export async function fetchGatewayIdentity({ baseURL, apiKey, signal }) {
	const url = buildGatewayURL(baseURL, ['v1', 'me'])
	const response = await fetch(url, gatewayRequestOptions(url, apiKey, { signal }))
	return validateGatewayIdentity(await readJSONResponse(response))
}

export async function fetchGoogleAccess({ baseURL, signal }) {
  const url = buildGatewayURL(baseURL, ['v1', 'auth', 'google'])
  assertSecureCredentialURL(url)
  const response = await fetch(url, gatewayRequestOptions(url, '', { signal }))
  return readJSONResponse(response)
}

export async function registerAccount({ baseURL, email, username, password, displayName, signal }) {
  const url = buildGatewayURL(baseURL, ['v1', 'auth', 'register'])
  assertSecureCredentialURL(url)
  const response = await fetch(url, gatewayRequestOptions(url, '', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      email: String(email || '').trim(),
      username: String(username || '').trim(),
      password: String(password || ''),
      ...(String(displayName || '').trim() ? { display_name: String(displayName).trim() } : {})
    }),
    signal
  }))
  return validateAuthSession(await readJSONResponse(response))
}

export async function loginAccount({ baseURL, login, password, signal }) {
  const url = buildGatewayURL(baseURL, ['v1', 'auth', 'login'])
  assertSecureCredentialURL(url)
  const response = await fetch(url, gatewayRequestOptions(url, '', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      login: String(login || '').trim(),
      password: String(password || '')
    }),
    signal
  }))
  return validateAuthSession(await readJSONResponse(response))
}

export async function beginPasskeyLogin({ baseURL, signal }) {
  const url = buildGatewayURL(baseURL, ['v1', 'auth', 'passkeys', 'login', 'options'])
  assertSecureCredentialURL(url)
  const response = await fetch(url, gatewayRequestOptions(url, '', { method: 'POST', signal }))
  return validatePasskeyOptions(await readJSONResponse(response))
}

export async function finishPasskeyLogin({ baseURL, ceremonyID, credential, signal }) {
  const url = buildGatewayURL(baseURL, ['v1', 'auth', 'passkeys', 'login'])
  assertSecureCredentialURL(url)
  const response = await fetch(url, gatewayRequestOptions(url, '', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ ceremony_id: ceremonyID, credential }),
    signal
  }))
  return validateAuthSession(await readJSONResponse(response))
}

export async function beginPasskeyRegistration({ baseURL, expectedAccount, signal }) {
  const url = buildGatewayURL(baseURL, ['v1', 'auth', 'passkeys', 'register', 'options'])
  assertSecureCredentialURL(url)
  const response = await fetch(url, gatewayRequestOptions(url, '', { expectedAccount, method: 'POST', signal }))
  return validatePasskeyOptions(await readJSONResponse(response))
}

export async function finishPasskeyRegistration({
  baseURL,
  expectedAccount,
  ceremonyID,
  name,
  credential,
  signal
}) {
  const url = buildGatewayURL(baseURL, ['v1', 'auth', 'passkeys', 'register'])
  assertSecureCredentialURL(url)
  const response = await fetch(url, gatewayRequestOptions(url, '', {
    expectedAccount,
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      ceremony_id: ceremonyID,
      name: String(name || '').trim(),
      credential
    }),
    signal
  }))
  const value = await readJSONResponse(response)
  if (!value?.passkey?.id || !value.passkey.name) {
    throw new Error('gateway returned an invalid passkey')
  }
  return value.passkey
}

export async function fetchPasskeys({ baseURL, expectedAccount, signal }) {
  const url = buildGatewayURL(baseURL, ['v1', 'profile', 'passkeys'])
  const response = await fetch(url, gatewayRequestOptions(url, '', { expectedAccount, signal }))
  const value = await readJSONResponse(response)
  if (!Array.isArray(value?.passkeys)) throw new Error('gateway returned an invalid passkey list')
  return value.passkeys.map((passkey) => {
    if (!passkey?.id || !passkey.name) throw new Error('gateway returned an invalid passkey')
    return passkey
  })
}

async function profileRequest(baseURL, segments, options) {
  const url = buildGatewayURL(baseURL, ['v1', 'profile', ...segments])
  const response = await fetch(url, gatewayRequestOptions(url, '', options))
  return readJSONResponse(response)
}

export async function listAppSubmissions({ baseURL, expectedAccount, queue, before, signal }) {
  const url = buildGatewayURL(baseURL, ['v1', queue ? 'admin' : 'profile', 'app-submissions'])
  if (queue) url.searchParams.set('queue', queue)
  if (before) url.searchParams.set('before', before)
  const page = await readJSONResponse(await fetch(url, gatewayRequestOptions(url, '', { expectedAccount, signal })))
  if (!Array.isArray(page.submissions)) throw new Error('Submission list unavailable.')
  return page
}

export async function submitApp({ baseURL, expectedAccount, repository, signal }) {
  return profileRequest(baseURL, ['app-submissions'], {
    expectedAccount,
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ repository }), signal
  })
}

export async function reviewSubmission({ baseURL, id, status, feedback, signal }) {
  const url = buildGatewayURL(baseURL, ['v1', 'admin', 'app-submissions', id])
  return readJSONResponse(await fetch(url, gatewayRequestOptions(url, '', {
    method: 'PATCH', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ status, feedback }), signal
  })))
}

async function checkedSigningKey(key) {
  if (!key || typeof key.name !== 'string' || typeof key.labeled !== 'boolean' ||
      key.id !== await signingKeyID(key.format, key.public_key)) {
    throw new Error('Invalid signing key record')
  }
  return key
}

export async function fetchSigningKeys({ baseURL, expectedAccount, author, signal }) {
  const data = await profileRequest(baseURL, ['signing-keys'], { expectedAccount, signal })
  if (!author || data.author !== author || !Array.isArray(data.keys)) throw new Error('Unexpected signing key list')
  return Promise.all(data.keys.map(checkedSigningKey))
}

export async function labelSigningKey({ baseURL, expectedAccount, author, signal, name, format, public_key }) {
  const id = await signingKeyID(format, public_key)
  const label = name.trim()
  if (!author || !label) throw new Error('A device name is required')
  const key = await checkedSigningKey(await profileRequest(baseURL, ['signing-keys'], {
    expectedAccount,
    method: 'POST', headers: { 'Content-Type': 'application/json' }, signal,
    body: JSON.stringify({ author, format, public_key, name: label })
  }))
  if (key.id !== id || !key.labeled || key.name !== label) throw new Error('Unexpected signing key label')
  return key
}

export async function unlabelSigningKey({ baseURL, expectedAccount, author, id, signal }) {
  if (!/^key_[a-zA-Z0-9_-]{43}$/.test(id)) throw new Error('Invalid signing key ID')
  if (!author) throw new Error('Missing signing key owner')
  const url = buildGatewayURL(baseURL, ['v1', 'profile', 'signing-keys', id])
  url.searchParams.set('author', author)
  await readJSONResponse(await fetch(url, gatewayRequestOptions(url, '', { expectedAccount, method: 'DELETE', signal })))
}

export async function fetchLoginDevices({ baseURL, expectedAccount, author, tenant, signal }) {
  const { devices } = await profileRequest(baseURL, ['devices'], { expectedAccount, signal })
  if (devices === null) return []
  if (!Array.isArray(devices)) throw new Error('Unexpected login device list')
  return Promise.all(devices.map(async device => {
    if (device.kind !== 'device' || !device.id || device.principal_id !== author || device.tenant_id !== tenant) {
      throw new Error('Unexpected login device')
    }
    return { ...device, fingerprint: await signingKeyID('ed25519', device.public_key) }
  }))
}

export async function revokeLoginDevice({ baseURL, expectedAccount, id, signal }) {
  if (!id) throw new Error('Device ID is required')
  await profileRequest(baseURL, ['devices', id], { expectedAccount, method: 'DELETE', signal })
}

export async function deletePasskey({ baseURL, expectedAccount, passkeyID, signal }) {
  const selected = String(passkeyID || '').trim()
  if (!selected) throw new Error('passkey ID is required')
  const url = buildGatewayURL(baseURL, ['v1', 'profile', 'passkeys', selected])
  const response = await fetch(url, gatewayRequestOptions(url, '', { expectedAccount, method: 'DELETE', signal }))
  await readJSONResponse(response)
}

export async function logoutAccount({ baseURL, signal }) {
  const url = buildGatewayURL(baseURL, ['v1', 'auth', 'logout'])
  const response = await fetch(url, gatewayRequestOptions(url, '', { method: 'POST', signal }))
  await readJSONResponse(response)
}

function validatePasskeyOptions(value) {
  if (
    !value ||
    typeof value !== 'object' ||
    typeof value.ceremony_id !== 'string' ||
    !value.ceremony_id ||
    !value.publicKey ||
    typeof value.publicKey !== 'object'
  ) {
    throw new Error('gateway returned invalid passkey options')
  }
  return { ceremonyID: value.ceremony_id, publicKey: value.publicKey }
}

export async function fetchAccountProfile({ baseURL, expectedAccount, signal }) {
  const url = buildGatewayURL(baseURL, ['v1', 'profile'])
  const response = await fetch(url, gatewayRequestOptions(url, '', { expectedAccount, signal }))
  return validateAccountUser((await readJSONResponse(response)).user)
}

export async function updateAccountProfile({ baseURL, expectedAccount, displayName, signal }) {
  const url = buildGatewayURL(baseURL, ['v1', 'profile'])
  const response = await fetch(url, gatewayRequestOptions(url, '', {
    expectedAccount,
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ display_name: String(displayName || '').trim() }),
    signal
  }))
  return validateAccountUser((await readJSONResponse(response)).user)
}

export async function fetchAdminOverview({ baseURL, signal }) {
  const url = buildGatewayURL(baseURL, ['v1', 'admin', 'overview'])
  const response = await fetch(url, gatewayRequestOptions(url, '', { signal }))
  const value = await readJSONResponse(response)
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    throw new Error('gateway returned invalid admin statistics')
  }
  return value
}

export async function fetchAdminUsers({ baseURL, signal }) {
  const url = buildGatewayURL(baseURL, ['v1', 'admin', 'users'])
  const response = await fetch(url, gatewayRequestOptions(url, '', { signal }))
  const value = await readJSONResponse(response)
  const values = value?.users
  if (!Array.isArray(values)) throw new Error('gateway returned an invalid user list')
  return values.map(validateAccountUser)
}

export async function updatePlanCapacity({ baseURL, plan, quotaBytes, signal }) {
  const url = buildGatewayURL(baseURL, ['v1', 'admin', 'tiers', plan.id])
  const response = await fetch(url, gatewayRequestOptions(url, '', {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ expected_quota_bytes: plan.quota_bytes, quota_bytes: quotaBytes }),
    signal
  }))
  const { tier } = await readJSONResponse(response)
  if (tier?.id !== plan.id || tier.quota_bytes !== quotaBytes) throw new Error('Invalid plan response')
  return tier
}

export async function updateAdminUserTier({ baseURL, userID, tier, signal }) {
  const selectedUserID = String(userID || '').trim()
  if (!selectedUserID) throw new Error('user ID is required')
  const url = buildGatewayURL(baseURL, ['v1', 'admin', 'users', selectedUserID, 'tier'])
  const response = await fetch(url, gatewayRequestOptions(url, '', {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ tier: String(tier || '').trim() }),
    signal
  }))
  return validateAccountUser((await readJSONResponse(response)).user)
}

export async function fetchBuckets({ baseURL, apiKey, expectedAccount, signal }) {
	const url = buildGatewayURL(baseURL, ['v1', 'buckets'])
	const response = await fetch(url, gatewayRequestOptions(url, apiKey, { expectedAccount, signal }))
	const payload = await readJSONResponse(response)
	if (!Array.isArray(payload.buckets)) throw new Error('gateway did not return a Bucket list')
	const buckets = payload.buckets.map(validateBucketView)
	if (new Set(buckets.map((bucket) => bucket.id)).size !== buckets.length) {
		throw new Error('gateway returned duplicate Buckets')
	}
	return buckets
}

export async function createBucket({
	baseURL,
	apiKey,
	name,
	quotaBytes = 0,
	layout = unixFSLayoutRootedV1,
	signal
}) {
	const selectedName = String(name || '').trim()
	const selectedQuota = normalizeBucketQuota(quotaBytes)
	const selectedLayout = normalizeUnixFSLayout(layout)
	if (!selectedName) throw new Error('Bucket name is required')
	const url = buildGatewayURL(baseURL, ['v1', 'buckets'])
	const response = await fetch(url, gatewayRequestOptions(url, apiKey, {
		method: 'POST',
		headers: { 'Content-Type': 'application/json' },
		body: JSON.stringify({
			name: selectedName,
			layout: selectedLayout,
			quota_bytes: selectedQuota || undefined
		}),
		signal
	}))
	return validateBucketView(await readJSONResponse(response))
}

export async function updateBucketSettings({ baseURL, apiKey, bucketID, quotaBytes, layout, signal }) {
	const changeLayout = layout !== undefined
	const body = {}
	if (changeLayout) body.layout = normalizeUnixFSLayout(layout)
	if (!changeLayout || quotaBytes !== undefined) body.quota_bytes = normalizeBucketQuota(quotaBytes)
	const url = buildBucketURL(baseURL, bucketID, [changeLayout ? 'layout' : 'quota'])
	const response = await fetch(url, gatewayRequestOptions(url, apiKey, {
		method: 'PATCH',
		headers: { 'Content-Type': 'application/json' },
		body: JSON.stringify(body),
		signal
	}))
	const updated = validateBucketView(await readJSONResponse(response))
	if (updated.id !== bucketID || (changeLayout && updated.layout !== body.layout)) {
		throw new Error('Gateway returned inconsistent Bucket settings')
	}
	return updated
}

export async function deleteBucket({ baseURL, apiKey, bucketID, signal }) {
	const selectedBucket = String(bucketID || '').trim()
	if (!selectedBucket) throw new Error('Bucket ID is required')
	const url = buildBucketURL(baseURL, selectedBucket)
	const response = await fetch(url, gatewayRequestOptions(url, apiKey, {
		method: 'DELETE',
		signal
	}))
	const deleted = validateBucketView(await readJSONResponse(response))
	if (deleted.id !== selectedBucket || deleted.state !== 'archived') {
		throw new Error('gateway returned an inconsistent deleted Bucket')
	}
	return deleted
}

export async function fetchBucketGraph({ baseURL, bucketID, apiKey, signal, root, select, blocks, require, open }) {
  const url = buildBucketURL(baseURL, bucketID, ['snapshot'])
  const options = gatewayRequestOptions(url, apiKey, {
    method: 'POST', signal, headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ root, select, blocks, require, open })
  })
  const response = await fetch(url, options).catch(error => {
    signal?.throwIfAborted()
    // Only a transport failure before headers can select the ordinary
    // verified opening path. Never downgrade a rejected or invalid snapshot.
    if (open && error instanceof TypeError) {
      throw Object.assign(new Error('Bucket snapshot connection failed', { cause: error }), { code: 'snapshot_transport' })
    }
    throw error
  })
  const reader = response.body?.getReader()
  if (!reader) throw new Error('Empty snapshot response')
  const decoder = new TextDecoder('utf-8', { fatal: true })
  let text = '', size = 0
  try {
    for (;;) {
      const { done, value } = await reader.read()
      if (done) break
      size += value.byteLength
      if (size > 10 * 1024 * 1024) throw new Error('Bucket snapshot too large')
      text += decoder.decode(value, { stream: true })
    }
    return parseJSONResponse(response, text + decoder.decode())
  } finally {
    await reader.cancel().catch(() => {})
  }
}

export async function fetchBucketRefs({ baseURL, bucketID, apiKey, signal, since }) {
	const url = buildBucketURL(baseURL, bucketID, ['branches'])
	if (since !== undefined) {
		if (!Number.isSafeInteger(since) || since < 1) throw new Error('Invalid Bucket refs cursor')
		url.searchParams.set('since', String(since))
	}
	const response = await fetch(url, gatewayRequestOptions(url, apiKey, { signal }))
	const result = await readJSONResponse(response)
	if (response.status !== 200) throw new Error('Invalid Bucket refs response')
	return validateBucketRefs(result, bucketID, since)
}

function validateBucketRefs(result, bucketID, since) {
	if (!Number.isSafeInteger(result?.revision) || result.revision < 1) {
		throw new Error('Invalid Bucket refs revision')
	}
	const { revision } = result
	if (result.unchanged === true) {
		if (revision !== since || 'branches' in result) throw new Error('Invalid unchanged Bucket refs')
		return { revision, unchanged: true }
	}
	if ((since !== undefined && revision <= since) || result.default_branch !== 'main' || !Array.isArray(result.branches)) {
		throw new Error('Invalid Bucket branch list')
	}
	const refs = result.branches.map(ref => validateBucketRef(ref, bucketID))
	if (new Set(refs.map(ref => ref.name)).size !== refs.length ||
		!refs.some(ref => ref.kind === 'main') ||
		refs.some(ref => ref.kind === 'main' ? ref.name !== 'main' :
			!ref.name.startsWith(ref.kind === 'conflict' ? 'conflicts/' : 'heads/'))) {
		throw new Error('Invalid Bucket branch identity')
	}
	refs.sort((a, b) => Number(b.kind === 'main') - Number(a.kind === 'main') || a.name.localeCompare(b.name))
	return { revision, default_branch: result.default_branch, branches: refs }
}

// The receipt describes this Push. Its optional snapshot may also include
// subsequent writes, including a newer main on an idempotent replay.
export function publicationBucketRefs(result, bucketID) {
	const snapshot = validateBucketRefs(result.bucket_head, bucketID)
	const main = snapshot.branches[0]
	const matches = (actual, expected) => actual?.revision === expected.revision &&
		(actual.commit_id || '') === (expected.commit_id || '') && sameOptionalCID(actual.root, expected.root)
	if (main.revision <= result.head.revision && !matches(main, result.head)) {
		throw new Error('Bucket snapshot does not cover the published head')
	}
	if (result.status === 'branched' &&
		!matches(snapshot.branches.find(ref => ref.name === result.branch.name), result.branch)) {
		throw new Error('Bucket snapshot does not contain the saved conflict')
	}
	return snapshot
}

async function signingInfo(baseURL, bucketID, apiKey, signal) {
	const url = buildBucketURL(baseURL, bucketID, ['signing-info'])
	const info = await readJSONResponse(await fetch(url, gatewayRequestOptions(url, apiKey, { signal })))
	if (!info?.author || !info.merge_key) throw new Error('Missing Gateway signing identity')
	return info
}

// An in-flight write can overlap identity lookup with uploading its data.
// Only consume a completed lookup once, for the same access and a fresh push.
export function prefetchBucketSigning({ baseURL, bucketID, apiKey }, signal) {
	const start = performance.now()
	let ready
	let consumed = false
	void signingInfo(baseURL, bucketID, apiKey, signal).then(info => { ready = info }, () => {})
	return access => {
		if (consumed) return
		consumed = true
		if (!signal.aborted && performance.now() - start < 3000 &&
			access.baseURL === baseURL && access.bucketID === bucketID && access.apiKey === apiKey) return ready
	}
}

export function fetchBranchCommit(access, branch) {
	return createBranchCommitReader(access)(branch)
}

// One signing identity per history page. Never share it across access scopes.
export function createBranchCommitReader({ baseURL, bucketID, apiKey, signal }) {
	let identity
	return async branch => {
		const url = buildBucketURL(baseURL, bucketID, ['commits', branch.commit_id])
		const [result, info] = await Promise.all([
			fetch(url, gatewayRequestOptions(url, apiKey, { signal })).then(readJSONResponse),
			identity ??= signingInfo(baseURL, bucketID, apiKey, signal)
		])
		return checkedBranch(result, bucketID, branch, info)
	}
}

function checkedBranch(result, bucketID, branch, info) {
	if (!info?.author || !info.merge_key) throw new Error('Missing Gateway signing identity')
	const commit = validateBucketCommit(result, bucketID, 'branch commit')
	if (commit.id !== branch.commit_id || !sameCID(commit.root, branch.root)) {
		throw new Error('Commit does not match selected branch')
	}
	return verifyBranchCommit(commit, info)
}

export async function fetchBucketOpening(request) {
	const result = await fetchBucketGraph({ ...request, open: true })
	const refs = validateBucketRefs(result.refs, request.bucketID)
	const main = refs.branches[0]
	if (main.commit_id) await checkedBranch(result.commit, request.bucketID, main, result.signing)
	if (result.graph && result.graph.root !== main.root) throw new Error('Snapshot differs from main')
	return { refs, main, graph: result.graph }
}

async function verifyBranchCommit(commit, info) {
	await verifyCommit(commit, info.merge_key)
	// The Gateway can supply a friendly label, but only the public key
	// fingerprint can be derived from the signed bytes.
	const keyID = await signingKeyID(commit.format, commit.public_key)
	const device = commit.signing_device
	if (device && (device.key_id !== keyID || (device.method === 'gateway') !== (commit.signer === 'gateway'))) {
		throw new Error('Signing device does not match the commit')
	}
	return { ...commit, signing_device: { ...device, key_id: keyID } }
}

export async function createBucketBranch({ baseURL, bucketID, apiKey, signal }, branch, name) {
	const url = buildBucketURL(baseURL, bucketID, ['branches'])
	const response = await fetch(url, gatewayRequestOptions(url, apiKey, {
		method: 'POST', headers: { 'Content-Type': 'application/json' },
		body: JSON.stringify({ name, from_commit: branch.commit_id }), signal
	}))
	const ref = validateBucketRef(await readJSONResponse(response), bucketID, { name: 'heads/' + name, kind: 'explicit' })
	if (ref.commit_id !== branch.commit_id || !sameCID(ref.root, branch.root)) {
		throw new Error('New branch does not point to the selected commit')
	}
	return ref
}

// Notifications only identify candidate revisions. Selection and local
// verification belong to the active workspace.
export function watchBucketHead({ baseURL, bucketID, apiKey, signal, read, onHead, onError, pollInterval = 30_000 }) {
	return watchHead({
		signal, onHead, onError, pollInterval, read,
		async stream(signal, emit) {
			// Each connection starts with a fresh Bucket cursor. Periodic
			// checks still cover missed notifications and stalled proxies.
			const stop = new AbortController()
			const live = AbortSignal.any([signal, stop.signal])
			const url = buildBucketURL(baseURL, bucketID, ['head', 'events'])
			const response = await fetch(url, gatewayRequestOptions(url, apiKey, {
				signal: live, headers: { Accept: 'text/event-stream' }
			}))
			if (!response.ok) await readJSONResponse(response)
			let timer
			async function poll() {
				try {
					const head = await read(live)
					if (!live.aborted) await emit(head)
				} catch {
					// Rejoin the SDK's bounded fallback read and access checks.
					stop.abort()
				}
				if (!live.aborted) timer = setTimeout(poll, pollInterval)
			}
			timer = setTimeout(poll, pollInterval)
			try {
				await readHeadEvents(response, live, value => {
					const head = validateBucketRef(value, bucketID, { name: 'main', kind: 'main' })
					if (!Number.isSafeInteger(head.refs_revision) || head.refs_revision < 1) {
						throw new Error('Invalid Bucket event cursor')
					}
					return emit(head)
				})
			} finally {
				clearTimeout(timer)
				stop.abort()
			}
		}
	})
}

function validateGatewayIdentity(value) {
	if (!value || typeof value !== 'object' || Array.isArray(value)) {
		throw new GatewayIdentityError('gateway returned an invalid identity')
	}
  const authMethod = String(value.auth_method || '').trim()
	const identity = {
		tenant_id: String(value.tenant_id || '').trim(),
		principal_id: String(value.principal_id || '').trim(),
		credential_id: String(value.credential_id || '').trim(),
    ...(authMethod ? { auth_method: authMethod } : {})
	}
	if (
    !identity.tenant_id ||
    !identity.principal_id ||
    (authMethod && !['session', 'api_key'].includes(authMethod)) ||
    (authMethod === 'api_key' && !identity.credential_id)
  ) {
		throw new GatewayIdentityError('gateway returned an incomplete identity')
	}
	return identity
}

function validateAuthSession(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    throw new Error('gateway returned an invalid authentication response')
  }
  return { user: validateAccountUser(value.user) }
}

function validateAccountUser(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    throw new Error('gateway returned invalid account information')
  }
  const user = {
    id: String(value.id || '').trim(),
    tenant_id: String(value.tenant_id || '').trim(),
    principal_id: String(value.principal_id || '').trim(),
    email: String(value.email || '').trim(),
    username: String(value.username || '').trim(),
    display_name: String(value.display_name || '').trim(),
    system_role: String(value.system_role || '').trim(),
    tier: String(value.tier || '').trim(),
    quota_bytes: normalizeNonNegativeNumber(value.quota_bytes),
    used_bytes: normalizeNonNegativeNumber(value.used_bytes),
    reserved_bytes: normalizeNonNegativeNumber(value.reserved_bytes),
    provisioning_state: String(value.provisioning_state || '').trim(),
    provisioning_error: String(value.provisioning_error || '').trim(),
    created_at: String(value.created_at || '').trim(),
    updated_at: String(value.updated_at || '').trim()
  }
  if (
    !user.id ||
    !user.tenant_id ||
    !user.principal_id ||
    !user.email ||
    !user.username ||
    !['user', 'admin'].includes(user.system_role)
  ) {
    throw new Error('gateway returned incomplete account information')
  }
  return user
}

function normalizeNonNegativeNumber(value) {
  const selected = Number(value ?? 0)
  return Number.isFinite(selected) && selected >= 0 ? selected : 0
}

function validateBucketView(value) {
	if (!value || typeof value !== 'object' || Array.isArray(value)) {
		throw new Error('gateway returned an invalid Bucket')
	}
	if (value.encryption !== undefined && !['','e2ee'].includes(value.encryption)) throw new Error('Unknown Bucket encryption mode')
	const bucket = {
    ...sharedIdentity(value),
		...(value.encryption ? {encryption:value.encryption} : {}),
		...(value.inline_raw === true && !value.encryption ? { inline_raw: true } : {}),
		...(value.atomic_transactions === true && !value.encryption ? { atomic_transactions: true } : {}),
		...(value.graph_snapshot === true && !value.encryption ? { graph_snapshot: true,
			...(value.open_snapshot === true ? { open_snapshot: true } : {}) } : {}),
		id: String(value.id || '').trim(),
		tenant_id: String(value.tenant_id || '').trim(),
		name: String(value.name || '').trim(),
		state: String(value.state || '').trim(),
		role: String(value.role || '').trim(),
		created_by: String(value.created_by || '').trim(),
		layout: normalizeUnixFSLayout(value.layout),
		layout_editable: value.layout_editable === true && !value.encryption,
		quota_bytes: normalizeNonNegativeNumber(value.quota_bytes),
		used_bytes: normalizeNonNegativeNumber(value.used_bytes),
		reserved_bytes: normalizeNonNegativeNumber(value.reserved_bytes),
		created_at: String(value.created_at || '').trim(),
		updated_at: String(value.updated_at || '').trim()
	}
	if (
		!bucket.id ||
		!bucket.tenant_id ||
		!bucket.name ||
		!['active', 'read_only', 'archived'].includes(bucket.state) ||
		!['reader', 'writer', 'admin', 'owner'].includes(bucket.role)
	) {
		throw new Error('gateway returned invalid Bucket metadata')
	}
	return bucket
}

function normalizeBucketQuota(value) {
	if (!Number.isSafeInteger(value) || value < 0) {
		throw new Error('Bucket quota must be a non-negative safe integer')
	}
	return value
}

// Only retry calls with a stable transaction/push ID. Read the body here so
// losing the response after a successful commit reuses the exact signed bytes.
async function sendIdempotentWrite(url, options, beforeDelivery) {
	const { signal } = options
	const small = options.body.length <= 64 * 1024
	const transient = [408, 502, 503, 504]
	for (let attempt = 0; ; attempt++) {
		signal?.throwIfAborted()
		// Check revocable permissions after any backoff. A failed check must
		// never be treated as a network failure that warrants another POST.
		if (beforeDelivery) {
			await beforeDelivery(signal)
			signal?.throwIfAborted()
		}
		// Don't spend the entire file-upload budget on a stalled small delta
		// or push. A timeout is not a rejection: replay the exact same ID.
		const deadline = small ? AbortSignal.timeout(attempt ? 15000 : 6000) : null
		const live = deadline && signal ? AbortSignal.any([signal, deadline]) : deadline || signal
		let response
		try {
			response = await fetch(url, { ...options, signal: live })
			const text = await response.text()
			if (attempt || !transient.includes(response.status)) return { response, text }
		} catch (error) {
			if (signal?.aborted || (response && !response.ok && !transient.includes(response.status))) throw error
			if (attempt && deadline?.aborted) throw new Error('Save not confirmed. Check your connection and retry.')
			if (attempt || (!deadline?.aborted && !(error instanceof TypeError))) throw error
		}
		signal?.throwIfAborted()
		await new Promise(resolve => {
			const done = () => {
				clearTimeout(timer)
				signal?.removeEventListener('abort', done)
				resolve()
			}
			const timer = setTimeout(done, 250)
			signal?.addEventListener('abort', done, { once: true })
		})
	}
}

export async function pushBucketRoot({
	expectedAccount,
	beforePush,
	beforeDelivery,
	transaction,
	transactionAuthor,
	kms,
	takeSigningInfo,
	retryState,
	baseURL,
	bucketID,
	apiKey,
	pushID,
	createdAt,
	baseCommit,
	baseRoot,
	baseRevision,
	candidateRoot,
	message,
	mergePolicy = '',
	signal
}) {
	const selectedBucket = String(bucketID || '').trim()
	const selectedPushID = String(pushID || '').trim()
	const selectedBaseCommit = String(baseCommit || '').trim()
	const selectedBaseRoot = String(baseRoot || '').trim()
	const selectedCandidateRoot = String(candidateRoot || '').trim()
	const selectedBaseRevision = Number(baseRevision || 0)
	const selectedMessage = String(message || '').trim()
	if (!selectedBucket) throw new Error('Bucket ID is required')
	if (!selectedPushID) throw new Error('Bucket push ID is required')
	if (mergePolicy !== '' && mergePolicy !== 'preserve') throw new Error('Unsupported Bucket merge policy')
	parseCID(selectedCandidateRoot)
	if (selectedBaseRoot) parseCID(selectedBaseRoot)
	if (!Number.isSafeInteger(selectedBaseRevision) || selectedBaseRevision < 0) {
		throw new Error('Bucket base revision must be a non-negative safe integer')
	}
	const emptyBase = !selectedBaseCommit && !selectedBaseRoot && selectedBaseRevision === 0
	const populatedBase = Boolean(selectedBaseCommit && selectedBaseRoot && selectedBaseRevision >= 1)
	if (!emptyBase && !populatedBase) throw new Error('Bucket base commit, root, and revision must describe one observation')
	const url = buildBucketURL(baseURL, bucketID, [transaction ? 'transactions' : 'push'])
	if (transaction && (!transactionAuthor || mergePolicy !== 'preserve' ||
		transaction.update.delta.transaction_id !== selectedPushID || transaction.update.r1 !== selectedCandidateRoot ||
		(selectedBaseRoot && transaction.update.r0 !== selectedBaseRoot))) {
		throw new Error('Transaction does not match the signed Bucket version')
	}
	// A preserved edit only accepts a client commit. The authenticated session
	// already identifies its author and no Gateway merge key is needed.
	const info = transaction ? { author: transactionAuthor } :
		(!retryState?.signed && takeSigningInfo?.({ baseURL, bucketID: selectedBucket, apiKey })) ||
		await signingInfo(baseURL, selectedBucket, apiKey, signal)
	// The policy must be identical on the wire, in the signature and on retry.
	// Leave it absent for ordinary Files pushes, which allow automatic merges.
	const request = Object.freeze({
		push_id: selectedPushID, base_commit: selectedBaseCommit, base_root: selectedBaseRoot,
		candidate_root: selectedCandidateRoot, base_revision: selectedBaseRevision, message: selectedMessage,
		...(mergePolicy && { merge_policy: mergePolicy })
	})
	// A manual retry may run after another tab has changed the signing provider.
	// Reuse the original signature only for this exact request and current author.
	const binding = JSON.stringify([String(url), info.author, request, createdAt])
	if (retryState?.signed && retryState.binding !== binding) {
		throw new Error('Pending signature belongs to a different Bucket push or account')
	}
	const signed = retryState?.signed || (kms
		? await kms.sign(baseURL, selectedBucket, info.author, request, createdAt, signal)
		: await signPush(baseURL, selectedBucket, info.author, request, createdAt))
	if ((signed.merge_policy ?? '') !== mergePolicy) {
		throw new Error('The signing provider did not sign the requested merge policy.')
	}
	if (retryState) Object.assign(retryState, { binding, signed })
	const push = { ...request, signed_commit: signed }
	// A one-shot approval may journal the signed commit. Transport retries
	// must replay the same request without consuming that approval twice.
	if (beforePush) await beforePush(signed)
	const { response, text } = await sendIdempotentWrite(url, gatewayRequestOptions(url, apiKey, {
		expectedAccount,
		method: 'POST', headers: {
			...writeHeaders('application/json', bucketID, transaction?.layout),
			...(transaction ? { Prefer: 'return=minimal' } : {}),
			'X-Malt-Device-Name': browserDeviceName()
		},
		body: JSON.stringify(transaction ? { cas: transaction.cas, update: transaction.update, push } : push), signal
	}), beforeDelivery)
	let payload
	try {
		payload = JSON.parse(text)
	} catch (err) {
		throw new Error(`invalid JSON response: ${err.message}`)
	}
	if (response.status !== 201 && response.status !== 409) {
		throw new Error(apiErrorMessage(response, payload, text))
	}
	if (response.status === 409 && payload?.status !== 'branched') {
		throw new Error(apiErrorMessage(response, payload, text))
	}
	const publication = transaction ? transactionPublication(payload, signed, transaction.update) : payload
	const result = validateBucketPushResult(publication, response.status, {
		bucketID: selectedBucket,
		baseCommit: selectedBaseCommit,
		baseRoot: selectedBaseRoot,
		baseRevision: selectedBaseRevision,
		candidateRoot: selectedCandidateRoot,
		changeSetCID: '',
		mergePolicy,
		message: selectedMessage
	})
	if (transaction && result.status === 'fast_forward' && result.head.revision !== selectedBaseRevision + 1) {
		throw new Error('Transaction did not advance exactly one revision')
	}
	await verifyCommit(result.candidate, info.merge_key)
	if (result.commit !== result.candidate) await verifyCommit(result.commit, info.merge_key)
	const candidate = result.candidate
	if (candidate.signer !== 'client' || candidate.format !== signed.format || candidate.public_key !== signed.public_key ||
			candidate.author !== info.author || candidate.push_id !== selectedPushID ||
			candidate.base_revision !== selectedBaseRevision || candidate.branch ||
			(createdAt && signed.id !== candidate.id) ||
			(result.status === 'merged' && (result.commit.signer !== 'gateway' || result.commit.push_id !== selectedPushID ||
			result.commit.base_revision !== selectedBaseRevision || result.commit.branch || result.commit.merge_policy))) {
		throw new Error('Signed commit does not match this push')
	}
	return result
}

// Transactions preserve the exact client signature, including on retry.
// Only use the retained commit, never a replacement supplied by the server.
function transactionPublication(value, signed, update) {
	const { status, commit_id, refs_revision, revision, updated_at, receipt } = value ?? {}
	if (commit_id !== signed.id || !Number.isSafeInteger(refs_revision) || refs_revision < 1 ||
		receipt?.transaction_id !== signed.push_id || receipt.root !== signed.root || receipt.base !== update.r0) {
		throw new Error('Transaction does not match the signed commit and batch')
	}
	const publication = { status, refs_revision, receipt, candidate: signed, commit: signed }
	if (status === 'branched') {
		const { head, branch, merge_base, conflicts } = value
		return { ...publication, head, branch, merge_base, conflicts }
	}
	if (status !== 'fast_forward' || typeof updated_at !== 'string' || Number.isNaN(Date.parse(updated_at)) ||
		refs_revision < revision || value.branch != null || value.merge_base || !hasNoConflicts(value.conflicts)) {
		throw new Error('Invalid transaction publication')
	}
	const head = { bucket_id: signed.bucket_id, kind: 'main', name: 'main', state: 'open',
		commit_id, revision, updated_at, root: receipt.root }
	return { ...publication, head }
}

function validateBucketPushResult(value, statusCode, request) {
	if (!value || typeof value !== 'object' || Array.isArray(value)) {
		throw new Error('gateway returned an invalid Bucket push result')
	}
	const expectedStatus = statusCode === 409 ? 'branched' : null
	if (expectedStatus ? value.status !== expectedStatus : !['fast_forward', 'merged'].includes(value.status)) {
		throw new Error(`gateway returned an inconsistent Bucket push status ${JSON.stringify(value.status)}`)
	}
	if (request.mergePolicy === 'preserve' && value.status === 'merged') {
		throw new Error('gateway merged a Bucket push that required conflict preservation')
	}
	const head = validateBucketRef(value.head, request.bucketID, { name: 'main', kind: 'main' })
	const finalCommit = validateBucketCommit(value.commit, request.bucketID, 'final commit')
	const candidate = validateBucketCommit(value.candidate, request.bucketID, 'candidate commit')
	if ((candidate.merge_policy ?? '') !== request.mergePolicy || (finalCommit.merge_policy ?? '') !== request.mergePolicy) {
		throw new Error('gateway returned a commit with a different merge policy')
	}
	if (!sameCID(candidate.root, request.candidateRoot)) {
		throw new Error('gateway returned a candidate commit for a different root')
	}
	validateCandidateBase(candidate, request)

	if (value.status === 'fast_forward') {
		if (finalCommit.id !== head.commit_id || !sameCID(finalCommit.root, head.root)) {
			throw new Error('gateway returned a fast-forward commit that does not match main')
		}
		if (value.branch != null || !sameBucketCommit(candidate, finalCommit) || !sameCID(finalCommit.root, request.candidateRoot)) {
			throw new Error('gateway returned an inconsistent fast-forward result')
		}
		if (value.merge_base || !hasNoConflicts(value.conflicts)) {
			throw new Error('gateway returned conflict metadata for a fast-forward result')
		}
	} else if (value.status === 'merged') {
		if (finalCommit.id !== head.commit_id || !sameCID(finalCommit.root, head.root)) {
			throw new Error('gateway returned a merge commit that does not match main')
		}
		if (
			value.branch != null ||
			candidate.id === finalCommit.id ||
			finalCommit.parents.length !== 2 ||
			finalCommit.parents[1] !== candidate.id ||
			!finalCommit.parents[0] ||
			finalCommit.parents[0] === candidate.id ||
			!finalCommit.base_root
		) {
			throw new Error('gateway returned a merge commit that does not include the candidate')
		}
		if (!sameOptionalCID(value.merge_base, request.baseRoot)) {
			throw new Error('gateway returned a merge result for a different base')
		}
		if (!hasNoConflicts(value.conflicts)) throw new Error('gateway returned conflicts for a merged result')
	} else {
		const branch = validateBucketRef(value.branch, request.bucketID, { kind: 'conflict' })
		const branchSegments = branch.name.split('/')
		if (
			branchSegments.length !== 3 ||
			branchSegments[0] !== 'conflicts' ||
			!branchSegments[1] ||
			!branchSegments[2] ||
			!sameBucketCommit(candidate, finalCommit)
		) {
			throw new Error('gateway returned an inconsistent Bucket conflict commit')
		}
		if (branch.commit_id !== candidate.id || !sameCID(branch.root, candidate.root)) {
			throw new Error('gateway returned a conflict branch that does not preserve the candidate')
		}
		if (!sameOptionalCID(value.merge_base, request.baseRoot)) {
			throw new Error('gateway returned a conflict result for a different base')
		}
		if (
			!Array.isArray(value.conflicts) ||
			value.conflicts.length === 0 ||
			value.conflicts.some((conflict) => !conflict || typeof conflict.coordinate !== 'string' || !conflict.coordinate)
		) {
			throw new Error('gateway returned a conflict result without conflict coordinates')
		}
	}
	return value
}

function validateBucketRef(value, bucketID, expected = {}) {
	if (!value || typeof value !== 'object' || Array.isArray(value)) {
		throw new Error('gateway returned an invalid Bucket ref')
	}
	if (value.bucket_id !== bucketID || typeof value.name !== 'string' || !value.name.trim()) {
		throw new Error('gateway returned a ref for a different Bucket or name')
	}
	if ((expected.name && value.name !== expected.name) || (expected.kind && value.kind !== expected.kind)) {
		throw new Error('gateway returned an unexpected Bucket ref')
	}
	if (!['main', 'explicit', 'conflict'].includes(value.kind) || value.state !== 'open') {
		throw new Error('gateway returned a Bucket ref with an invalid kind or state')
	}
	if (!Number.isSafeInteger(value.revision) || value.revision < 0) {
		throw new Error('gateway returned an invalid Bucket ref revision')
	}
	const commitID = typeof value.commit_id === 'string' ? value.commit_id.trim() : ''
	const root = typeof value.root === 'string' ? value.root.trim() : ''
	if (!commitID) {
		// A named branch can be created before the first commit. A conflict
		// branch always points to a saved candidate.
		if (value.kind === 'conflict' || root || value.revision !== 0) {
			throw new Error('gateway returned an invalid empty Bucket ref')
		}
	} else {
		if (!root || value.revision < 1) throw new Error('gateway returned an incomplete Bucket ref')
		parseCID(root)
	}
	return value
}

function validateBucketCommit(value, bucketID, label) {
	if (!value || typeof value !== 'object' || Array.isArray(value)) {
		throw new Error(`gateway returned an invalid Bucket ${label}`)
	}
	if (value.bucket_id !== bucketID || typeof value.id !== 'string' || !value.id.trim()) {
		throw new Error(`gateway returned a ${label} for a different Bucket or ID`)
	}
	if (
		typeof value.author !== 'string' ||
		!value.author.trim() ||
		typeof value.created_at !== 'string' ||
		Number.isNaN(Date.parse(value.created_at))
	) {
		throw new Error(`gateway returned incomplete ${label} metadata`)
	}
	for (const field of ['base_root', 'credential', 'change_set_cid', 'message']) {
		if (value[field] != null && typeof value[field] !== 'string') {
			throw new Error(`gateway returned invalid ${label} metadata`)
		}
	}
	parseCID(value.root)
	if (value.base_root) parseCID(value.base_root)
	if (value.change_set_cid) parseCID(value.change_set_cid)
	if (value.parents != null && !Array.isArray(value.parents)) {
		throw new Error(`gateway returned invalid ${label} parents`)
	}
	const parents = value.parents || []
	if (
		parents.length > 2 ||
		new Set(parents).size !== parents.length ||
		parents.some((parent) => typeof parent !== 'string' || !parent.trim() || parent === value.id)
	) {
		throw new Error(`gateway returned invalid ${label} parents`)
	}
	return { ...value, parents }
}

function validateCandidateBase(candidate, request) {
	if (
		String(candidate.change_set_cid || '') !== request.changeSetCID ||
		String(candidate.message || '') !== request.message
	) {
		throw new Error('gateway returned a candidate commit for a different request')
	}
	if (request.baseCommit) {
		const expectedParent = candidate.parents.length === 1 && candidate.parents[0] === request.baseCommit
		if (!sameCID(candidate.base_root, request.baseRoot) || !expectedParent) {
			throw new Error('gateway returned a candidate commit for a different base')
		}
	} else if (candidate.base_root || candidate.parents.length !== 0) {
		throw new Error('gateway returned an initial candidate commit with a non-empty base')
	}
}

function sameCID(left, right) {
	return parseCID(left).equals(parseCID(right))
}

function sameOptionalCID(left, right) {
	const first = String(left || '').trim()
	const second = String(right || '').trim()
	return !first && !second ? true : Boolean(first && second && sameCID(first, second))
}

function sameBucketCommit(left, right) {
	return (
		left.id === right.id &&
		left.bucket_id === right.bucket_id &&
		sameCID(left.root, right.root) &&
		sameOptionalCID(left.base_root, right.base_root) &&
		left.parents.length === right.parents.length &&
		left.parents.every((parent, index) => parent === right.parents[index]) &&
		String(left.author || '') === String(right.author || '') &&
		String(left.credential || '') === String(right.credential || '') &&
		String(left.change_set_cid || '') === String(right.change_set_cid || '') &&
		String(left.message || '') === String(right.message || '') &&
		Date.parse(left.created_at) === Date.parse(right.created_at)
	)
}

function hasNoConflicts(value) {
	return value == null || (Array.isArray(value) && value.length === 0)
}

export function buildAppStatePath(appBasePath, bucketID, rawPath = '') {
  const base = normalizeAppBasePath(appBasePath)
  const selectedBucket = String(bucketID || '').trim()
  if (!selectedBucket) {
    return joinAppPath(base, ['buckets'])
  }
  if (!selectedBucket.startsWith('bkt_') || selectedBucket.length === 'bkt_'.length) {
    throw new Error('managed Bucket ID must use the bkt_ prefix')
  }
  return joinAppPath(base, [selectedBucket, ...pathSegments(rawPath)])
}

export function parseAppStatePath(appBasePath, pathname) {
  const base = normalizeAppBasePath(appBasePath)
  const cleanPathname = normalizeBrowserPath(pathname)
  if (
    base !== '/' &&
    cleanPathname !== base &&
    !cleanPathname.startsWith(`${base}/`)
  ) {
    return null
  }
  const suffix = base === '/'
    ? cleanPathname.replace(/^\/+/, '')
    : cleanPathname.slice(base.length).replace(/^\/+/, '')
  if (!suffix) {
    return { bucketID: '', path: '' }
  }
  const decoded = safeDecodeSegments(suffix)
  if (!decoded || decoded.length === 0) {
    return { bucketID: '', path: '' }
  }
  if (decoded.length === 1 && decoded[0] === 'buckets') {
    return { bucketID: '', path: '' }
  }
  if (!decoded[0].startsWith('bkt_')) {
    return null
  }
  return {
    bucketID: decoded[0],
    path: decoded.slice(1).join('/')
  }
}

export function parseAppFallbackRoute(appBasePath, raw) {
  if (!raw) {
    return null
  }
  try {
    const parsed = typeof raw === 'string' ? JSON.parse(raw) : raw
    if (!parsed || typeof parsed !== 'object') {
      return null
    }
    return parseAppStatePath(appBasePath, parsed.pathname)
  } catch {
    return null
  }
}






export function normalizeUploadPath(rawPath) {
  const path = String(rawPath || '').replace(/\\/g, '/')
  if (!path || path.startsWith('/') || path.endsWith('/')) {
    throw new Error('upload path is required')
  }
  const segments = path.split('/')
  for (const segment of segments) {
    if (
      !segment ||
      segment === '.' ||
      segment === '..' ||
      segment.startsWith('@') ||
      segment.includes('\0') ||
      hasBoundaryWhitespace(segment)
    ) {
      throw new Error(`unsupported UnixFS path segment ${JSON.stringify(segment)}`)
    }
  }
  return segments.join('/')
}

export function uploadPathForFile(file) {
  return normalizeUploadPath(file?.webkitRelativePath || file?.name || '')
}

export function joinMaltPath(basePath = '', child = '') {
  const left = pathSegments(basePath)
  const right = pathSegments(child)
  return [...left, ...right].join('/')
}

export function pathParent(rawPath = '') {
  const segments = pathSegments(rawPath)
  segments.pop()
  return segments.join('/')
}

export function pathBasename(rawPath = '') {
  const segments = pathSegments(rawPath)
  return segments[segments.length - 1] || ''
}

export function profileStorageKey(name) {
  const clean = String(name || '').trim()
  if (!clean) {
    throw new Error('profile name is required')
  }
  return `malt-app-profile:${clean}`
}



export function canonicalGatewayBaseURL(value) {
	const url = new URL(normalizeBaseURL(value))
	if (url.protocol !== 'http:' && url.protocol !== 'https:') {
		throw new Error('Gateway URL must use HTTP or HTTPS')
	}
	if (url.username || url.password || url.search || url.hash) {
		throw new Error('Gateway URL must not contain credentials, query parameters, or a fragment')
	}
	const pathname = url.pathname.replace(/\/+$/, '')
	return `${url.origin}${pathname && pathname !== '/' ? pathname : ''}`
}

export function createBucketScope({ profile, baseURL, bucketID }) {
	const selectedProfile = String(profile || '').trim()
	const selectedBucket = String(bucketID || '').trim()
	if (!selectedProfile || !selectedBucket) throw new Error('Bucket write profile and Bucket ID are required')
	return Object.freeze({
		profile: selectedProfile,
		baseURL: canonicalGatewayBaseURL(baseURL),
		bucketID: selectedBucket
	})
}

export function mergeObservedBucketHead(current, currentScope, incoming, incomingScope) {
	const selected = createBucketScope(incomingScope || {})
	validateBucketRef(incoming, selected.bucketID, { name: 'main', kind: 'main' })
	let previousScope
	try {
		previousScope = createBucketScope(currentScope || {})
		validateBucketRef(current, selected.bucketID, { name: 'main', kind: 'main' })
	} catch {
		return incoming
	}
	if (!sameBucketScope(previousScope, selected)) return incoming
	if (incoming.revision > current.revision) return incoming
	if (incoming.revision < current.revision) return current
	if (
		String(incoming.commit_id || '') !== String(current.commit_id || '') ||
		!sameOptionalCID(incoming.root, current.root)
	) {
		throw new Error('Gateway returned different Bucket heads at the same revision')
	}
	return incoming
}

// Write intents belong to one Console instance. A fresh page always starts
// from the Gateway head, even if another tab has a write in progress.
const bucketWriteIntentQueueLimit = 4096

export function bucketWriteScopeKey(scope) {
	const { profile, baseURL, bucketID } = createBucketScope(scope || {})
	return JSON.stringify([profile, baseURL, bucketID])
}

export function readBucketWriteIntentQueue(queues, scope) {
	const selected = createBucketScope(scope || {})
	return queues.get(bucketWriteScopeKey(selected)) || { scope: selected, intents: [], active: null }
}

function writeBucketWriteIntentQueue(queues, value) {
	const key = bucketWriteScopeKey(value.scope)
	if (value.intents.length) queues.set(key, value)
	else queues.delete(key)
	return value
}

export function appendBucketWriteIntents(queues, scope, intents, { atomic = false } = {}) {
	const selected = createBucketScope(scope || {})
	const value = readBucketWriteIntentQueue(queues, selected)
	const additions = Array.from(intents || []).map(normalizeQueuedBucketWriteIntent)
	if (additions.length === 0) throw new Error('at least one browser write intent is required')
	const known = new Set(value.intents.map((intent) => intent.id))
	for (const intent of additions) {
		if (known.has(intent.id)) throw new Error('browser write intent ID is already queued')
		known.add(intent.id)
	}
	if (value.intents.length + additions.length > bucketWriteIntentQueueLimit) {
		throw new Error('browser write intent queue is full')
	}
	// An app edit belongs to one base and must stay together through a
	// conflict, retry or cancellation. Group IDs never enter the wire format.
	if (atomic) {
		const { id, base } = additions[0]
		for (const [index, item] of additions.entries()) {
			if (!sameBucketWriterBase(item.base, base)) throw new Error('atomic changes must share a base')
			additions[index] = Object.freeze({ ...item, atomicGroup: id })
		}
	}
	return writeBucketWriteIntentQueue(queues, {
		...value,
		intents: [...value.intents, ...additions]
	})
}

export function beginBucketWriteIntentBatch(queues, scope, input = {}) {
	const selected = createBucketScope(scope || {})
	const value = readBucketWriteIntentQueue(queues, selected)
	if (value.active) return value
	const ready = value.intents.filter((intent) => !intent.failure)
	if (ready.length === 0) return value
	const id = String(input.id || '').trim()
	if (!id) throw new Error('browser write intent batch ID is required')
	// Preserve the observation that authorized each action. A head refresh
	// must never silently retarget a queued delete or overwrite.
	const { base, atomicGroup } = ready[0]
	const end = ready.findIndex(intent => intent.atomicGroup !== atomicGroup || !sameBucketWriterBase(intent.base, base))
	if (end >= 0) ready.length = end
	return writeBucketWriteIntentQueue(queues, {
		...value,
		active: { id, intentIDs: ready.map((intent) => intent.id), base }
	})
}

export function releaseBucketWriteIntentBatch(queues, scope, batchID, failure = null) {
	const value = readBucketWriteIntentQueue(queues, scope)
	if (!value.active) return value
	if (value.active.id !== String(batchID || '').trim()) {
		throw new Error('browser write intent batch changed before it could be released')
	}
	const failed = new Set()
	const conflict = failure instanceof UnixFSWriteConflict
	const rejected = failure instanceof GatewayAPIError && failure.status === 413
	if (conflict) {
		if (!value.active.intentIDs.includes(failure.intentID)) throw new Error('write conflict does not belong to the active batch')
		const intent = value.intents.find(item => item.id === failure.intentID)
		if (intent.atomicGroup) {
			for (const id of value.active.intentIDs) failed.add(id)
		} else failed.add(failure.intentID)
	} else if (failure) {
		// A later upload must never resubmit an unrelated failed delete.
		for (const id of value.active.intentIDs) failed.add(id)
	}
	return writeBucketWriteIntentQueue(queues, {
		...value,
		intents: value.intents.map(intent => failed.has(intent.id)
			? { ...intent, failure: failure.message || 'Write interrupted', retryable: !conflict && !rejected }
			: intent),
		active: null
	})
}

export function resumeBucketWriteIntents(queues, scope) {
	const value = readBucketWriteIntentQueue(queues, scope)
	return writeBucketWriteIntentQueue(queues, {
		...value,
		intents: value.intents.map(intent => {
			if (!intent.retryable) return intent
			const { failure, retryable, ...original } = intent
			return Object.freeze(original)
		})
	})
}

export function cancelFailedBucketWriteIntent(queues, scope, intentID) {
	const value = readBucketWriteIntentQueue(queues, scope)
	const failed = value.intents.find(intent => intent.id === intentID && intent.failure)
	if (!failed) return value
	return writeBucketWriteIntentQueue(queues, {
		...value,
		intents: value.intents.filter(intent => failed.atomicGroup
			? intent.atomicGroup !== failed.atomicGroup
			: intent.id !== intentID)
	})
}

export function completeBucketWriteIntentBatch(queues, scope, batchID) {
	const value = readBucketWriteIntentQueue(queues, scope)
	if (!value.active || value.active.id !== String(batchID || '').trim()) {
		throw new Error('browser write intent batch changed before it could be completed')
	}
	const completedIDs = new Set(value.active.intentIDs)
	const remaining = value.intents.filter((intent) => !completedIDs.has(intent.id))
	if (value.intents.length - remaining.length !== completedIDs.size) {
		throw new Error('browser write intent batch no longer matches its queued intents')
	}
	return writeBucketWriteIntentQueue(queues, {
		...value,
		intents: remaining,
		active: null
	})
}

function normalizeBucketWriteIntentBase(value) {
	const base = {
		commitID: String(value?.commitID ?? '').trim(),
		root: String(value?.root || '').trim(),
		revision: Number(value?.revision || 0)
	}
	if (!Number.isSafeInteger(base.revision) || base.revision < 0) {
		throw new Error('browser write intent base revision is invalid')
	}
	if (base.root) parseCID(base.root)
	const empty = !base.commitID && !base.root && base.revision === 0
	const populated = Boolean(base.commitID && base.root && base.revision >= 1)
	if (!empty && !populated) throw new Error('browser write intent base is incomplete')
	return Object.freeze(base)
}

function normalizeQueuedBucketWriteIntent(value) {
	const intent = normalizeUnixFSWriteIntent(value)
	const base = normalizeBucketWriteIntentBase(value?.base)
	return Object.freeze({ ...intent, base })
}

function sameBucketWriterBase(left, right) {
	return (
		String(left?.commitID || "") === String(right?.commitID || "") &&
		String(left?.root || "") === String(right?.root || "") &&
		Number(left?.revision || 0) === Number(right?.revision || 0)
	)
}

export function assertBucketScope(record, expectedScope) {
	const expected = createBucketScope(expectedScope || {})
	let actual
	try {
		actual = createBucketScope(record?.scope || {})
	} catch {
		throw new Error('Bucket write has no valid Gateway scope')
	}
	if (!sameBucketScope(actual, expected)) {
		throw new Error('Bucket write belongs to a different profile, Gateway, or Bucket')
	}
	return actual
}


function sameBucketScope(left, right) {
	return left.profile === right.profile && left.baseURL === right.baseURL && left.bucketID === right.bucketID
}

export async function uploadUnixFSPayloads({
	inline = false,
	inlineRaw = false,
	baseURL,
	bucketID,
	contentCache,
	layout,
	apiKey,
	files,
	signal,
	onProgress,
	onPhase
}) {
	const selectedFiles = Array.from(files || []).map((item) => ({
		path: normalizeUploadPath(item?.path),
		file: item?.file
	}))
	if (selectedFiles.length === 0) throw new Error('at least one upload file is required')
	if (selectedFiles.some(({ file }) => typeof file?.arrayBuffer !== 'function')) {
		throw new Error('every upload item must include a readable file')
	}
	if (onProgress != null && typeof onProgress !== 'function') {
		throw new Error('upload progress callback must be a function')
	}
	if (onPhase != null && typeof onPhase !== 'function') {
		throw new Error('upload phase callback must be a function')
	}
	if (inline && selectedFiles.reduce((sum, item) => sum + item.file.size, 0) <= 1024 * 1024) {
		return Promise.all(selectedFiles.map(async ({ path, file }) => {
			signal?.throwIfAborted()
			const inlineBytes = new Uint8Array(await file.arrayBuffer())
			const payloadCID = inlineRawTarget(inlineBytes, inlineRaw) ??
				CID.createV1(0x55, await sha256.digest(inlineBytes)).toString()
			return Object.freeze({ path, payloadCID, inlineBytes })
		}))
	}
	const uploaded = await uploadPayloadFiles({
		inlineRaw,
		baseURL,
		bucketID,
		remember: contentCache?.captureUploads({ baseURL, bucketID }),
		layout,
		apiKey,
		selectedFiles,
		signal,
		onProgress,
		onPhase
	})
	return uploaded.map(({ path, payloadCID }) => Object.freeze({ path, payloadCID }))
}

export async function uploadUnixFSFiles({
	inlineRaw = false,
	baseURL,
	root,
	files,
	bucketID,
	apiKey,
	signal,
	verifyExistingContent,
	verifyExistingResolve,
	writer,
	writerSession,
	layout = unixFSLayoutFlatV1,
	onProgress,
	onPhase
}) {
	layout = normalizeUnixFSLayout(layout)
	const selectedFiles = Array.from(files || []).map((item) => ({
		path: normalizeUploadPath(item?.path),
		file: item?.file
	}))
	if (selectedFiles.length === 0) throw new Error('at least one upload file is required')
	if (selectedFiles.some(({ file }) => typeof file?.arrayBuffer !== 'function')) {
		throw new Error('every upload item must include a readable file')
	}
	if (onProgress != null && typeof onProgress !== 'function') {
		throw new Error('upload progress callback must be a function')
	}
	if (onPhase != null && typeof onPhase !== 'function') {
		throw new Error('upload phase callback must be a function')
	}
	onPhase?.({ phase: 'preparing', total: selectedFiles.length })
	const operationController = new AbortController()
	const abortOperation = () => operationController.abort(signal?.reason)
	if (signal?.aborted) {
		abortOperation()
	} else {
		signal?.addEventListener?.('abort', abortOperation, { once: true })
	}
	let treeSettled = false
	const stopOnFailure = (promise) => promise.catch((err) => {
		operationController.abort(err)
		throw err
	})
	// Loading and locally verifying an existing directory can involve several
	// Gateway reads. Overlap it with immutable payload uploads, but do not mutate
	// the tree or compute a candidate root until both sides have completed.
	const treePromise = stopOnFailure(
		editableUnixFSTree({
			layout,
			baseURL,
			root,
			bucketID,
			apiKey,
			signal: operationController.signal,
			verifyExistingContent,
			verifyExistingResolve
		}).finally(() => {
			treeSettled = true
		})
	)
	const payloadsPromise = stopOnFailure((async () => {
		const payloads = await uploadPayloadFiles({
			inlineRaw,
			baseURL,
			bucketID,
			layout,
			apiKey,
			selectedFiles,
			signal: operationController.signal,
			onProgress,
			onPhase
		})
		if (!treeSettled && String(root || '').trim()) {
			onPhase?.({ phase: 'loading-existing-tree' })
		}
		return payloads.map(({ path, payloadCID }) => ({ path, fileCID: payloadCID }))
	})())
	let oldRoot
	let tree
	let uploadedFiles
	try {
		[{ oldRoot, tree }, uploadedFiles] = await Promise.all([treePromise, payloadsPromise])
	} finally {
		signal?.removeEventListener?.('abort', abortOperation)
	}
	for (const uploaded of uploadedFiles) {
		setTreeFile(tree, pathSegments(uploaded.path), uploaded.fileCID)
	}
	const materialized = await materializeUnixFSTree({
		baseURL,
		bucketID,
		apiKey,
		oldRoot,
		node: tree,
		writer,
		writerSession,
		layout,
		signal,
		onPhase
	})
	const response = {
		old_root: oldRoot,
		new_root: materialized.cid,
		...(materialized.receipt ? { receipt: materialized.receipt } : {})
	}
	const writes = selectedFiles.map(({ path }) => ({
		endpoint: materialized.endpoint,
    status: materialized.status,
		path,
    kind: 'file',
    oldRoot,
    newRoot: materialized.cid,
    arcCount: materialized.arcCount,
    transactionID: writerTransactionID(materialized),

		response
	}))
	return {
		endpoint: materialized.endpoint,
		status: materialized.status,
		oldRoot,
		newRoot: materialized.cid,
		arcCount: materialized.arcCount,
		transactionID: writerTransactionID(materialized),

		response,
		writes
	}
}

// Only local path conflicts can be isolated before a transaction exists.
// Verification, transport and writer failures leave the whole batch retryable.
export class UnixFSWriteConflict extends Error {
	constructor(intentID, message) {
		super(message)
		this.intentID = intentID
	}
}

export async function materializeUnixFSWriteIntents({
	expectedAccount,
	inlineRaw = false,
	commitTransaction,
	baseURL,
	root,
	intents,
	bucketID,
	apiKey,
	signal,
	contentCache,
	verifyExistingContent,
	verifyExistingResolve,
	writer,
	writerSession,
	layout = unixFSLayoutFlatV1,
	onPhase
}) {
	const selectedLayout = normalizeUnixFSLayout(layout)
	const selectedIntents = Array.from(intents || []).map(normalizeUnixFSWriteIntent)
	// Recheck live support at the queue boundary. Atomic inlineBytes are
	// transaction staging buffers, independent of the Map representation.
	const inlineBlocks = new Map()
	for (const { payloadCID, inlineBytes } of selectedIntents) {
		if (!payloadCID) continue
		if (inlineRawBytes(payloadCID)) {
			if (inlineRaw !== true) throw new Error('Bucket does not support inline files')
			if (inlineBytes && inlineRawTarget(inlineBytes, true) !== payloadCID)
				throw new Error('Inline file changed after queueing')
		} else if (inlineBytes) {
			inlineBlocks.set(payloadCID, { cid: payloadCID, codec: 0x55, bytes: inlineBytes })
		}
	}
	if (selectedIntents.length === 0) throw new Error('at least one queued write intent is required')
	const incremental = String(root || '').trim()
		? await loadIncrementalTree({
			layout: selectedLayout,
			baseURL,
			root,
			bucketID,
			apiKey,
			signal,
			contentCache,
			verifyExistingContent,
			writer,
			writerSession,
			intents: selectedIntents,
			onPhase
		})
		: null
	const { oldRoot, tree } = incremental || await editableUnixFSTree({
		layout: selectedLayout,
		baseURL,
		root,
		bucketID,
		apiKey,
		signal,
		verifyExistingContent,
		verifyExistingResolve
	})
	const applied = []
	for (const intent of selectedIntents) {
		switch (intent.kind) {
		case 'put-file':
			setTreeFile(tree, pathSegments(intent.path), intent.payloadCID, intent.id)
			applied.push({ ...intent, resultKind: 'file' })
			break
		case 'create-directory':
			setTreeDirectory(tree, pathSegments(intent.path), intent.id)
			applied.push({ ...intent, resultKind: 'directory' })
			break
		case 'delete-path': {
			if (!oldRoot) throw new UnixFSWriteConflict(intent.id, 'cannot delete from an empty Bucket')
			const deletedKind = removeTreePath(tree, pathSegments(intent.path), intent.expectedKind, intent.id)
			applied.push({ ...intent, resultKind: deletedKind })
			break
		}
		default:
			throw new Error(`unsupported queued write intent ${JSON.stringify(intent.kind)}`)
		}
	}
	const materialized = await materializeUnixFSTree({
		expectedAccount,
		commitTransaction,
		inlineBlocks,
		baseURL,
		bucketID,
		apiKey,
		oldRoot,
		node: tree,
		writer,
		writerSession,
		layout: selectedLayout,
		remember: contentCache?.captureUploads({ baseURL, bucketID }),
		signal,
		onPhase
	})
	const response = {
		old_root: oldRoot,
		new_root: materialized.cid,
		...(materialized.receipt ? { receipt: materialized.receipt } : {})
	}
	const writes = applied.map((intent) => ({
		intentID: intent.id,
		endpoint: materialized.endpoint,
		status: materialized.status,
		path: intent.path,
		kind: intent.resultKind,
		oldRoot,
		newRoot: materialized.cid,
		arcCount: materialized.arcCount,
		transactionID: writerTransactionID(materialized),

		response
	}))
	return {
		endpoint: materialized.endpoint,
		status: materialized.status,
		oldRoot,
		newRoot: materialized.cid,
		arcCount: materialized.arcCount,
		transactionID: writerTransactionID(materialized),

		response,
		writes
	}
}

function normalizeUnixFSWriteIntent(value) {
	const id = String(value?.id || '').trim()
	const kind = String(value?.kind || '').trim()
	const path = normalizeUploadPath(value?.path)
	if (!id) throw new Error('queued write intent ID is required')
	if (!['put-file', 'create-directory', 'delete-path'].includes(kind)) {
		throw new Error(`unsupported queued write intent ${JSON.stringify(kind)}`)
	}
	if (kind === 'put-file') {
		const payloadCID = String(value?.payloadCID || '').trim()
		parseCID(payloadCID)
		const inline = value.inlineBytes instanceof Uint8Array ? { inlineBytes: value.inlineBytes } : {}
		return Object.freeze({ id, kind, path, payloadCID, ...inline })
	}
	if (kind === 'delete-path') {
		const expectedKind = value?.expectedKind === 'dir' ? 'directory' : String(value?.expectedKind || '').trim()
		if (expectedKind && !['file', 'directory'].includes(expectedKind)) {
			throw new Error('queued delete intent has an invalid expected kind')
		}
		return Object.freeze({ id, kind, path, expectedKind })
	}
	return Object.freeze({ id, kind, path })
}





export async function statPath({ baseURL, root, path, layout = unixFSLayoutFlatV1, type = '', bucketID, apiKey, signal }) {
 const value = await authenticationLocation({ root, path, layout, query: (request) => authenticationRequest({ baseURL, bucketID, apiKey, signal, request }) })
 const manifest = parseCID(value.key).code === maltManifestCodecV2
 return { ...value, kind: type || (value.targetKind === 'prefix' || manifest ? 'dir' : 'file'), status: 200, size: null }
}


export async function readContent(options) {
	return options.contentCache
		? options.contentCache.load(options, local => readContentUncached(options, local))
		: readContentUncached(options)
}

async function readContentUncached({ baseURL, root, path, layout = unixFSLayoutFlatV1, range, bucketID, apiKey, signal, contentCache }, local) {
 return readAuthenticatedContent({ root, path, layout, range, local,
  query: (request) => authenticationRequest({ baseURL, bucketID, apiKey, signal, request }),
  get: (cid) => contentCache?.uploadedBlock({ baseURL, bucketID, cid }) ?? readPayloadBlock({ baseURL, cid, signal }) })
}


export async function readContentBlob({
 layout = unixFSLayoutFlatV1,
	baseURL,
	root,
	path,
	range,
	bucketID,
	apiKey,
	contentCache,
	signal
}) {
	const payload = await readContent({
		baseURL, root, path, layout, range, bucketID, apiKey, contentCache, signal
	})
  const result = {
    ...payload,
    blob: new Blob([payload.bytes], { type: payload.contentType })
  }
	return contentCache ? contentCache.alias(payload, result) : result
}

// Fetch one immutable payload block from the public CAS data plane. The CID is
// a read capability for encrypted or otherwise intentionally public bytes, and
// callers still hash every response before using it.
export async function readPayloadBlock({ baseURL, cid, signal }) {
  const blockCID = String(cid || '').trim()
  if (!blockCID) {
    throw new Error('payload block CID is required')
  }
	const url = buildCASURL(baseURL, blockCID)
	const response = await fetch(url, {
		signal,
		credentials: 'omit',
		redirect: 'error',
		cache: 'default'
	})
  if (!response.ok) {
    throw new Error(await responseErrorMessage(response))
  }
  const bytes = new Uint8Array(await response.arrayBuffer())
  await assertBlockMatchesCID(blockCID, bytes)
  return bytes
}




export async function readDirectory({
 layout = unixFSLayoutFlatV1,
  baseURL,
  root,
  path,
  bucketID,
  apiKey,
  signal,
	contentCache,
  content
}) {
	const payload = content ??
    await readContent({ baseURL, root, path, layout, bucketID, apiKey, signal, contentCache })
  if (!payload.payload) throw new Error('directory response omitted its manifest CID')
  const manifest = parseDirectoryManifest(payload.payload, payload.bytes)
  const result = {
    ...payload,
    manifestVersion: manifest.version,
    entries: manifest.entries
  }
	return contentCache ? contentCache.alias(payload, result) : result
}

// resolveUnixFSPathType validates application traversal against authenticated
// parent manifests. Explicit Core arcs below a file remain available to other
// graph applications but are not treated as UnixFS directory paths.
export async function resolveUnixFSPathType({
  baseURL,
  root,
  path,
  layout = unixFSLayoutFlatV1,
  bucketID,
  apiKey,
  signal,
	contentCache,
  verifyDirectory
}) {
  if (typeof verifyDirectory !== 'function') {
    throw new Error('UnixFS path type resolution requires local directory verification')
  }
  const segments = pathSegments(path)
  if (segments.length === 0) return 'dir'
  let parentPath = ''
  for (const [index, name] of segments.entries()) {
    const manifest = await readDirectory({
      baseURL,
      root,
      path: parentPath,
      layout,
			contentCache,
      bucketID,
      apiKey,
      signal
    })
    await verifyDirectory(parentPath, manifest)
    const entry = manifest.entries.find((candidate) => candidate.name === name)
    if (!entry) throw new Error(`UnixFS path entry ${JSON.stringify(name)} is absent from ${parentPath || '/'}`)
    const type = entry.type
    const childPath = joinMaltPath(parentPath, name)
    if (type !== 'dir' && type !== 'file') throw new Error('directory entry has no authenticated type')
    if (index < segments.length - 1 && type !== 'dir') {
      throw new Error(`UnixFS path cannot traverse through file ${JSON.stringify(childPath)}`)
    }
    parentPath = childPath
    if (index === segments.length - 1) return type
  }
  return 'dir'
}


async function uploadPayloadFiles({
	inlineRaw,
	baseURL,
	bucketID,
	remember,
	layout,
	apiKey,
	selectedFiles,
	signal,
	onProgress,
	onPhase
}) {
	const uploaded = []
	let pending = []
	let pendingBytes = 0
	const flush = async () => {
		if (pending.length === 0) return
		const batch = pending
		const decodedBytes = pendingBytes
		pending = []
		pendingBytes = 0
		const first = batch[0]
		if (batch.length === 1) {
			onPhase?.({
				phase: 'uploading-cas',
				kind: 'file',
				bytes: decodedBytes,
				index: first.index,
				total: selectedFiles.length,
				path: first.path
			})
		} else {
			onPhase?.({
				phase: 'uploading-cas',
				kind: 'file-batch',
				bytes: decodedBytes,
				count: batch.length,
				index: first.index,
				total: selectedFiles.length
			})
		}
		const cids = await putPayloadBlocks({
			baseURL,
			bucketID,
			layout,
			apiKey,
			blocks: batch,
			signal
		})
		for (const [index, cid] of cids.entries()) {
			remember?.(cid, batch[index].bytes)
			uploaded[batch[index].index] = { path: batch[index].path, payloadCID: cid }
		}
	}

	for (const [index, item] of selectedFiles.entries()) {
		const declaredSize = Number(item.file?.size)
		if (Number.isSafeInteger(declaredSize) && declaredSize >= 0) {
			if (declaredSize > maxCASPutBatchDecodedBytes) {
				throw new Error(`upload file ${JSON.stringify(item.path)} exceeds 64 MiB`)
			}
			if (
				pending.length > 0 &&
				(
					pending.length >= maxCASPutBatchBlocks ||
					pendingBytes > maxCASPutBatchDecodedBytes - declaredSize
				)
			) {
				await flush()
			}
		}
		signal?.throwIfAborted?.()
		const progress = { index, total: selectedFiles.length, path: item.path }
		onPhase?.({ phase: 'reading-file', kind: 'file', ...progress })
		const bytes = new Uint8Array(await item.file.arrayBuffer())
		onProgress?.(progress)
		const target = inlineRawTarget(bytes, inlineRaw)
		if (target) {
			uploaded[index] = { path: item.path, payloadCID: target }
			continue
		}
		if (bytes.byteLength > maxCASPutBatchDecodedBytes) {
			throw new Error(`upload file ${JSON.stringify(item.path)} exceeds 64 MiB`)
		}
		if (
			pending.length > 0 &&
			(
				pending.length >= maxCASPutBatchBlocks ||
				pendingBytes > maxCASPutBatchDecodedBytes - bytes.byteLength
			)
		) {
			await flush()
		}
		pending.push({ ...progress, bytes, codec: 0x55 })
		pendingBytes += bytes.byteLength
		if (
			pending.length === maxCASPutBatchBlocks ||
			pendingBytes === maxCASPutBatchDecodedBytes
		) {
			await flush()
		}
	}
	await flush()
	return uploaded
}

function writeHeaders(contentType, bucketID, layout) {
	const headers = { 'Content-Type': contentType }
	if (bucketID && layout) headers['X-Malt-Bucket-Layout'] = normalizeUnixFSLayout(layout)
	return headers
}

async function putPayloadBlocks({ baseURL, blocks, bucketID, layout, apiKey, expectedAccount, signal }) {
	if (blocks.length === 1) {
		return [await putPayloadBlock({
			expectedAccount,
			baseURL,
			bucketID,
			layout,
			apiKey,
			bytes: blocks[0].bytes,
			codec: blocks[0].codec,
			signal
		})]
	}
	return putPayloadBlockBatch({ baseURL, blocks, bucketID, layout, apiKey, expectedAccount, signal })
}

async function putPayloadBlock({ baseURL, bytes, codec = 0x55, bucketID, layout, apiKey, expectedAccount, signal }) {
  const body = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes)
	const url = buildCASURL(baseURL, '', bucketID)
  url.searchParams.set('codec', String(codec))
  // Hash while the same immutable bytes are in flight instead of adding a
  // second client-side wait after the Gateway has accepted the CAS block.
  const digestPromise = sha256.digest(body)
  const [response, digest] = await Promise.all([
    fetchImmutableWithRetry(url, gatewayRequestOptions(url, apiKey, {
      expectedAccount, method: 'POST',
			headers: writeHeaders('application/octet-stream', bucketID, layout),
      body,
      signal
    })),
    digestPromise
  ])
  const payload = await readJSONResponse(response)
  const expected = CID.createV1(codec, digest).toString()
  if (String(payload.cid || '') !== expected) {
    throw new Error(`gateway returned CAS CID ${JSON.stringify(payload.cid)}, expected ${expected}`)
  }
  return expected
}

async function putPayloadBlockBatch({ baseURL, blocks, bucketID, layout, apiKey, expectedAccount, signal }) {
	if (blocks.length < 2 || blocks.length > maxCASPutBatchBlocks) {
		throw new Error('CAS put batch must contain 2 to 4096 blocks')
	}
	const normalized = blocks.map((block) => ({
		bytes: block.bytes instanceof Uint8Array ? block.bytes : new Uint8Array(block.bytes),
		codec: block.codec ?? 0x55
	}))
	const digestPromise = Promise.all(normalized.map(({ bytes }) => sha256.digest(bytes)))
	const url = buildNativeGatewayURL(baseURL, bucketID, ['cas', 'batch'])
	const body = JSON.stringify({
		profile: casPutBatchProfile,
		blocks: normalized.map(({ bytes, codec }) => ({
			codec,
			data: encodeBase64(bytes)
		}))
	})
	const [response, digests] = await Promise.all([
		fetchImmutableWithRetry(url, gatewayRequestOptions(url, apiKey, {
			expectedAccount, method: 'POST',
			headers: writeHeaders('application/json', bucketID, layout),
			body,
			signal
		})),
		digestPromise
	])
	const payload = await readJSONResponse(response)
	if (payload.profile !== casPutBatchProfile || !Array.isArray(payload.results)) {
		throw new Error('gateway returned an invalid CAS put-batch response')
	}
	if (payload.results.length !== normalized.length) {
		throw new Error(
			`gateway returned ${payload.results.length} CAS batch results for ${normalized.length} blocks`
		)
	}
	return payload.results.map((result, index) => {
		const expected = CID.createV1(normalized[index].codec, digests[index]).toString()
		if (!result || typeof result.status !== 'string' || !result.status.trim()) {
			throw new Error(`gateway returned an invalid CAS batch result at index ${index}`)
		}
		if (String(result.cid || '') !== expected) {
			throw new Error(
				`gateway returned CAS CID ${JSON.stringify(result?.cid)} at batch index ${index}, expected ${expected}`
			)
		}
		return expected
	})
}

function encodeBase64(bytes) {
	const value = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes)
	if (typeof value.toBase64 === 'function') return value.toBase64()
	if (typeof globalThis.btoa === 'function') {
		const chunkSize = 24 * 1024
		let encoded = ''
		for (let offset = 0; offset < value.byteLength; offset += chunkSize) {
			const chunk = value.subarray(offset, Math.min(offset + chunkSize, value.byteLength))
			encoded += globalThis.btoa(String.fromCharCode(...chunk))
		}
		return encoded
	}
	if (typeof Buffer !== 'undefined') return Buffer.from(value).toString('base64')
	throw new Error('this runtime cannot encode CAS batch payloads as Base64')
}

function directoryNode(root = '') {
  return { kind: 'dir', root: String(root || '').trim(), children: new Map() }
}

function directoryReference(root) {
	return { kind: 'dir-ref', cid: parseCID(root).toString() }
}

async function loadWriteDirectory({
	layout,
	baseURL,
	root,
	path,
	directoryRoot,
	entries,
	bucketID,
	apiKey,
	signal,
	contentCache,
	verifyExistingContent
}) {
	const flat = layout === unixFSLayoutFlatV1
	const readStartedAt = monotonicMilliseconds()
	const manifest = await readDirectory({ baseURL, root, path, layout, bucketID, apiKey, signal, contentCache })
	const readMs = elapsedMilliseconds(readStartedAt)
	const verifyStartedAt = monotonicMilliseconds()
	await verifyExistingContent(path, manifest, signal)
	const verifyMs = elapsedMilliseconds(verifyStartedAt)
	const payload = entries.get(flat && path ? path : '@payload')
	if (!payload || payload.kind !== 'cas' || !sameCID(payload.cid, manifest.payload)) {
		throw new Error(`authentication candidate does not match the manifest for ${JSON.stringify(path || '/')}`)
	}
	const node = directoryNode(directoryRoot)
	const manifestNames = new Set()
	for (const entry of manifest.entries) {
		const entryPath = flat ? joinMaltPath(path, entry.name) : entry.name
		const target = entries.get(entryPath)
		if (!target) {
			throw new Error(`authentication candidate omitted UnixFS entry ${JSON.stringify(joinMaltPath(path, entry.name))}`)
		}
		const type = entry.type || (target.kind === 'prefix' ? 'dir' : 'file')
		if (type === 'dir' && target.kind !== (flat ? 'cas' : 'prefix')) {
			throw new Error(`UnixFS entry ${JSON.stringify(joinMaltPath(path, entry.name))} has an inconsistent authenticated kind`)
		}
		node.children.set(entry.name, type === 'dir' ? directoryReference(target.cid) : { kind: 'file', cid: target.cid })
		manifestNames.add(entry.name)
	}
	for (const entryPath of entries.keys()) {
		if (entryPath === '@payload' || (flat && entryPath === path)) continue
		const prefix = flat && path ? `${path}/` : ''
		if (prefix && !entryPath.startsWith(prefix)) continue
		const relative = prefix ? entryPath.slice(prefix.length) : entryPath
		if (relative && (!flat || !relative.includes('/')) && !manifestNames.has(relative)) {
			throw new Error(`UnixFS manifest omitted authenticated entry ${JSON.stringify(joinMaltPath(path, relative))}`)
		}
	}
	return { path, node, readMs, verifyMs, entries: manifest.entries.length }
}

// Verified directory candidates bind every child CID. Read manifests on
// affected paths for UnixFS names and types, keeping untouched subtrees as refs.
async function loadIncrementalTree({
	layout,
	baseURL,
	root,
	bucketID,
	apiKey,
	signal,
	contentCache,
	verifyExistingContent,
	writer,
	writerSession,
	intents,
	onPhase
}) {
	if (typeof verifyExistingContent !== 'function') {
		throw new Error('verified existing-root content callback is required for incremental UnixFS updates')
	}
	if (!(writerSession?.objects instanceof Map) || !sameCID(writerSession.root, root)) return null
	if (writerSession.layout !== layout) throw new Error('writer session layout differs from the selected application layout')
	const objects = writerSession.objects
	const candidateURL = (cid) => buildNativeGatewayURL(baseURL, bucketID, ['authentication', 'updates', cid]).toString()
	if (writerSession.updateEndpoint !== candidateURL(root)) throw new Error('writer session belongs to another Bucket endpoint')
	const directoryEntries = async (cid) => {
		const object = objects.get(parseCID(cid).toString())
		if (object?.candidate) return authenticationDirectoryEntries(object.candidate)
		if (!writerSession.lazy || sameCID(cid, root)) throw new Error('authentication session omitted selected Root')
		const candidate = await loadUnixFSWriterDirectory({
			writer, writerSession, root, child: cid, signal,
			fetchCandidate: directoryFetcher(candidateURL, bucketID, apiKey, signal)
		})
		return authenticationDirectoryEntries(candidate)
	}
	const flatEntries = layout === unixFSLayoutFlatV1 ? await directoryEntries(root) : null
	const backend = writerSession.backend
	const startedAt = monotonicMilliseconds()
	const loaded = []
	const byPath = new Map()
	const loadDirectory = async (path, directoryRoot) => {
		onPhase?.({ phase: 'loading-write-paths', backend, directories: loaded.length + 1 })
		const item = await loadWriteDirectory({
			layout,
			baseURL,
			root,
			path,
			directoryRoot,
			entries: flatEntries || await directoryEntries(directoryRoot),
			bucketID,
			apiKey,
			signal,
			contentCache,
			verifyExistingContent
		})
		if (objects !== writerSession.objects || !sameCID(root, writerSession.root)) throw new Error('writer session changed during directory traversal')
		loaded.push(item)
		byPath.set(path, item.node)
		return item.node
	}

	const tree = await loadDirectory('', root)
	for (const intent of intents) {
		let current = tree
		let cursor = ''
		for (const segment of pathSegments(pathParent(intent.path))) {
			cursor = joinMaltPath(cursor, segment)
			const child = current.children.get(segment)
			if (child?.kind === 'dir') {
				current = child
				continue
			}
			if (child?.kind !== 'dir-ref') break
			const directory = byPath.get(cursor) || await loadDirectory(cursor, child.cid)
			current.children.set(segment, directory)
			current = directory
		}
	}

	const timing = Object.freeze({
		directories: loaded.length,
		entries: loaded.reduce((total, item) => total + item.entries, 0),
		readMs: loaded.reduce((total, item) => total + item.readMs, 0),
		verifyMs: loaded.reduce((total, item) => total + item.verifyMs, 0),
		totalMs: elapsedMilliseconds(startedAt)
	})
	onPhase?.({ phase: 'write-paths-ready', backend, timing })
	return { oldRoot: root, tree, timing }
}

async function editableUnixFSTree({
  layout = unixFSLayoutFlatV1,
  baseURL,
  root,
  bucketID,
  apiKey,
  signal,
  verifyExistingContent,
  verifyExistingResolve
}) {
  const oldRoot = String(root || '').trim()
  const tree = oldRoot
    ? await loadUnixFSTree({
        layout,
        baseURL,
        bucketID,
        apiKey,
        root: oldRoot,
        signal,
        verifyExistingContent,
        verifyExistingResolve
      })
    : directoryNode()
  return { oldRoot, tree }
}

async function loadUnixFSTree(options) {
  return loadUnixFSDirectory({ ...options, path: '', objectRoot: options.root })
}

async function loadUnixFSDirectory({
  layout = unixFSLayoutFlatV1,
	baseURL,
	bucketID,
	apiKey,
  root,
  path,
  objectRoot,
  signal,
  verifyExistingContent,
  verifyExistingResolve
}) {
  if (typeof verifyExistingContent !== 'function' || typeof verifyExistingResolve !== 'function') {
    throw new Error('verified existing-root callbacks are required for UnixFS updates')
  }
	const manifest = await readDirectory({ baseURL, root, path, layout, bucketID, apiKey, signal })
  await verifyExistingContent(path, manifest, signal)
  const node = directoryNode(objectRoot || (path ? '' : root))
  for (const entry of manifest.entries) {
    const childPath = joinMaltPath(path, entry.name)
		const stat = await statPath({
      layout,
      baseURL,
      root,
      path: childPath,
      type: entry.type,
      bucketID,
      apiKey,
      signal
    })
    await verifyExistingResolve(childPath, stat, signal)
    if (stat.kind === 'dir') {
      node.children.set(
        entry.name,
        await loadUnixFSDirectory({
          layout,			baseURL,
			bucketID,
			apiKey,
          root,
          path: childPath,
          objectRoot: stat.key,
          signal,
          verifyExistingContent,
          verifyExistingResolve
        })
      )
    } else {
      node.children.set(entry.name, { kind: 'file', cid: stat.key })
    }
  }
  return node
}

function setTreeFile(root, segments, cid, intentID) {
  if (!segments.length) throw new Error('upload path is required')
  let current = root
  for (const segment of segments.slice(0, -1)) {
    let child = current.children.get(segment)
		if (child?.kind === 'dir-ref') {
			throw new Error(`affected directory ${JSON.stringify(segment)} was not loaded`)
		}
    if (child && child.kind !== 'dir') {
      throw new UnixFSWriteConflict(intentID, `cannot create directory over file ${JSON.stringify(segment)}`)
    }
    if (!child) {
      child = directoryNode()
      current.children.set(segment, child)
    }
    current = child
  }
  const name = segments.at(-1)
  const existing = current.children.get(name)
  if (existing && existing.kind !== 'file') {
    throw new UnixFSWriteConflict(intentID, `cannot put file over directory ${JSON.stringify(name)}`)
  }
  current.children.set(name, { kind: 'file', cid })
}

function setTreeDirectory(root, segments, intentID) {
  if (!segments.length) throw new Error('directory path is required')
  let current = root
  for (const [index, segment] of segments.entries()) {
    const existing = current.children.get(segment)
    const final = index === segments.length - 1
    if (existing) {
			if (existing.kind !== 'dir' && existing.kind !== 'dir-ref') {
        throw new UnixFSWriteConflict(intentID, `cannot create directory over file ${JSON.stringify(segment)}`)
      }
      if (final) {
        throw new UnixFSWriteConflict(intentID, `directory ${JSON.stringify(segment)} already exists`)
      }
			if (existing.kind === 'dir-ref') {
				throw new Error(`affected directory ${JSON.stringify(segment)} was not loaded`)
			}
      current = existing
      continue
    }
    const child = directoryNode()
    current.children.set(segment, child)
    current = child
  }
}

function removeTreePath(root, segments, expectedKind, intentID) {
  if (!segments.length) throw new Error('delete path is required')
  let current = root
  for (const segment of segments.slice(0, -1)) {
    const child = current.children.get(segment)
    if (!child) throw new UnixFSWriteConflict(intentID, `path component ${JSON.stringify(segment)} does not exist`)
		if (child.kind === 'dir-ref') {
			throw new Error(`affected directory ${JSON.stringify(segment)} was not loaded`)
		}
    if (child.kind !== 'dir') {
      throw new UnixFSWriteConflict(intentID, `path component ${JSON.stringify(segment)} is not a directory`)
    }
    current = child
  }
  const name = segments[segments.length - 1]
  const target = current.children.get(name)
  if (!target) throw new UnixFSWriteConflict(intentID, `path ${JSON.stringify(segments.join('/'))} does not exist`)
  const normalizedExpected = expectedKind === 'directory' ? 'dir' : expectedKind
	const targetKind = target.kind === 'dir-ref' ? 'dir' : target.kind
  if (normalizedExpected && normalizedExpected !== targetKind) {
    throw new UnixFSWriteConflict(intentID, `path ${JSON.stringify(segments.join('/'))} is not a ${normalizedExpected}`)
  }
  current.children.delete(name)
  return targetKind === 'dir' ? 'directory' : 'file'
}

function authenticationUpdate(result, changes, digest) {
 authenticationBatchShape(result)
 if (changes?.length !== result.candidates.length) throw new Error('missing authentication changes')
 // Keep the complete Core batch local for WASM receipt verification. Only
 // project delta fields onto the wire.
 const updates = result.candidates.map((candidate, i) => ({
   r0: candidate.previous || '', r1: candidate.root,
   delta: { profile: 'malt.authentication-delta/2', changes: changes[i].map(({ label, before, after }) => ({ label, before, after })) }
 }))
 return { r0: result.base, r1: result.root, delta: { transaction_id: result.transaction_id, digest, updates } }
}

export async function submitAuthenticationBatch({ baseURL, bucketID, layout, apiKey, expectedAccount, result, changes, digest, signal }) {
 const endpoint = buildNativeGatewayURL(baseURL, bucketID, ['authentication', 'update-batches']).toString()
 const request = authenticationUpdate(result, changes, digest)
 const { response, text } = await sendIdempotentWrite(endpoint, gatewayRequestOptions(endpoint, apiKey, {
  expectedAccount, method: 'POST', headers: writeHeaders('application/json', bucketID, layout), body: JSON.stringify(request), signal
 }))
 return { endpoint, status: response.status, receipt: parseJSONResponse(response, text) }
}

// A response is either a delta against the exact local Root or a full
// insert-only update. In both cases WASM must recompute the selected Root.
function directoryFetcher(candidateURL, bucketID, apiKey, signal) {
  return async (root, previous) => {
    const endpoint = new URL(candidateURL(root))
    const get = () => fetch(endpoint.toString(), gatewayRequestOptions(endpoint, apiKey, { signal }))
    if (previous && bucketID) endpoint.searchParams.set('base', previous)
    let response = await get()
    if (endpoint.searchParams.has('base') && [400, 404, 409, 501].includes(response.status)) {
      await response.body?.cancel()
      endpoint.searchParams.delete('base')
      response = await get()
    }
    const { r0, r1, delta } = await readJSONResponse(response)
    const descriptor = maltRootLayoutFromCID(CID.parse(root))
    if (r1 !== root || descriptor?.layout !== 1 || delta?.profile !== 'malt.authentication-delta/2' ||
        delta.count !== undefined || delta.payload_cid !== undefined || !Array.isArray(delta.changes) || delta.changes.length > 65536) {
      throw new Error('invalid directory update base')
    }
    if (r0 !== '') {
      if (!previous || r0 !== previous || !endpoint.searchParams.has('base')) throw new Error('unexpected directory delta base')
      return { delta }
    }
    return { state: {
      descriptor: { version: descriptor.version, layout: descriptor.layout, derivation_profile: descriptor.derivationProfile, vc_profile: descriptor.profile },
      entries: delta.changes.map(({ label, before, after }) => {
        if (before !== undefined || typeof after !== 'string') throw new Error('expected directory insertion')
        return { label, target: { '/': after } }
      })
    } }
  }
}

// Only descend through prefix CIDs reached from the locally verified Root.
// An absent child is never selected by a path supplied by Gateway.
export async function loadWriterBinding({ writer, writerSession, ...request }) {
	const { baseURL, bucketID, apiKey, root, signal } = request
	const candidateURL = cid => buildNativeGatewayURL(baseURL, bucketID, ['authentication', 'updates', cid]).toString()
	if (writerSession.updateEndpoint !== candidateURL(root)) return
	const fetchCandidate = directoryFetcher(candidateURL, bucketID, apiKey, signal)
	for (;;) {
		signal?.throwIfAborted()
		let child
		const local = resolveWriterBinding(writerSession, request, cid => { child = cid })
		if (!child || child === root || !writerSession.lazy) return local
		await loadUnixFSWriterDirectory({ writer, writerSession, root, child, signal, fetchCandidate })
	}
}

export async function preloadUnixFSWriterSession({
	verifiedGraph,
	baseURL,
	root,
	bucketID,
	apiKey,
	writer,
	writerSession = {},
	lazy,
	layout,
	signal,
	onPhase
}) {
	if (!String(root || '').trim()) {
		throw new Error('an existing Bucket root is required to preload writer state')
	}
	const candidateURL = (selectedRoot) =>
		buildNativeGatewayURL(baseURL, bucketID, ['authentication', 'updates', selectedRoot]).toString()
	return loadUnixFSWriterSession({
		root,
		writer,
		writerSession,
		lazy,
		layout,
		candidateURL,
		signal,
		fetchCandidate: (cid, previous) => verifiedGraph?.objects.get(cid)?.candidate ??
			directoryFetcher(candidateURL, bucketID, apiKey, signal)(cid, previous),
		onPhase
	})
}

async function materializeUnixFSTree({
	expectedAccount,
	commitTransaction,
	inlineBlocks = new Map(),
	baseURL,
	oldRoot,
	node,
	remember,
	bucketID,
	apiKey,
	writer,
	writerSession,
	layout = unixFSLayoutFlatV1,
	signal,
	onPhase
}) {
	if (!writer) throw new Error("browser MALT writer is required for UnixFS materialization")

	const manifests = createCASBlockStager({
		signal,
		putBlocks: async (blocks) => {
			if (commitTransaction) {
				for (const block of blocks) inlineBlocks.set(block.cid, block)
				return blocks.map(block => block.cid)
			}
			onPhase?.({ phase: 'uploading-cas', kind: 'manifest', count: blocks.length })
			const confirmed = await putPayloadBlocks({ baseURL, bucketID, layout, apiKey, expectedAccount, blocks, signal })
			confirmed.forEach((cid, i) => remember?.(cid, blocks[i].bytes))
			return confirmed
		}
	})
	const candidateURL = (selectedRoot) =>
		buildNativeGatewayURL(baseURL, bucketID, ['authentication', 'updates', selectedRoot]).toString()
	return materializeUnixFSWithWriter({
		oldRoot,
		node,
		writer,
		writerSession,
		layout,
		comparePaths: compareUTF8,
		candidateURL,
		stageManifest: (entries) => manifests.stage(encodeDirectoryManifest(entries), maltManifestCodecV2),
		persistManifests: () => manifests.flush(),
		fetchCandidate: directoryFetcher(candidateURL, bucketID, apiKey, signal),
		submitBatch: async (result, changes, digest) => {
			const blocks = [...inlineBlocks.values()]
			// Leave room for the signed commit in the 4 MiB JSON envelope.
			if (commitTransaction && blocks.length <= maxCASPutBatchBlocks &&
				blocks.reduce((sum, block) => sum + block.bytes.length, 0) <= 2 * 1024 * 1024) {
				const update = authenticationUpdate(result, changes, digest)
				const cas = blocks.length ? { profile: casPutBatchProfile,
					blocks: blocks.map(({ bytes, codec }) => ({ codec, data: encodeBase64(bytes) })) } : undefined
				if (new TextEncoder().encode(JSON.stringify({ cas, update })).length <= 3 * 1024 * 1024) {
					const published = await commitTransaction({ cas, update, batch: result, layout })
					for (const { cid, bytes } of blocks) remember?.(cid, bytes)
					return { receipt: published.receipt, status: published.status === 'branched' ? 409 : 201,
						endpoint: buildBucketURL(baseURL, bucketID, ['transactions']).toString() }
				}
			}
			// Only fall back before sending a transaction, never on an uncertain response.
			for (let start = 0; start < blocks.length;) {
				let end = start, size = 0
				while (end < blocks.length && end - start < maxCASPutBatchBlocks &&
					size + blocks[end].bytes.length <= maxCASPutBatchDecodedBytes) {
					size += blocks[end++].bytes.length
				}
				if (end === start) throw new Error('CAS block exceeds 64 MiB')
				const group = blocks.slice(start, end)
				await putPayloadBlocks({ baseURL, bucketID, layout, apiKey, expectedAccount, blocks: group, signal })
				for (const { cid, bytes } of group) remember?.(cid, bytes)
				start = end
			}
			return submitAuthenticationBatch({ baseURL, bucketID, layout, apiKey, expectedAccount, result, changes, digest, signal })
		},
		onPhase
	})
}


function parseCID(value) {
  try {
    return CID.parse(String(value || '').trim())
  } catch (err) {
    throw new Error(`invalid CID ${JSON.stringify(value)}: ${err.message}`)
  }
}


async function assertBlockMatchesCID(value, bytes) {
  const expected = parseCID(value)
  const actual = CID.createV1(expected.code, await sha256.digest(bytes))
  if (!actual.equals(expected)) {
    throw new Error(`gateway CAS bytes do not match requested CID ${expected}`)
  }
}


// encodeDirectoryManifest emits the locked canonical JSON selected by the V2
// UnixFS application codec. File/directory projection belongs to the parent
// manifest and is independent of each target's MALT semantic kind.
export function encodeDirectoryManifest(entries) {
  if (!Array.isArray(entries)) throw new Error('directory manifest entries must be an array')
  const normalized = entries.map((entry, index) => normalizeDirectoryEntry(entry, index))
  normalized.sort((left, right) => compareUTF8(left.name, right.name))
  for (let index = 1; index < normalized.length; index += 1) {
    if (normalized[index - 1].name === normalized[index].name) {
      throw new Error(`directory manifest contains duplicate entry ${JSON.stringify(normalized[index].name)}`)
    }
  }
  const encoded = normalized
    .map((entry) => `{"name":${canonicalJSONString(entry.name)},"type":${canonicalJSONString(entry.type)}}`)
    .join(',')
  return new TextEncoder().encode(`{"entries":[${encoded}]}`)
}

export function parseDirectoryManifest(value, bytes) {
  const codec = parseCID(value).code
  let body
  try {
    body = new TextDecoder('utf-8', { fatal: true }).decode(bytes)
  } catch (err) {
    throw new Error(`directory manifest is not UTF-8: ${err.message}`)
  }
  let decoded
  try {
    decoded = JSON.parse(body)
  } catch (err) {
    throw new Error(`directory manifest is not JSON: ${err.message}`)
  }
  if (!decoded || Array.isArray(decoded) || typeof decoded !== 'object') {
    throw new Error('directory manifest must be an object')
  }
  const keys = Object.keys(decoded)
  if (keys.length !== 1 || keys[0] !== 'entries' || !Array.isArray(decoded.entries)) {
    throw new Error('directory manifest must contain only an entries array')
  }

  if (codec !== maltManifestCodecV2) {
    throw new Error(`unsupported UnixFS directory manifest codec 0x${codec.toString(16)}`)
  }
  const entries = decoded.entries.map((entry, index) => {
    if (!entry || Array.isArray(entry) || typeof entry !== 'object') {
      throw new Error(`V2 directory manifest entries[${index}] must be an object`)
    }
    const entryKeys = Object.keys(entry)
    if (
      entryKeys.length !== 2 ||
      !Object.prototype.hasOwnProperty.call(entry, 'name') ||
      !Object.prototype.hasOwnProperty.call(entry, 'type')
    ) {
      throw new Error(`V2 directory manifest entries[${index}] must contain only name and type`)
    }
    return normalizeDirectoryEntry(entry, index)
  })
  validateSortedUniqueEntries(entries)
  const canonical = encodeDirectoryManifest(entries)
  if (!equalBytes(canonical, bytes)) {
    throw new Error('V2 directory manifest bytes are not canonical')
  }
  return { version: 2, entries }
}

function normalizeDirectoryEntry(entry, index) {
  if (!entry || typeof entry !== 'object') {
    throw new Error(`directory manifest entries[${index}] must be an object`)
  }
  const name = entry.name
  const type = entry.type
  if (typeof name !== 'string') {
    throw new Error(`directory manifest entries[${index}].name must be a string`)
  }
  validateImmediateName(name, index)
  if (type !== 'dir' && type !== 'file') {
    throw new Error(`directory manifest entries[${index}] has unsupported type ${JSON.stringify(type)}`)
  }
  return { name, type }
}

function validateImmediateName(name, index) {
  if (!name) throw new Error(`directory manifest entries[${index}] has an empty name`)
  if (name === '.' || name === '..') {
    throw new Error(`directory manifest entries[${index}] must not be a dot segment`)
  }
  if (name.startsWith('@')) {
    throw new Error(`directory manifest entries[${index}] uses the reserved '@' prefix`)
  }
  if (name.includes('\0')) {
    throw new Error(`directory manifest entries[${index}] must not contain NUL`)
  }
  if (hasBoundaryWhitespace(name)) {
    throw new Error(`directory manifest entries[${index}] must not have boundary whitespace`)
  }
  if (name.includes('/') || name.includes('\\')) {
    throw new Error(`directory manifest entries[${index}] must be one immediate name`)
  }
  for (let offset = 0; offset < name.length; offset += 1) {
    const unit = name.charCodeAt(offset)
    if (unit >= 0xd800 && unit <= 0xdbff) {
      const next = name.charCodeAt(offset + 1)
      if (!(next >= 0xdc00 && next <= 0xdfff)) {
        throw new Error(`directory manifest entries[${index}] is not valid Unicode`)
      }
      offset += 1
    } else if (unit >= 0xdc00 && unit <= 0xdfff) {
      throw new Error(`directory manifest entries[${index}] is not valid Unicode`)
    }
  }
}

function hasBoundaryWhitespace(value) {
  const whitespace = /[\u0009-\u000d\u0020\u0085\u00a0\u1680\u2000-\u200a\u2028\u2029\u202f\u205f\u3000\ufeff]/
  const points = Array.from(value)
  return whitespace.test(points[0] || '') || whitespace.test(points.at(-1) || '')
}

function validateSortedUniqueEntries(entries) {
  for (let index = 1; index < entries.length; index += 1) {
    const order = compareUTF8(entries[index - 1].name, entries[index].name)
    if (order === 0) {
      throw new Error(`directory manifest contains duplicate entry ${JSON.stringify(entries[index].name)}`)
    }
    if (order > 0) throw new Error('directory manifest entries are not sorted by UTF-8 bytes')
  }
}

function compareUTF8(left, right) {
  const encoder = new TextEncoder()
  const leftBytes = encoder.encode(left)
  const rightBytes = encoder.encode(right)
  const length = Math.min(leftBytes.length, rightBytes.length)
  for (let index = 0; index < length; index += 1) {
    if (leftBytes[index] !== rightBytes[index]) return leftBytes[index] - rightBytes[index]
  }
  return leftBytes.length - rightBytes.length
}

function canonicalJSONString(value) {
  let output = '"'
  for (const character of value) {
    const codePoint = character.codePointAt(0)
    switch (character) {
      case '"':
        output += '\\"'
        break
      case '\\':
        output += '\\\\'
        break
      case '\b':
        output += '\\b'
        break
      case '\f':
        output += '\\f'
        break
      case '\n':
        output += '\\n'
        break
      case '\r':
        output += '\\r'
        break
      case '\t':
        output += '\\t'
        break
      default:
        output += codePoint < 0x20
          ? `\\u${codePoint.toString(16).padStart(4, '0')}`
          : character
    }
  }
  return `${output}"`
}

function equalBytes(left, right) {
  if (!(right instanceof Uint8Array) || left.byteLength !== right.byteLength) return false
  for (let index = 0; index < left.byteLength; index += 1) {
    if (left[index] !== right[index]) return false
  }
  return true
}


function buildGatewayURL(baseURL, segments) {
  const url = new URL(normalizeBaseURL(baseURL))
  const prefix = url.pathname.replace(/\/+$/, '')
  const encoded = segments.map((segment) => encodeURIComponent(String(segment).trim()))
  url.pathname = [prefix, ...encoded].filter(Boolean).join('/')
  return url
}

function buildNativeGatewayURL(baseURL, bucketID, suffix) {
	const selected = String(bucketID || '').trim()
	return selected
		? buildBucketURL(baseURL, selected, suffix)
		: buildGatewayURL(baseURL, ['v1', ...suffix])
}

function gatewayHeaders(apiKey, values = {}) {
	const headers = { ...values }
	const token = String(apiKey || '').trim()
	if (token) headers.Authorization = `Bearer ${token}`
	return headers
}

function gatewayRequestOptions(url, apiKey, options = {}) {
	const token = String(apiKey || '').trim()
	const { headers = {}, expectedAccount, ...rest } = options
  const boundHeaders = gatewayHeaders(token, headers)
  if (expectedAccount !== undefined) {
    if (token || typeof expectedAccount !== 'string' || !/^[a-zA-Z0-9_-]{1,128}$/.test(expectedAccount))
      throw new Error('Invalid account binding')
    boundHeaders['X-Malt-Expected-Account'] = expectedAccount
  }
  if (token) assertSecureCredentialURL(url)
  return {
		...rest,
		headers: boundHeaders,
    credentials: token ? 'omit' : 'include',
    redirect: 'error',
    cache: 'no-store'
	}
}

function snapshotRequestOptions(url, apiKey, options = {}) {
	return { ...gatewayRequestOptions(url, apiKey, options), method: 'GET', cache: 'default' }
}

function assertSecureCredentialURL(value) {
	const url = value instanceof URL ? value : new URL(String(value))
	const hostname = url.hostname.toLowerCase()
	const loopback =
		hostname === 'localhost' ||
		hostname === '::1' ||
		hostname === '[::1]' ||
		/^127(?:\.\d{1,3}){3}$/.test(hostname)
	if (url.protocol !== 'https:' && !(url.protocol === 'http:' && loopback)) {
		throw new Error('Gateway credentials require HTTPS or a loopback HTTP Gateway')
	}
}

function normalizeBaseURL(baseURL) {
  const trimmed = String(baseURL || '').trim()
  if (!trimmed) {
    throw new Error('gateway URL is required')
  }
  return trimmed
}

function normalizeAppBasePath(appBasePath) {
  const raw = String(appBasePath || '/').trim() || '/'
  const withLeadingSlash = raw.startsWith('/') ? raw : `/${raw}`
  const clean = withLeadingSlash.replace(/\/+$/, '')
  return clean || '/'
}

function joinAppPath(base, segments) {
	const encoded = segments.map((segment) => encodeURIComponent(String(segment).trim()))
	return `${base === '/' ? '' : base}/${encoded.join('/')}`
}

function normalizeBrowserPath(pathname) {
  const raw = String(pathname || '/').trim() || '/'
  const withLeadingSlash = raw.startsWith('/') ? raw : `/${raw}`
  const clean = withLeadingSlash.replace(/\/+$/, '')
  return clean || '/'
}

function safeDecodeSegments(rawPath) {
  try {
    return String(rawPath || '')
      .split('/')
      .filter(Boolean)
      .map((segment) => decodeURIComponent(segment))
  } catch {
    return null
  }
}

function pathSegments(rawPath) {
  return String(rawPath || '')
    .split('/')
    .map((segment) => segment.trim())
    .filter(Boolean)
}



async function readJSONResponse(response) {
  return parseJSONResponse(response, await response.text())
}

function parseJSONResponse(response, text) {
  let payload = null
  if (text.trim()) {
    try {
      payload = JSON.parse(text)
    } catch (err) {
      if (response.ok) {
        throw new Error(`invalid JSON response: ${err.message}`)
      }
    }
  }
  if (!response.ok) {
    throw new GatewayAPIError(
      response.status,
      apiErrorMessage(response, payload, text)
    )
  }
  return payload ?? {}
}

async function responseErrorMessage(response) {
  const text = await response.text()
  try {
    return apiErrorMessage(response, JSON.parse(text), text)
  } catch {
    return apiErrorMessage(response, null, text)
  }
}

function apiErrorMessage(response, payload, text) {
	const message = payload?.message || payload?.error || text?.trim() || response.statusText || 'request failed'
  return `gateway API error (${response.status}): ${message}`
}

async function authenticationRequest({baseURL,bucketID,apiKey,signal,request}) {
   const path = []
   let payload = false
   const names = []
   for (const [index, step] of request.steps.entries()) {
     if (step === 'QHBheWxvYWQ=' && index === request.steps.length - 1) { payload = true; continue }
     if (typeof step !== 'string') throw new Error('unsupported snapshot label')
     const name = new TextDecoder('utf-8', { fatal: true }).decode(Uint8Array.from(atob(step), (c) => c.charCodeAt(0)))
     if (!name || name === '.' || name === '..') throw new Error('invalid snapshot path label')
     names.push(name)
   }
   const grouping = names.length === 1 ? 'path' : 'components'
   if (grouping === 'path') path.push(...pathSegments(names[0]))
   else for (const name of names) { if (name.includes('/')) throw new Error('mixed snapshot label grouping'); path.push(name) }
   const url = buildSnapshotURL(baseURL, request.root, path, bucketID)
   url.searchParams.set('profile', request.profile)
   url.searchParams.set('labels', grouping)
   url.searchParams.set('operation', request.operation)
   if (payload) url.searchParams.set('payload', '1')
   for (const bound of ['start', 'end']) if (request[bound] != null) url.searchParams.set(bound, request[bound])
   return readJSONResponse(await fetchImmutableWithRetry(url, snapshotRequestOptions(url, apiKey, { signal })))
}
