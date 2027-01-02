import { packageDigest } from '../../studio-apps/format.mjs'
import { updateBase, authenticationWriter, candidateShape, decode, receiptShape } from './helpers/authentication.mjs'
import { CID } from 'multiformats/cid'
import { isSnapshotRequest, snapshotRequest } from './helpers/snapshot-request.mjs'
import { sha256 } from 'multiformats/hashes/sha2'
import * as Digest from 'multiformats/hashes/digest'
import { flushPromises, mount } from './render.mjs'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

// Root computation is exercised against the real writer in tests/wasm/studio-release.mjs.
vi.mock('../src/apps/release-root.mjs', () => ({
  createReleaseWriter: vi.fn(),
  releaseRoot: async files => 'b' + (JSON.parse(files['manifest.json']).version === '0.0.10' ? 'b' : 'a').repeat(80),
  isReleaseRoot: () => true
}))

const gatewayState = vi.hoisted(() => ({
  verifyCommit: null,
  directoryEntries: [],
  directoryReads: [],
  directoryGate: null,
  requestStarts: [],
  routeReads: [],
  routeReadGate: null,
  routeTypeGate: null,
  verificationGate: null,
  verificationStarts: [],
  contentReads: [],
  contentGate: null,
  statReads: [],
  statGate: null,
  statError: null,
  folderCalls: [],
  deleteCalls: [],
  uploadCalls: [],
  payloadUploadGate: null,
  materializeCalls: [],
  uploadResult: null,
  pushCalls: [],
  pushResult: null,
  candidateRoot: '',
  pushStatus: 'fast_forward',
  writerOperation: 0,
  writerSessionPreloads: [],
  writerSessionGate: null
}))
const writerState = vi.hoisted(() => ({
  readyGates: { kzg: null, ipa: null },
  runtimes: []
}))
const writerSnapshotState = vi.hoisted(() => ({
	available: false,
	reads: [],
	writes: [],
	removes: [],
	readResult: null,
  restoreCalls: [],
  snapshotCalls: [],
	readGate: null,
	restoreGate: null,
	restoreCandidate: null,
	nextSecret: new Uint8Array(32).fill(11)
}))

vi.mock('shiki', () => ({
  createHighlighter: vi.fn(async () => ({
    codeToHtml: (source) =>
      `<pre><code>${String(source)
        .split('\n')
        .map((line) => `<span class="line">${line}</span>`)
        .join('\n')}</code></pre>`
  }))
}))

vi.mock("../src/lib/malt-client.mjs", async (importOriginal) => {
  const actual = await importOriginal()
  const directoryPayload = (request) => {
    const entries =
      typeof gatewayState.directoryEntries === 'function'
        ? gatewayState.directoryEntries(request)
        : gatewayState.directoryEntries
    const body = JSON.stringify({ entries })
    const typedEntries = entries.map((entry) =>
      typeof entry === 'string'
        ? { name: entry, type: entry.includes('.') ? 'file' : 'dir' }
        : entry
    )
    return {
      bytes: new TextEncoder().encode(body),
      body,
      entries: typedEntries,
      targetKind: 'prefix',
      payloadKind: 'raw',
      authentication: { node: { result: { root: request.root } } }
    }
  }
  return {
    ...actual,
    prefetchBucketSigning: vi.fn(() => () => undefined),
		fetchBranchCommit: vi.fn(async (access, head) => gatewayState.verifyCommit?.(head)),
		watchBucketHead: vi.fn(async (options) => {
			gatewayState.headObserver = options
			if (options.signal.aborted) return
			await new Promise((resolve) => options.signal.addEventListener('abort', resolve, { once: true }))
		}),
		preloadUnixFSWriterSession: vi.fn(async (request) => {
			gatewayState.writerSessionPreloads.push(request)
			request.onPhase?.({ phase: 'fetching-root-state', backend: 'kzg', root: request.root })
			if (gatewayState.writerSessionGate) await gatewayState.writerSessionGate.promise
			request.onPhase?.({ phase: 'verifying-root-state', backend: 'kzg', root: request.root })
			Object.assign(request.writerSession, {
				backend: 'kzg',
				root: request.root,
                objects: new Map([[request.root, { candidate: candidateShape(request.root), handle: 'test' }]]),
				updateEndpoint: `/authentication/candidates/${request.root}`
			})
			return request.writerSession
		}),
    readDirectory: vi.fn(async (request) => {
      if (request.content) {
        if (request.content.targetKind !== 'prefix') {
          throw new Error('content is not a directory manifest')
        }
        return directoryPayload(request)
      }
      gatewayState.requestStarts.push({ kind: 'explorer', path: request.path })
      gatewayState.directoryReads.push(request)
      if (gatewayState.directoryGate) await gatewayState.directoryGate(request)
      return directoryPayload(request)
    }),
    readContentBlob: vi.fn(async (request) => {
      gatewayState.requestStarts.push({ kind: 'target', path: request.path })
      gatewayState.contentReads.push(request)
      if (gatewayState.contentGate) await gatewayState.contentGate(request)
      const name = String(request.path || '').split('/').filter(Boolean).at(-1) || ''
      const isDirectory = name ? !name.includes('.') : true
      const entries = isDirectory
        ? (
            typeof gatewayState.directoryEntries === 'function'
              ? gatewayState.directoryEntries(request)
              : gatewayState.directoryEntries
          )
        : []
      const body = isDirectory ? JSON.stringify({ entries }) : gatewayState.files[request.path] ?? 'test file'
      const bytes = new TextEncoder().encode(body)
      return {
        bytes,
        body,
        blob: new Blob([bytes], {
          type: isDirectory ? 'application/json' : 'text/plain'
        }),
        contentType: isDirectory ? 'application/json' : 'text/plain',
        contentRange: '',
        targetKind: isDirectory ? 'prefix' : 'cas',
        payloadKind: 'raw',
        storageKind: isDirectory ? 'prefix' : 'raw',
        key: rootCID,
        payload: rootCID,
        evidenceBlocks: new Map([[rootCID, bytes]]),
        authentication: { node: { result: { root: request.root } } }
      }
    }),
    resolveUnixFSPathType: vi.fn(async (request) => {
      const { path, verifyDirectory } = request
      const segments = String(path || '').split('/').filter(Boolean)
      let parentPath = ''
      let routeType = 'dir'
      for (const [index, segment] of segments.entries()) {
        const parentRequest = { ...request, path: parentPath }
        const manifest = directoryPayload(parentRequest)
        gatewayState.requestStarts.push({ kind: 'ancestor', path: parentPath })
        gatewayState.routeReads.push(parentRequest)
        if (gatewayState.routeReadGate) await gatewayState.routeReadGate(parentRequest)
        await verifyDirectory(parentPath, manifest)
        const entry = manifest.entries.find((candidate) => candidate.name === segment)
        if (!entry) {
          throw new Error(`UnixFS path entry ${JSON.stringify(segment)} is absent from ${parentPath || '/'}`)
        }
        routeType = entry.type
        if (index < segments.length - 1 && routeType !== 'dir') {
          throw new Error(`UnixFS path cannot traverse through file ${JSON.stringify(segment)}`)
        }
        parentPath = parentPath ? `${parentPath}/${segment}` : segment
      }
      if (gatewayState.routeTypeGate) await gatewayState.routeTypeGate(request)
      return routeType
    }),
    statPath: vi.fn(async (request) => {
      gatewayState.statReads.push(request)
      if (gatewayState.statGate) await gatewayState.statGate(request)
      const statError =
        typeof gatewayState.statError === 'function'
          ? gatewayState.statError(request)
          : gatewayState.statError
      if (statError) throw statError
      return {
        kind: 'dir',
        storageKind: 'positional',
        key: '',
        payload: '',
        size: 0
      }
    }),
    uploadUnixFSPayloads: vi.fn(async (request) => {
      gatewayState.uploadCalls.push(request)
      for (const [index, item] of request.files.entries()) {
        request.onPhase?.({
          phase: 'uploading-cas',
          kind: 'file',
          index,
          total: request.files.length,
          path: item.path
        })
      }
      if (gatewayState.payloadUploadGate) await gatewayState.payloadUploadGate.promise
      return request.files.map(({ path }) => ({ path, payloadCID: rootCID }))
    }),
    materializeUnixFSWriteIntents: vi.fn(async (request) => {
      gatewayState.materializeCalls.push(request)
      for (const intent of request.intents) {
        if (intent.kind === 'create-directory') gatewayState.folderCalls.push({ ...request, path: intent.path })
        if (intent.kind === 'delete-path') {
          gatewayState.deleteCalls.push({
            ...request,
            path: intent.path,
            kind: intent.expectedKind === 'directory' ? 'dir' : intent.expectedKind
          })
        }
      }
      const override =
        typeof gatewayState.uploadResult === 'function'
          ? await gatewayState.uploadResult({
              ...request,
              files: request.intents
                .filter((intent) => intent.kind === 'put-file')
                .map(({ path }) => ({ path }))
            })
          : gatewayState.uploadResult
      if (override) return override
      const transactionID = `mock-operation-${++gatewayState.writerOperation}`
      const candidate = gatewayState.candidateRoot
      const receipt = receiptShape({ base: request.root || candidate, root: candidate, transaction_id: transactionID })
      const response = { old_root: request.root, new_root: candidate, receipt }
      Object.assign(request.writerSession, {
        backend: actual.writerBackendForRoot(candidate),
        root: candidate,
        objects: new Map([[candidate, { candidate: candidateShape(candidate), handle: 'test' }]]),
        updateEndpoint: `/authentication/candidates/${candidate}`
      })
      return {
        oldRoot: request.root,
        newRoot: candidate,
        transactionID,
        response,
        writes: request.intents.map((intent) => ({
          intentID: intent.id,
          path: intent.path,
          kind:
            intent.kind === 'create-directory'
              ? 'directory'
              : intent.kind === 'delete-path'
                ? (intent.expectedKind || 'file')
                : 'file',
          oldRoot: request.root,
          newRoot: candidate,
          response,
          transactionID
        }))
      }
    }),
    pushBucketRoot: vi.fn(async (request) => {
      if (request.beforeDelivery) await request.beforeDelivery(request.signal)
      gatewayState.pushCalls.push(request)
      if (gatewayState.pushResult) return gatewayState.pushResult(request)
      if (gatewayState.pushStatus === 'failed') throw new Error('lost push response')
      if (gatewayState.pushStatus === 'branched') {
        return {
          status: 'branched',
          head: gatewayState.competingHead ?? populatedHead(request.bucketID),
          branch: { name: 'conflicts/bernard/web-test' },
          conflicts: [{ coordinate: request.candidateRoot }]
        }
      }
      return {
        status: gatewayState.pushStatus,
        head: {
          ...populatedHead(request.bucketID),
          revision: 4,
          commit_id: 'commit-4',
          root: request.candidateRoot
        }
      }
    })
  }
})

vi.mock('../src/lib/unixfs-writer.mjs', async (importOriginal) => {
  const actual = await importOriginal()
  return { ...actual,
    snapshotUnixFSWriterSession: vi.fn(async (options) => {
      writerSnapshotState.snapshotCalls.push(options)
      return JSON.stringify({ profile: 'malt.console.authentication-snapshot/0', root: options.writerSession.root })
    }),
    restoreUnixFSWriterSession: vi.fn(async (options) => {
      writerSnapshotState.restoreCalls.push(options)
      if (writerSnapshotState.restoreGate) await writerSnapshotState.restoreGate.promise
      const candidate = writerSnapshotState.restoreCandidate
      if (!candidate || candidate.root !== options.root) throw new Error('invalid snapshot Root')
      Object.assign(options.writerSession, { backend: 'kzg', root: options.root,
        objects: new Map([[candidate.root, { candidate, handle: 'test' }]]) })
      return options.writerSession
    })
  }
})

vi.mock('../src/lib/malt-writer-snapshot-cache.mjs', () => ({
	createBrowserWriterSnapshotCache: vi.fn(() => ({
		get available() { return writerSnapshotState.available },
		createSecret: vi.fn(() => new Uint8Array(writerSnapshotState.nextSecret)),
		read: vi.fn(async (identity) => {
			writerSnapshotState.reads.push(identity)
			if (writerSnapshotState.readGate) await writerSnapshotState.readGate.promise
			return writerSnapshotState.readResult
		}),
		write: vi.fn(async (identity, snapshot) => {
			writerSnapshotState.writes.push({ identity, snapshot })
			return true
		}),
		remove: vi.fn(async (identity) => {
			writerSnapshotState.removes.push(identity)
		})
	}))
}))

vi.mock('../src/lib/malt-writer-preference.mjs', () => ({
  ipaWriterPreferenceStorageKey: 'malt.console.ipa-writer-profile/v1',
  readIPAWriterPreference: vi.fn(() => 'auto')
}))

vi.mock('@dewebprotocol/malt', () => ({
  createBrowserMaltWriter: vi.fn(async ({ onStatus } = {}) => {
    const states = { kzg: 'idle', ipa: 'idle' }
    const ready = new Map()
    const runtime = {
      closeAuthentication: vi.fn(async () => {}),
		reportStatus: vi.fn((status) => onStatus?.(status)),
      status: vi.fn((backend) => ({
        backend,
        state: states[backend],
        profile: backend === 'ipa' ? 'compact' : ''
      })),
      terminateBackend: vi.fn((backend) => {
        states[backend] = 'idle'
        onStatus?.({ backend, state: 'idle', profile: '' })
      }),
      terminate: vi.fn(() => {
        states.kzg = 'terminated'
        states.ipa = 'terminated'
      }),
      validateAuthenticationBatch: vi.fn(async () => "test-digest"),
      validateAuthenticationReceipt: vi.fn(async (_backend, _resultJSON, receiptJSON) =>
        JSON.parse(new TextDecoder().decode(receiptJSON)).root
      )
    }
    runtime.whenReady = vi.fn((backend) => {
      if (ready.has(backend)) return ready.get(backend)
      const profile = backend === 'ipa' ? 'compact' : ''
      const initializing = (async () => {
        states[backend] = 'loading'
        onStatus?.({ backend, state: 'loading', profile })
        const gate = writerState.readyGates[backend]
        if (gate) await gate.promise
        states[backend] = 'ready'
        onStatus?.({ backend, state: 'ready', profile })
        return runtime
      })()
      ready.set(backend, initializing)
      return initializing
    })
    writerState.runtimes.push(runtime)
    return runtime
  }),
  createBrowserVerifierLease: vi.fn(() => ({})),
  loadBrowserVerifier: vi.fn(async ({ channel = 'default' } = {}) => ({ channel })),
  releaseBrowserVerifier: vi.fn()
}))

vi.mock('../src/lib/authenticated-unixfs.mjs', async (importOriginal) => {
 const actual = await importOriginal()
 return { ...actual, verifyAuthenticatedContent: vi.fn(async (request) => {
  gatewayState.verificationStarts.push({ path: request.expectedPath, channel: request.provider?.channel || 'default' })
  if (gatewayState.verificationGate) await gatewayState.verificationGate(request)
  request.onPayloadVerification?.()
  return { valid: true, payloadBound: true }
 }), verifyAuthenticatedStat: vi.fn(async () => ({ valid: true })) }
})

vi.mock('../src/lib/console-release.mjs', async (importOriginal) => {
  const actual = await importOriginal()
  return {
    ...actual,
    assertCurrentConsoleRelease: vi.fn(async () => {})
  }
})

import MaltApp from '../src/components/MaltApp.jsx'
import {
  GatewayAPIError,
  UnixFSWriteConflict,
  readPayloadBlock,
  preloadUnixFSWriterSession,
  pushBucketRoot,
  readDirectory,
  readContentBlob,
  statPath
} from "../src/lib/malt-client.mjs"
import {
  createBrowserMaltWriter,
  loadBrowserVerifier,
  releaseBrowserVerifier
} from '@dewebprotocol/malt'
import { verifyAuthenticatedStat } from '../src/lib/authenticated-unixfs.mjs'
import { assertCurrentConsoleRelease } from '../src/lib/console-release.mjs'

function typedRoot(codec, size, fill = 0) {
  return CID.createV1(codec, Digest.create(0, Uint8Array.from([size === 48 ? 1 : 2, size, ...new Uint8Array(size).fill(fill)]))).toString()
}

const accountPassword = 'correct horse battery'
const rootCID = typedRoot(0x300102, 48, 1)
const candidateCID = typedRoot(0x300102, 48, 2)

const emptyPayloadCID = 'bafkreihdwdcefgh4dqkjv67uzcmw7ojee6xedzdetojuzjevtenxquvyku'
const identity = {
  tenant_id: 'tenant-1',
  principal_id: 'bernard',
  credential_id: 'key-1'
}

function accountUser(overrides = {}) {
  return {
    id: 'user-1',
    tenant_id: identity.tenant_id,
    principal_id: identity.principal_id,
    username: 'bernard',
    email: 'bernard@example.com',
    display_name: 'Bernard',
    system_role: 'user',
    tier: 'free',
    quota_bytes: 1024 ** 3,
    used_bytes: 1024,
    created_at: '2026-07-23T00:00:00Z',
    updated_at: '2026-07-23T00:00:00Z',
    ...overrides
  }
}

function bucket(id, role = 'writer', state = 'active') {
  const bucketID = id.startsWith('bkt_') ? id : `bkt_${id}`
  return {
    id: bucketID,
    layout: 'flat-v1',
    tenant_id: identity.tenant_id,
    name: id.replaceAll('-', ' '),
    state,
    role,
    created_by: identity.principal_id,
    quota_bytes: 10 * 1024 * 1024,
    used_bytes: 1024,
    reserved_bytes: 0,
    created_at: '2026-07-23T00:00:00Z',
    updated_at: '2026-07-23T00:00:00Z'
  }
}

function emptyHead(bucketID) {
  return {
    bucket_id: bucketID,
    name: 'main',
    kind: 'main',
    state: 'open',
    revision: 0,
    commit_id: '',
    root: ''
  }
}

function populatedHead(bucketID) {
  return {
    bucket_id: bucketID,
    name: 'main',
    kind: 'main',
    state: 'open',
    revision: 3,
    commit_id: 'commit-3',
    root: rootCID
  }
}

function refsSnapshot(revision, ...branches) {
  return { revision, default_branch: 'main', branches }
}

function jsonResponse(value, status = 200) {
  return new Response(JSON.stringify(value), {
    status,
    headers: { 'Content-Type': 'application/json' }
  })
}

function installGateway({ buckets, heads }) {
  return installAccountGateway({ buckets, heads })
}

function installAccountGateway({
  user = accountUser(),
  buckets = [bucket('default-bucket')],
  heads = {},
  restored = false,
  google = null,
  profileGate = null,
  loginGate = null,
  logoutGate = null,
  failLogin = false,
  failRegistration = false,
  headGates = {},
  openingSnapshot = null,
  listRefs = null,
  adminUsers = [],
  failTierUpdate = false,
  failAdminOverview = false,
  failBucketLoad = false,
  gatewayIdentity = identity,
  identityGate = null,
  expireSessionOnIdentity = false,
  gatewayAccount = null
} = {}) {
  const requests = []
  let session = restored
  let bucketLoadRequests = 0
  let identityRequests = 0
  let profileRequests = 0
  const capacities = { free: 1, standard: 10, pro: 100, ultra: 1024 }
  let adminOverviewRequests = 0
  let currentUser = user
  let bucketValues = [...buckets]
  globalThis.fetch = vi.fn(async (input, options = {}) => {
    const url = new URL(String(input))
    const body = options.body ? JSON.parse(options.body) : null
    requests.push({ url, options, body })
    if (url.pathname === '/api/v1/auth/google') {
      return google ? jsonResponse(google) : jsonResponse({}, 404)
    }
    if (url.pathname === '/api/v1/auth/register' && options.method === 'POST') {
      if (failRegistration) {
        return jsonResponse({ message: 'registration unavailable' }, 503)
      }
      session = true
      currentUser = accountUser({
        username: body.username,
        email: body.email,
        display_name: body.display_name || ''
      })
      return jsonResponse({ user: currentUser }, 201)
    }
    if (url.pathname === '/api/v1/auth/login' && options.method === 'POST') {
      if (loginGate) await loginGate.promise
      if (failLogin) {
        return jsonResponse({ message: 'invalid credentials' }, 401)
      }
      session = true
      return jsonResponse({ user: currentUser })
    }
    if (url.pathname === '/api/v1/auth/passkeys/login/options') {
      return jsonResponse({
        ceremony_id: 'ceremony-1',
        publicKey: {
          challenge: 'AQID',
          rpId: 'gateway.deweb.world',
          userVerification: 'required'
        }
      })
    }
    if (url.pathname === '/api/v1/auth/logout' && options.method === 'POST') {
      if (logoutGate) await logoutGate.promise
      session = false
      return new Response(null, { status: 204 })
    }
    if (url.pathname === '/api/v1/profile') {
      if (session && profileGate) await profileGate.promise
      if (!session) {
        if (profileGate) await profileGate.promise
        return jsonResponse({ message: 'authentication required' }, 401)
      }
      if (options.method === 'PATCH') {
        currentUser = {
          ...currentUser,
          display_name: body.display_name,
          updated_at: '2026-07-23T01:00:00Z'
        }
      }
      const requestIndex = profileRequests
      profileRequests += 1
      const selectedAccount =
        typeof gatewayAccount === 'function'
          ? gatewayAccount(requestIndex)
          : gatewayAccount || currentUser
      return jsonResponse({ user: selectedAccount })
    }
    if (url.pathname === '/api/v1/profile/signing-keys') {
      return jsonResponse({ author: currentUser.principal_id, keys: [] })
    }
    if (url.pathname === '/api/v1/profile/devices') return jsonResponse({ devices: [] })
    if (url.pathname === '/api/v1/profile/passkeys') {
      return jsonResponse({ passkeys: [] })
    }
    if (url.pathname === '/api/v1/me') {
      if (!session) return jsonResponse({ message: 'authentication required' }, 401)
      if (identityGate) await identityGate.promise
      const requestIndex = identityRequests
      identityRequests += 1
      const sessionExpired =
        typeof expireSessionOnIdentity === 'function'
          ? expireSessionOnIdentity(requestIndex)
          : expireSessionOnIdentity
      if (sessionExpired) {
        session = false
        if (sessionExpired === 'non-json') {
          return new Response('<html>proxy authentication required</html>', {
            status: 401,
            headers: { 'Content-Type': 'text/html' }
          })
        }
        return jsonResponse({ message: 'authentication required' }, 401)
      }
      const selectedIdentity =
        typeof gatewayIdentity === 'function'
          ? gatewayIdentity(requestIndex)
          : gatewayIdentity
      const authMethod = Object.prototype.hasOwnProperty.call(selectedIdentity, 'auth_method')
        ? selectedIdentity.auth_method
        : 'session'
      return jsonResponse({
        ...selectedIdentity,
        credential_id: selectedIdentity.credential_id || '',
        auth_method: authMethod,
        user: currentUser
      })
    }
    if (url.pathname === '/api/v1/buckets') {
      if (!session) return jsonResponse({ message: 'authentication required' }, 401)
      const bucketLoadFailed =
        typeof failBucketLoad === 'function'
          ? failBucketLoad(bucketLoadRequests)
          : failBucketLoad
      bucketLoadRequests += 1
      if (bucketLoadFailed) {
        return jsonResponse({ message: 'Bucket service unavailable' }, 503)
      }
      if (options.method === 'POST') {
        const created = {
          ...bucket(`bkt-created-${bucketValues.length + 1}`, 'owner'),
          name: body.name,
          layout: body.layout,
          layout_editable: true,
          quota_bytes: body.quota_bytes ?? 0,
          used_bytes: 0
        }
        bucketValues.push(created)
        return jsonResponse(created, 201)
      }
      return jsonResponse({ buckets: bucketValues })
    }
    if (url.pathname === '/api/v1/admin/overview') {
      if (currentUser.system_role !== 'admin') return jsonResponse({ message: 'forbidden' }, 403)
      const failed = typeof failAdminOverview === 'function'
        ? failAdminOverview(adminOverviewRequests++)
        : failAdminOverview
      if (failed) return jsonResponse({ message: 'Statistics unavailable' }, 503)
      return jsonResponse({
        users: adminUsers.length,
        total_used_bytes: adminUsers.reduce((total, candidate) => total + candidate.used_bytes, 0),
        total_quota_bytes: adminUsers.reduce(
          (total, candidate) => total + candidate.quota_bytes,
          0
        ),
        by_tier: {
          free: adminUsers.filter(({ tier }) => tier === 'free').length,
          standard: adminUsers.filter(({ tier }) => tier === 'standard').length,
          pro: adminUsers.filter(({ tier }) => tier === 'pro').length,
          ultra: adminUsers.filter(({ tier }) => tier === 'ultra').length
        },
        tiers: Object.entries(capacities).map(([id, gb]) => ({ id, quota_bytes: gb * 1024 ** 3 }))
      })
    }
    if (url.pathname.startsWith('/api/v1/admin/tiers/') && options.method === 'PATCH') {
      const id = url.pathname.split('/').at(-1)
      capacities[id] = body.quota_bytes / 1024 ** 3
      for (const member of adminUsers) {
        if (member.tier === id) member.quota_bytes = body.quota_bytes
      }
      return jsonResponse({ tier: { id, quota_bytes: body.quota_bytes } })
    }
    if (url.pathname === '/api/v1/admin/users') {
      if (currentUser.system_role !== 'admin') return jsonResponse({ message: 'forbidden' }, 403)
      return jsonResponse({ users: adminUsers })
    }
    const tierMatch = url.pathname.match(/^\/api\/v1\/admin\/users\/([^/]+)\/tier$/)
    if (tierMatch && options.method === 'PATCH') {
      if (currentUser.system_role !== 'admin') return jsonResponse({ message: 'forbidden' }, 403)
      if (failTierUpdate) return jsonResponse({ message: 'Plan change rejected' }, 403)
      const selected = adminUsers.find(({ id }) => id === decodeURIComponent(tierMatch[1]))
      Object.assign(selected, {
        tier: body.tier,
        quota_bytes: capacities[body.tier] * 1024 ** 3
      })
      return jsonResponse({ user: selected })
    }
    if (openingSnapshot && url.pathname.endsWith('/snapshot')) return openingSnapshot(body)
    const headMatch = url.pathname.match(/^\/api\/v1\/buckets\/([^/]+)\/branches$/)
    if (headMatch) {
      const bucketID = decodeURIComponent(headMatch[1])
      if (headGates[bucketID]) await headGates[bucketID].promise
      const head = heads[bucketID] ?? emptyHead(bucketID)
      const since = Number(url.searchParams.get('since'))
      if (listRefs) return listRefs(head, since)
      const revision = head.revision + 1
      return jsonResponse(since === revision ? { revision, unchanged: true } : refsSnapshot(revision, head))
    }
    const batchMatch = url.pathname.match(/^\/api\/v1\/buckets\/([^/]+)\/authentication\/update-batches$/)
    if (batchMatch && options.method === "POST") {
      return jsonResponse(receiptShape({ base: body.r0, root: body.r1, transaction_id: body.delta.transaction_id }), 201)
    }
    const layoutMatch = url.pathname.match(/^\/api\/v1\/buckets\/([^/]+)\/layout$/)
    if (layoutMatch && options.method === 'PATCH') {
      const selected = bucketValues.find(({ id }) => id === decodeURIComponent(layoutMatch[1]))
      if (!selected.layout_editable) return jsonResponse({ message: 'Layout is locked' }, 409)
      Object.assign(selected, body)
      return jsonResponse(selected)
    }
    const quotaMatch = url.pathname.match(/^\/api\/v1\/buckets\/([^/]+)\/quota$/)
    if (quotaMatch && options.method === 'PATCH') {
      const selected = bucketValues.find(({ id }) => id === decodeURIComponent(quotaMatch[1]))
      Object.assign(selected, { quota_bytes: body.quota_bytes, updated_at: '2026-07-25T00:00:00Z' })
      return jsonResponse(selected)
    }
    const deleteMatch = url.pathname.match(/^\/api\/v1\/buckets\/([^/]+)$/)
    if (deleteMatch && options.method === 'DELETE') {
      const selectedID = decodeURIComponent(deleteMatch[1])
      const selected = bucketValues.find(({ id }) => id === selectedID)
      if (!selected) return jsonResponse({ message: 'not found' }, 404)
      const deleted = { ...selected, state: 'archived' }
      bucketValues = bucketValues.filter(({ id }) => id !== selectedID)
      return jsonResponse(deleted)
    }
    throw new Error(`unexpected Gateway request: ${url}`)
  })
  return requests
}

async function signIn(wrapper) {
  await flushPromises()
  const fields = wrapper.findAll('.malt-app__auth-form input')
  await fields[0].setValue('bernard')
  await fields[1].setValue(accountPassword)
  await wrapper.get('.malt-app__auth-form').trigger('submit')
  await flushPromises()
}

function bucketCard(wrapper, bucketID) {
  const card = wrapper
    .findAll('.malt-app__bucket-card')
    .find((candidate) => candidate.text().includes(bucketID))
  if (!card) throw new Error(`Bucket card not found: ${bucketID}`)
  return card
}

async function openBucket(wrapper, bucketID) {
  await bucketCard(wrapper, bucketID).trigger('click')
  await flushPromises()
}

async function openPicker(wrapper) {
  const button = wrapper
    .findAll('.malt-app__top-actions button')
    .find((candidate) => candidate.text().trim() === 'Buckets')
  if (!button) throw new Error('Buckets button not found')
  await button.trigger('click')
}

function dispatchFileDrag(type) {
  const event = new Event(type, { bubbles: true, cancelable: true })
  const dataTransfer = { types: ['Files'], dropEffect: '' }
  Object.defineProperty(event, 'dataTransfer', { value: dataTransfer })
  window.dispatchEvent(event)
  return dataTransfer
}

function dispatchFileDrop(dataTransfer) {
  const event = new Event('drop', { bubbles: true, cancelable: true })
  Object.defineProperty(event, 'dataTransfer', { value: dataTransfer })
  window.dispatchEvent(event)
  return event
}

function buttonByText(wrapper, label) {
  const button = wrapper
    .findAll('button')
    .find((candidate) => candidate.text().trim() === label)
  if (!button) throw new Error(`Button not found: ${label}`)
  return button
}

function deferred() {
  let resolve
  let reject
  const promise = new Promise((nextResolve, nextReject) => {
    resolve = nextResolve
    reject = nextReject
  })
  return { promise, resolve, reject }
}

function storedValues(storage) {
  return Array.from({ length: storage.length }, (_, index) => storage.getItem(storage.key(index)))
}

describe('managed MALT app Bucket login', () => {
  let wrapper

  async function mountedWorkspace() {
    const selected = bucket('snapshot')
    const original = populatedHead(selected.id)
    const heads = { [selected.id]: original }
    installAccountGateway({ restored: true, buckets: [selected], heads })
    wrapper = mount(MaltApp, { attachTo: document.body })
    await flushPromises()
    await openBucket(wrapper, selected.id)
    const observer = gatewayState.headObserver
    const next = { ...original, revision: original.revision + 1, root: candidateCID, commit_id: 'new-head-commit' }
    heads[selected.id] = next
    return { original, next, observer, state: wrapper.model }
  }

  it('keeps the previous directory visible until the signed update and proof pass, reusing the Writer', async () => {
    gatewayState.directoryEntries = ({root}) => root === candidateCID ? ['new.txt'] : ['old.txt']
    const { original, next, observer, state } = await mountedWorkspace()
    await vi.waitFor(() => expect(gatewayState.writerSessionPreloads).toHaveLength(1))
    const gate = deferred()
    gatewayState.verifyCommit = vi.fn()
    gatewayState.verificationGate = () => gate.promise
    await observer.onHead(next)
    await flushPromises()
    expect(gatewayState.verifyCommit).toHaveBeenCalledWith(next)
    expect(state.root).toBe(original.root)
    expect(wrapper.text()).toContain('old.txt')
    expect(wrapper.text()).not.toContain('new.txt')
    gate.resolve()
    await vi.waitFor(() => expect(state.root).toBe(candidateCID))
    expect(wrapper.text()).toContain('new.txt')
    expect(gatewayState.writerSessionPreloads[1].writerSession).toBe(gatewayState.writerSessionPreloads[0].writerSession)
    wrapper.unmount()
    wrapper = null
    expect(observer.signal.aborted).toBe(true)
  })

  it('rejects an unsigned or invalid update and never installs a failed directory proof', async () => {
    const { original, next, observer, state } = await mountedWorkspace()
    gatewayState.verifyCommit = () => { throw new Error('Invalid signature') }
    await expect(observer.onHead(next)).rejects.toThrow('Invalid signature')
    expect(state.bucketHead.root).toBe(original.root)
    gatewayState.verifyCommit = null
    gatewayState.verificationGate = () => { throw new Error('invalid proof') }
    await observer.onHead(next)
    await flushPromises()
    expect(state.root).toBe(original.root)
    expect(wrapper.text()).toContain('Could not verify the update')
    gatewayState.verificationGate = null
    await buttonByText(wrapper, 'Refresh to latest').trigger('click')
    await vi.waitFor(() => expect(state.root).toBe(candidateCID))
  })

  it('follows the first publication when an empty main omits root and commit ID', async () => {
    const selected = bucket('before-first-push')
    const initial = { bucket_id: selected.id, name: 'main', kind: 'main', state: 'open', revision: 0 }
    installAccountGateway({ restored: true, buckets: [selected], heads: { [selected.id]: initial } })
    wrapper = mount(MaltApp, { attachTo: document.body })
    await flushPromises()
    await openBucket(wrapper, selected.id)
    const next = { ...populatedHead(selected.id), revision: 1 }
    await gatewayState.headObserver.onHead(next)
    await vi.waitFor(() => expect(wrapper.model.root).toBe(next.root))
  })

  it.each([[], [{ name: 'readme.txt', type: 'dir' }]].map(entries => ({ entries })))(
    'returns to the verified parent when the previewed file is no longer a file ($entries)', async ({ entries }) => {
      gatewayState.directoryEntries = ['readme.txt']
      const { next, observer, state } = await mountedWorkspace()
      await state.previewFile({ name: 'readme.txt', path: 'readme.txt', kind: 'file' })
      gatewayState.directoryEntries = entries
      await observer.onHead(next)
      await flushPromises()
      await buttonByText(wrapper, 'Refresh to latest').trigger('click')
      await vi.waitFor(() => expect(state.root).toBe(next.root))
      expect(state.previewView).toBe(false)
      expect(state.currentPath).toBe('')
    }
  )

  it('does not replace a file preview on a Head event and lets the reader refresh', async () => {
    gatewayState.directoryEntries = ['readme.txt']
    const { original, next, observer, state } = await mountedWorkspace()
    await state.previewFile({name:'readme.txt',path:'readme.txt',kind:'file'})
    expect(state.previewView).toBe(true)
    await observer.onHead(next)
    await flushPromises()
    expect(state.root).toBe(original.root)
    expect(wrapper.text()).toContain('A newer Bucket version is available')
    await buttonByText(wrapper, 'Refresh to latest').trigger('click')
    await vi.waitFor(() => expect(state.root).toBe(candidateCID))
    expect(state.previewView).toBe(true)
    expect(state.preview.path).toBe('readme.txt')
  })

  it('pins the observed base during a delete confirmation and pushes that exact revision', async () => {
    gatewayState.directoryEntries = ['note.txt']
    const { original, next, observer, state } = await mountedWorkspace()
    const row = wrapper.get('.malt-app__row')
    await row.get('button[aria-label="Actions"]').trigger('click')
    await buttonByText(wrapper, 'Delete').trigger('click')
    await observer.onHead({ ...next, root: typedRoot(0x300102, 48, 22), commit_id:'commit-4', revision:4 })
    await flushPromises()
    expect(state.root).toBe(original.root)
    expect(buttonByText(wrapper, 'Refresh to latest').attributes('disabled')).toBeDefined()
    gatewayState.pushStatus = 'branched'
    await wrapper.get('.malt-app__delete-confirm').trigger('submit')
    await vi.waitFor(() => expect(gatewayState.pushCalls).toHaveLength(1))
    expect(gatewayState.pushCalls[0]).toMatchObject({baseRoot:original.root, baseRevision:3, baseCommit:original.commit_id})
  })

  it('keeps a confirmed branch when the competing main commit cannot be verified', async () => {
    const { original, next, state } = await mountedWorkspace()
    gatewayState.pushStatus = 'branched'
    gatewayState.competingHead = next
    gatewayState.verifyCommit = vi.fn(() => { throw new Error('Invalid signature') })
    dispatchFileDrop({ types: ['Files'], items: [], files: [new File(['hello'], 'branch.txt')] })
    await vi.waitFor(() => expect(wrapper.text()).toContain('Your branch was saved'))
    expect(gatewayState.verifyCommit).toHaveBeenCalledWith(next)
    expect(state.bucketHead.root).toBe(original.root)
    expect(state.localHead.root).toBe(original.root)
    expect(wrapper.text()).toContain('conflicts/bernard/web-test')
    expect(wrapper.text()).not.toContain('Retry push')
    expect(gatewayState.pushCalls).toHaveLength(1)
  })

  it('discovers conflicts with an unchanged main, keeps edits pinned and restores the count on reopen', async () => {
    const selected = bucket('ref-poll')
    const main = populatedHead(selected.id)
    const conflict = { ...main, kind: 'conflict', name: 'conflicts/sam/conflict_one', commit_id: 'mine', root: candidateCID, revision: 1 }
    const cursors = []
    let snapshot = refsSnapshot(9, main)
    installAccountGateway({
      restored: true, buckets: [selected], heads: { [selected.id]: main },
      listRefs: (_, since) => {
        cursors.push(since)
        return jsonResponse(since === snapshot.revision ? { revision: since, unchanged: true } : snapshot)
      }
    })
    wrapper = mount(MaltApp, { attachTo: document.body })
    await flushPromises()
    await openBucket(wrapper, selected.id)
    await buttonByText(wrapper, 'New folder').trigger('click')
    await wrapper.get('.malt-app__folder-create input').setValue('draft')
    const reads = gatewayState.directoryReads.length
    snapshot = refsSnapshot(10, conflict, main)
    const { onHead, read, signal } = gatewayState.headObserver
    await onHead({ ...main, refs_revision: 9, fil_one_degraded: true })
    await flushPromises()
    expect(wrapper.text()).toContain('Fil One storage')
    await onHead({ ...main, refs_revision: 9 })
    await flushPromises()
    expect(wrapper.text()).not.toContain('Fil One storage')
    await onHead({ ...main, refs_revision: 10 })
    await onHead({ ...main, refs_revision: 10 })
    await onHead({ ...main, refs_revision: 9 })
    await read(signal)
    await flushPromises()
    expect(cursors).toEqual([0, 9, 10])
    expect(wrapper.get('.conflict-count').text()).toBe('1 conflict')
    expect(wrapper.get('.malt-app__folder-create input').element.value).toBe('draft')
    expect(gatewayState.directoryReads).toHaveLength(reads)
    expect(wrapper.model.localHead).toEqual(main)
    wrapper.unmount()
    wrapper = mount(MaltApp, { attachTo: document.body })
    await flushPromises()
    expect(cursors.at(-1)).toBe(0)
    expect(wrapper.get('.conflict-count').text()).toBe('1 conflict')
  })

  it('coalesces live notifications and polls without losing a newer event during a read', async () => {
    const selected = bucket('live-ref-reads')
    const main = populatedHead(selected.id)
    const slow = deferred()
    const listRefs = vi.fn((head, since) => {
      if (!since) return jsonResponse(refsSnapshot(7, head))
      if (since === 7) return slow.promise
      return jsonResponse(refsSnapshot(9, head, { ...head, kind: 'explicit', name: 'heads/review' }))
    })
    installAccountGateway({ restored: true, buckets: [selected], heads: { [selected.id]: main }, listRefs })
    wrapper = mount(MaltApp, { attachTo: document.body })
    await flushPromises()
    await openBucket(wrapper, selected.id)
    const { read, signal, onHead } = gatewayState.headObserver
    const poll = read(signal)
    const events = [8, 9, 9].map(refs_revision => onHead({ ...main, refs_revision }))
    await flushPromises()
    expect(listRefs).toHaveBeenCalledTimes(2)
    slow.resolve(jsonResponse(refsSnapshot(8, main)))
    await Promise.all([poll, ...events])
    expect(listRefs.mock.calls.map(([, since]) => since)).toEqual([0, 7, 8])
    expect(wrapper.model.bucketRefs.revision).toBe(9)
  })

  it.each(['fast_forward', 'merged', 'branched'])('reuses the %s snapshot when the Push event arrives first', async status => {
    const selected = bucket('published-refs')
    const original = populatedHead(selected.id)
    const listRefs = vi.fn(head => jsonResponse(refsSnapshot(7, head)))
    installAccountGateway({ restored: true, buckets: [selected], heads: { [selected.id]: original }, listRefs })
    wrapper = mount(MaltApp, { attachTo: document.body })
    await flushPromises()
    await openBucket(wrapper, selected.id)
    const state = wrapper.model
    const saved = deferred()
    const mergedRoot = typedRoot(0x300102, 48, 31)
    const proof = deferred()
    gatewayState.verificationGate = vi.fn(({ expectedRoot }) => expectedRoot === mergedRoot ? proof.promise : null)
    const head = status === 'branched' ? original : {
      ...original, revision: 4, commit_id: 'signed', root: status === 'merged' ? mergedRoot : candidateCID
    }
    const branch = { ...original, revision: 1, kind: 'conflict', name: 'conflicts/a/mine', commit_id: 'mine', root: candidateCID }
    const publication = status === 'branched'
      ? { status, head, branch, bucket_head: refsSnapshot(8, head, branch) }
      : { status, head, bucket_head: refsSnapshot(8, head) }
    gatewayState.pushResult = () => saved.promise
    gatewayState.verifyCommit = vi.fn()
    dispatchFileDrop({ types: ['Files'], items: [], files: [new File(['hello'], 'new.txt')] })
    await vi.waitFor(() => expect(gatewayState.pushCalls).toHaveLength(1))
    const event = gatewayState.headObserver.onHead({ ...head, refs_revision: 8 })
    await flushPromises()
    expect(listRefs).toHaveBeenCalledOnce()
    saved.resolve(publication)
    await event
    expect(state.bucketRefs).toEqual(publication.bucket_head)
    expect(listRefs).toHaveBeenCalledOnce()
    expect(gatewayState.verifyCommit).not.toHaveBeenCalled()
    if (status === 'merged') {
      await vi.waitFor(() => expect(gatewayState.verificationGate).toHaveBeenCalledWith(expect.objectContaining({ expectedRoot: mergedRoot })))
      expect(state.localHead).toEqual(original)
      proof.resolve()
    }
    await vi.waitFor(() => expect(state.localHead).toEqual(head))
    if (status === 'branched') expect(wrapper.get('.conflict-count').text()).toBe('1 conflict')
    expect(wrapper.text()).not.toContain('Retry push')
  })

  it.each([8, 9])('patches only consecutive transaction cursors and preserves other branches (%i)', async cursor => {
    const selected = bucket('tx-refs')
    const original = populatedHead(selected.id)
    const head = { ...original, revision: 4, commit_id: 'signed', root: candidateCID }
    const other = { ...original, kind: 'explicit', name: 'heads/review' }
    const listRefs = vi.fn((_, since) => jsonResponse(since
      ? refsSnapshot(cursor, head, other) : refsSnapshot(7, original, other)))
    installAccountGateway({ restored: true, buckets: [selected], heads: { [selected.id]: original }, listRefs })
    wrapper = mount(MaltApp, { attachTo: document.body })
    await flushPromises()
    await openBucket(wrapper, selected.id)
    gatewayState.pushResult = () => ({
      status: 'fast_forward', head, refs_revision: cursor,
      candidate: { base_revision: original.revision, parents: [original.commit_id], base_root: original.root }
    })
    dispatchFileDrop({ types: ['Files'], items: [], files: [new File(['hello'], 'new.txt')] })
    await vi.waitFor(() => expect(wrapper.model.bucketRefs).toEqual(refsSnapshot(cursor, head, other)))
    expect(listRefs.mock.calls.map(([, since]) => since)).toEqual(cursor === 8 ? [0] : [0, 7])
  })

  it.each(['unchanged', 'missing ref'])('keeps the saved conflict warning on an incomplete follow-up read (%s)', async response => {
    const selected = bucket('conflict-coverage')
    const head = populatedHead(selected.id)
    const branch = { ...head, revision: 1, kind: 'conflict', name: 'conflicts/a/mine', commit_id: 'mine', root: candidateCID }
    let refreshed = false
    const listRefs = vi.fn((_, since) => {
      if (!since) return jsonResponse(refsSnapshot(7, head))
      if (refreshed) return jsonResponse(refsSnapshot(8, head, branch))
      return jsonResponse(response === 'unchanged' ? { revision: since, unchanged: true } : refsSnapshot(8, head))
    })
    installAccountGateway({ restored: true, buckets: [selected], heads: { [selected.id]: head }, listRefs })
    wrapper = mount(MaltApp, { attachTo: document.body })
    await flushPromises()
    await openBucket(wrapper, selected.id)
    gatewayState.pushResult = () => ({ status: 'branched', head, branch })
    dispatchFileDrop({ types: ['Files'], items: [], files: [new File(['hello'], 'new.txt')] })
    await vi.waitFor(() => expect(wrapper.text()).toContain('Could not refresh branches'))
    expect(wrapper.model.bucketRefs.revision).toBe(7)
    expect(wrapper.text()).not.toContain('Retry push')
    refreshed = true
    await gatewayState.headObserver.read(gatewayState.headObserver.signal)
    expect(wrapper.get('.conflict-count').text()).toBe('1 conflict')
    expect(wrapper.text()).not.toContain('Could not refresh branches')
    expect(gatewayState.pushCalls).toHaveLength(1)
  })

  it('recovers from an invalid embedded snapshot and verifies a newer main independently', async () => {
    const selected = bucket('push-fallback')
    const original = populatedHead(selected.id)
    const head = { ...original, revision: 4, commit_id: 'mine', root: candidateCID }
    const newer = { ...head, revision: 5, commit_id: 'another-device', root: typedRoot(0x300102, 48, 15) }
    const listRefs = vi.fn((_, since) => jsonResponse(since ? refsSnapshot(10, newer) : refsSnapshot(7, original)))
    installAccountGateway({ restored: true, buckets: [selected], heads: { [selected.id]: original }, listRefs })
    wrapper = mount(MaltApp, { attachTo: document.body })
    await flushPromises()
    await openBucket(wrapper, selected.id)
    const state = wrapper.model
    gatewayState.verifyCommit = vi.fn()
    gatewayState.pushResult = () => ({
      status: 'fast_forward', head, bucket_head: refsSnapshot(100, { ...head, commit_id: 'inconsistent' })
    })
    dispatchFileDrop({ types: ['Files'], items: [], files: [new File(['hello'], 'new.txt')] })
    await vi.waitFor(() => expect(state.localHead).toEqual(newer))
    expect(state.bucketRefs.revision).toBe(10)
    expect(listRefs.mock.calls.map(([, since]) => since)).toEqual([0, 7])
    expect(gatewayState.verifyCommit).toHaveBeenCalledWith(newer)
    expect(gatewayState.pushCalls).toHaveLength(1)
  })

  it('discards an older in-flight list and ignores a late list from a different Bucket', async () => {
    const one = bucket('refs-one'), two = bucket('refs-two')
    const older = deferred(), late = deferred()
    let reads = 0
    installAccountGateway({
      restored: true, buckets: [one, two],
      listRefs: (head, since) => {
        if (!since) return jsonResponse(refsSnapshot(1, head))
        reads++
        if (reads === 1) return older.promise
        if (reads === 2) return jsonResponse(refsSnapshot(3, head))
        return late.promise
      }
    })
    wrapper = mount(MaltApp, { attachTo: document.body })
    await flushPromises()
    await openBucket(wrapper, one.id)
    const { read, signal } = gatewayState.headObserver
    const slow = read(signal)
    await wrapper.model.loadBranches(signal)
    older.resolve(jsonResponse(refsSnapshot(2, emptyHead(one.id))))
    await slow
    expect(wrapper.model.bucketRefs.revision).toBe(3)
    const stale = read(signal)
    await openPicker(wrapper)
    await openBucket(wrapper, two.id)
    late.resolve(jsonResponse(refsSnapshot(4, emptyHead(one.id))))
    await expect(stale).rejects.toThrow()
    expect(wrapper.model.bucketRefs.branches).toEqual([emptyHead(two.id)])
  })

  it.each(['old error', 'old success'])('ignores a stale refs read after a saved push (%s)', async scenario => {
    const selected = bucket('late-response')
    const slow = deferred()
    const listRefs = vi.fn((head, since) => {
      if (!since) return jsonResponse(refsSnapshot(7, head))
      if (listRefs.mock.calls.length === 2) return slow.promise
      return scenario === 'old error'
        ? jsonResponse(refsSnapshot(8, { ...head, revision: 4, commit_id: 'commit-4', root: candidateCID }))
        : jsonResponse({ message: 'temporarily unavailable' }, 503)
    })
    installAccountGateway({
      restored: true, buckets: [selected], heads: { [selected.id]: populatedHead(selected.id) }, listRefs
    })
    wrapper = mount(MaltApp, { attachTo: document.body })
    await flushPromises()
    await openBucket(wrapper, selected.id)
    const { read, signal } = gatewayState.headObserver
    const prior = scenario === 'old success' ? read(signal) : null
    if (prior) await vi.waitFor(() => expect(listRefs).toHaveBeenCalledTimes(2))
    dispatchFileDrop({ types: ['Files'], items: [], files: [new File(['hello'], 'new.txt')] })
    if (prior) {
      await vi.waitFor(() => expect(wrapper.text()).toContain('Could not refresh branches'))
      slow.resolve(jsonResponse({ revision: 7, unchanged: true }))
      await prior
      expect(wrapper.text()).toContain('Could not refresh branches')
    } else {
      await vi.waitFor(() => expect(listRefs).toHaveBeenCalledTimes(2))
      await read(signal)
      slow.resolve(jsonResponse({ message: 'late failure' }, 503))
      await flushPromises()
      expect(wrapper.text()).not.toContain('Could not refresh branches')
    }
    expect(gatewayState.pushCalls).toHaveLength(1)
  })

  it.each(['fast_forward', 'merged', 'branched'])('refreshes refs after %s without replaying a saved push on failure', async status => {
    const selected = bucket('after-push')
    const listRefs = vi.fn((head, since) => since
      ? jsonResponse({ message: 'temporarily unavailable' }, 503)
      : jsonResponse(refsSnapshot(7, head)))
    installAccountGateway({
      restored: true, buckets: [selected], heads: { [selected.id]: populatedHead(selected.id) }, listRefs
    })
    wrapper = mount(MaltApp, { attachTo: document.body })
    await flushPromises()
    await openBucket(wrapper, selected.id)
    gatewayState.pushStatus = status
    dispatchFileDrop({ types: ['Files'], items: [], files: [new File(['hello'], 'new.txt')] })
    await vi.waitFor(() => expect(wrapper.text()).toContain('Could not refresh branches'))
    expect(listRefs.mock.calls.map(([, since]) => since)).toEqual([0, 7])
    expect(wrapper.text()).not.toContain('Retry push')
    expect(gatewayState.pushCalls).toHaveLength(1)
  })

  it.each(['aborted', 'completed'])('keeps an edit on its captured base when a background preload is %s', async result => {
    const { original, next, observer } = await mountedWorkspace()
    await vi.waitFor(() => expect(gatewayState.writerSessionPreloads).toHaveLength(1))
    const gate = gatewayState.writerSessionGate = deferred()
    await observer.onHead(next)
    await vi.waitFor(() => expect(gatewayState.writerSessionPreloads).toHaveLength(2))
    gatewayState.pushStatus = 'branched'
    dispatchFileDrop({ types: ['Files'], items: [], files: [new File(['hello'], 'mine.txt')] })
    await vi.waitFor(() => expect(gatewayState.writerSessionPreloads[1].signal.aborted).toBe(true))
    await flushPromises()
    expect(gatewayState.materializeCalls).toHaveLength(0)
    gatewayState.writerSessionGate = null
    if (result === 'aborted') gate.reject(new DOMException('Aborted', 'AbortError'))
    else gate.resolve()
    await vi.waitFor(() => expect(gatewayState.pushCalls).toHaveLength(1))
    expect(gatewayState.pushCalls[0]).toMatchObject({ baseRoot: original.root, baseRevision: original.revision })
  })

  it('pauses automatic selection until the native file picker is cancelled', async () => {
    const { original, next, observer, state } = await mountedWorkspace()
    const input = wrapper.get('input[type="file"]')
    const click = vi.spyOn(input.element, 'click').mockImplementation(() => {})
    try {
      await buttonByText(wrapper, 'Upload files').trigger('click')
      await observer.onHead(next)
      await flushPromises()
      expect(state.root).toBe(original.root)
      await input.trigger('cancel')
      await vi.waitFor(() => expect(state.root).toBe(next.root))
    } finally {
      click.mockRestore()
    }
  })

  it('drops a late verification if a different revision is already selected', async () => {
    const { original, next, observer, state } = await mountedWorkspace()
    const gate = deferred()
    gatewayState.verificationGate = ({expectedRoot}) => expectedRoot === next.root ? gate.promise : null
    await observer.onHead(next)
    await flushPromises()
    const newest = { ...original, revision: 5, commit_id: 'commit-5' }
    await observer.onHead(newest)
    await flushPromises()
    gate.resolve()
    await flushPromises()
    expect(state.root).toBe(original.root)
    expect(state.localHead.revision).toBe(5)
  })

  beforeEach(() => {
    window.localStorage.clear()
    window.sessionStorage.clear()
    window.history.replaceState(null, '', '/buckets')
    gatewayState.verifyCommit = null
    gatewayState.competingHead = null
    gatewayState.directoryEntries = []
    gatewayState.directoryReads = []
    gatewayState.directoryGate = null
    gatewayState.requestStarts = []
    gatewayState.routeReads = []
    gatewayState.routeReadGate = null
    gatewayState.routeTypeGate = null
    gatewayState.verificationGate = null
    gatewayState.verificationStarts = []
    gatewayState.contentReads = []
    gatewayState.files = {}
    gatewayState.contentGate = null
    gatewayState.statReads = []
    gatewayState.statGate = null
    gatewayState.statError = null
    gatewayState.folderCalls = []
    gatewayState.deleteCalls = []
    gatewayState.uploadCalls = []
    gatewayState.payloadUploadGate = null
    gatewayState.materializeCalls = []
    gatewayState.uploadResult = null
    gatewayState.pushCalls = []
    gatewayState.pushResult = null
    gatewayState.candidateRoot = candidateCID
    gatewayState.pushStatus = 'fast_forward'
		gatewayState.writerSessionGate = null
    gatewayState.writerOperation = 0
    gatewayState.writerSessionPreloads = []
    loadBrowserVerifier.mockClear()
    releaseBrowserVerifier.mockClear()
    assertCurrentConsoleRelease.mockReset()
    assertCurrentConsoleRelease.mockResolvedValue()
    createBrowserMaltWriter.mockClear()
    writerState.readyGates = { kzg: null, ipa: null }
    writerState.runtimes = []
		writerSnapshotState.available = false
		writerSnapshotState.reads = []
		writerSnapshotState.writes = []
		writerSnapshotState.removes = []
		writerSnapshotState.readResult = null
		writerSnapshotState.readGate = null
		writerSnapshotState.restoreGate = null
		writerSnapshotState.restoreCandidate = null
    writerSnapshotState.restoreCalls = []
    writerSnapshotState.snapshotCalls = []
		writerSnapshotState.nextSecret = new Uint8Array(32).fill(11)
  })

  afterEach(() => {
    wrapper?.unmount()
    wrapper = undefined
    vi.unstubAllGlobals()
  })

  it('overlaps direct Bucket discovery but waits for the matching account before opening', async () => {
    const selected = bucket('parallel', 'owner')
    const profileGate = deferred()
    const requests = installAccountGateway({ restored: true, buckets: [selected], profileGate })
    window.history.replaceState({}, '', '/' + selected.id)
    wrapper = mount(MaltApp, { attachTo: document.body })
    await flushPromises()
    expect(requests.map(({ url }) => url.pathname)).toEqual(expect.arrayContaining([
      '/api/v1/me', '/api/v1/buckets', '/api/v1/profile'
    ]))
    expect(requests.some(({ url }) => url.pathname.includes(selected.id))).toBe(false)
    profileGate.resolve()
    await flushPromises()
    expect(requests.some(({ url }) => url.pathname.includes(selected.id))).toBe(true)
    expect(requests.filter(({ url }) => url.pathname === '/api/v1/me')).toHaveLength(1)
  })

  it('only launches an encrypted Bucket in the extension and never opens its workspace', async () => {
    const selected = { ...bucket('encrypted', 'owner'), encryption: 'e2ee' }
    installAccountGateway({ restored: true, buckets: [selected] })
    const messages = []
    let respond
    vi.stubGlobal('chrome', {runtime:{connect:() => ({
      onMessage:{addListener: fn => { respond = fn }}, onDisconnect:{addListener(){}},
      disconnect(){}, postMessage(message) { messages.push(message); respond({id:message.id,result:true}) }
    })}})
    window.history.replaceState({}, '', '/' + selected.id)
    wrapper = mount(MaltApp, { attachTo: document.body })
    await flushPromises()
    expect(messages).toEqual([])
    expect(bucketCard(wrapper,selected.id).text()).toContain('Open in MALT Extension')
    await openBucket(wrapper, selected.id)
    expect(messages).toEqual([expect.objectContaining({
      method:'openEncrypted', params:{gateway:expect.any(String),bucketId:selected.id,
        tenantId:identity.tenant_id, principalId:identity.principal_id}
    })])
    expect(gatewayState.directoryReads).toEqual([])
    expect(gatewayState.writerSessionPreloads).toEqual([])
    expect(wrapper.find('.malt-app__main').exists()).toBe(false)
  })

  it('browses and previews rooted content with typed evidence only', async () => {
    gatewayState.directoryEntries = ['ready.txt']
    const selected = { ...bucket('rooted-content'), layout: 'rooted-v1' }
    const selectedRoot = CID.createV1(0x300102, Digest.create(0, Uint8Array.from([1, 48, ...Array(48).fill(7)]))).toString()
    installAccountGateway({ restored: true, buckets: [selected], heads: { [selected.id]: { ...populatedHead(selected.id), root: selectedRoot } } })
    wrapper = mount(MaltApp, { attachTo: document.body })
    await flushPromises()
    await openBucket(wrapper, selected.id)
    await vi.waitFor(() => expect(gatewayState.verificationStarts.some((r) => r.path === '')).toBe(true))
    expect(wrapper.text()).not.toContain('did not include ProofList')
    await buttonByText(wrapper, 'ready.txt').trigger('click')
    await vi.waitFor(() => expect(gatewayState.verificationStarts.some((r) => r.path === 'ready.txt')).toBe(true))
    await vi.waitFor(() => expect(wrapper.text()).toContain('test file'))
    await vi.waitFor(() => expect(gatewayState.writerSessionPreloads).toHaveLength(1))
  })

  it('preserves sign-in drafts when passive account discovery finishes signed out', async () => {
    const profileGate = deferred()
    installAccountGateway({ profileGate })

    wrapper = mount(MaltApp, { attachTo: document.body })
    await wrapper.settle()
    expect(wrapper.find('.malt-app__auth-form').exists()).toBe(false)
    await buttonByText(wrapper, 'Continue to sign in').trigger('click')

    const username = wrapper.get('input[autocomplete="username"]')
    const password = wrapper.get('input[autocomplete="current-password"]')
    await username.setValue('typed-while-checking')
    await password.setValue('typed-password')

    profileGate.resolve()
    await flushPromises()

    expect(username.element.value).toBe('typed-while-checking')
    expect(password.element.value).toBe('typed-password')
    expect(username.attributes('disabled')).toBeUndefined()
    expect(password.attributes('disabled')).toBeUndefined()
  })

  it('keeps sign-in interactive while passive account discovery is pending and ignores its stale result', async () => {
    const profileGate = deferred()
    const requests = installAccountGateway({ profileGate })

    wrapper = mount(MaltApp, { attachTo: document.body })
    await wrapper.settle()
    expect(wrapper.find('.malt-app__auth-form').exists()).toBe(false)
    await buttonByText(wrapper, 'Continue to sign in').trigger('click')

    const username = wrapper.get('input[autocomplete="username"]')
    const password = wrapper.get('input[autocomplete="current-password"]')
    const submit = wrapper.get('.malt-app__auth-form button[type="submit"]')
    expect(username.attributes('disabled')).toBeUndefined()
    expect(password.attributes('disabled')).toBeUndefined()
    expect(submit.attributes('disabled')).toBeUndefined()

    const setupState = wrapper.model
    setupState.loginInput = 'bernard'
    setupState.passwordInput = accountPassword
    await setupState.submitAccountLogin()
    await flushPromises()

    expect(wrapper.text()).toContain('Bernard')
    expect(wrapper.text()).toContain('Your Buckets')
    profileGate.resolve()
    await flushPromises()

    expect(wrapper.text()).toContain('Bernard')
    expect(wrapper.find('.malt-app__auth-form').exists()).toBe(false)
    expect(
      requests.filter(({ url }) => url.pathname === '/api/v1/auth/login')
    ).toHaveLength(1)
  })

  it('preserves the error when a login fails during passive discovery', async () => {
    const profileGate = deferred()
    installAccountGateway({
      profileGate,
      failLogin: true
    })

    wrapper = mount(MaltApp, { attachTo: document.body })
    await wrapper.settle()
    expect(wrapper.find('.malt-app__auth-form').exists()).toBe(false)
    await buttonByText(wrapper, 'Continue to sign in').trigger('click')
    await wrapper.get('input[autocomplete="username"]').setValue('bernard')
    await wrapper.get('input[autocomplete="current-password"]').setValue('wrong-password')
    await wrapper.get('.malt-app__auth-form').trigger('submit')
    await flushPromises()

    expect(wrapper.text()).toContain('invalid credentials')

    profileGate.resolve()
    await flushPromises()
    expect(wrapper.text()).toContain('invalid credentials')
  })

  it('preserves the error when registration fails during passive discovery', async () => {
    const profileGate = deferred()
    installAccountGateway({
      profileGate,
      failRegistration: true
    })

    wrapper = mount(MaltApp, { attachTo: document.body })
    await wrapper.settle()
    expect(wrapper.find('.malt-app__auth-form').exists()).toBe(false)
    await buttonByText(wrapper, 'Continue to sign in').trigger('click')
    await buttonByText(wrapper, 'Register').trigger('click')
    await wrapper.get('input[type="email"]').setValue('new@example.com')
    await wrapper.get('input[autocomplete="username"]').setValue('new-user')
    await wrapper.get('input[autocomplete="new-password"]').setValue('registration-password')
    await wrapper.get('.malt-app__auth-form').trigger('submit')
    await flushPromises()

    expect(wrapper.text()).toContain('registration unavailable')

    profileGate.resolve()
    await flushPromises()
    expect(wrapper.text()).toContain('registration unavailable')
  })

  it('preserves the error when passkey login fails during passive discovery', async () => {
    vi.stubGlobal('isSecureContext', true)
    vi.stubGlobal('PublicKeyCredential', class {})
    vi.stubGlobal('navigator', {
      credentials: {
        get: vi.fn(async () => {
          throw new Error('Passkey sign-in was cancelled')
        })
      }
    })
    const profileGate = deferred()
    installAccountGateway({
      profileGate
    })

    wrapper = mount(MaltApp, { attachTo: document.body })
    await wrapper.settle()
    expect(wrapper.find('.malt-app__auth-form').exists()).toBe(false)
    await buttonByText(wrapper, 'Continue to sign in').trigger('click')
    await buttonByText(wrapper, 'Sign in with a passkey').trigger('click')
    await flushPromises()

    expect(wrapper.text()).toContain('Passkey sign-in was cancelled')

    profileGate.resolve()
    await flushPromises()
    expect(wrapper.text()).toContain('Passkey sign-in was cancelled')
  })

  it('aborts pending authentication and prevents browser-state writes after unmount', async () => {
    const loginGate = deferred()
    const requests = installAccountGateway({ loginGate })

    wrapper = mount(MaltApp, { attachTo: document.body })
    await flushPromises()
    await wrapper.get('input[autocomplete="username"]').setValue('bernard')
    await wrapper.get('input[autocomplete="current-password"]').setValue(accountPassword)
    void wrapper.get('.malt-app__auth-form').trigger('submit')
    await wrapper.settle()

    const loginRequest = requests.find(({ url }) => url.pathname === '/api/v1/auth/login')
    expect(loginRequest).toBeDefined()
    expect(loginRequest.options.signal.aborted).toBe(false)

    wrapper.unmount()
    wrapper = undefined
    expect(loginRequest.options.signal.aborted).toBe(true)
    const historyState = structuredClone(window.history.state)
    const historyPath = window.location.href
    const storageValues = storedValues(window.localStorage)
    const replaceState = vi.spyOn(window.history, 'replaceState')
    const pushState = vi.spyOn(window.history, 'pushState')
    const setItem = vi.spyOn(Storage.prototype, 'setItem')
    try {
      loginGate.resolve()
      await flushPromises()

      expect(replaceState).not.toHaveBeenCalled()
      expect(pushState).not.toHaveBeenCalled()
      expect(setItem).not.toHaveBeenCalled()
      expect(window.history.state).toEqual(historyState)
      expect(window.location.href).toBe(historyPath)
      expect(storedValues(window.localStorage)).toEqual(storageValues)
    } finally {
      replaceState.mockRestore()
      pushState.mockRestore()
      setItem.mockRestore()
    }
  })

  it('shows loading through head discovery, directory reads and file previews without flashing empty', async () => {
    const selected = bucket('loading')
    const head = deferred(), directory = deferred(), file = deferred()
    gatewayState.directoryEntries = [{ name: 'notes.txt', type: 'file' }]
    gatewayState.directoryGate = () => directory.promise
    gatewayState.contentGate = () => file.promise
    installAccountGateway({ restored: true, buckets: [selected], heads: { [selected.id]: populatedHead(selected.id) },
      headGates: { [selected.id]: head } })
    wrapper = mount(MaltApp, { attachTo: document.body })
    await flushPromises()
    await openBucket(wrapper, selected.id)
    const loading = () => {
      expect(wrapper.get('.malt-app__file-list').text()).toContain('Loading files…')
      expect(wrapper.get('.malt-app__tree-empty').text()).toContain('Loading files…')
      expect(wrapper.text()).not.toMatch(/This (Bucket|folder) is empty|Empty Bucket|No files/)
    }
    await vi.waitFor(loading)
    head.resolve()
    await vi.waitFor(() => expect(gatewayState.directoryReads).toHaveLength(1))
    loading()
    directory.resolve()
    await vi.waitFor(() => expect(wrapper.text()).toContain('notes.txt'))
    await buttonByText(wrapper, 'notes.txt').trigger('click')
    await vi.waitFor(() => expect(wrapper.text()).toContain('Loading file…'))
    file.resolve()
    await vi.waitFor(() => expect(wrapper.text()).toContain('test file'))
    expect(wrapper.text()).not.toContain('Loading file…')
  })

  it('waits for the selected ArcSet before the first writable root read', async () => {
    const selected = { ...bucket('arcset-first'), layout: 'rooted-v1' }
    const gate = deferred()
    const fetchContent = vi.fn(() => ({ entries: [], bytes: new Uint8Array(), authentication: localBinding() }))
    preloadUnixFSWriterSession.mockImplementationOnce(async ({ writerSession, root, layout }) => {
      await gate.promise
      const candidate = candidateShape(root, [{ label: btoa('@payload'), target: { '/': emptyPayloadCID } }])
      Object.assign(writerSession, { root, layout, objects: new Map([[root, { candidate }]]) })
    })
    readDirectory.mockImplementationOnce(request => request.contentCache.load(request, fetchContent))
    installAccountGateway({ restored: true, buckets: [selected], heads: { [selected.id]: populatedHead(selected.id) } })
    wrapper = mount(MaltApp, { attachTo: document.body })
    await flushPromises()
    await openBucket(wrapper, selected.id)
    await vi.waitFor(() => expect(wrapper.get('.malt-app__file-list').text()).toContain('Loading files…'))
    expect(fetchContent).not.toHaveBeenCalled()
    gate.resolve()
    await vi.waitFor(() => expect(fetchContent).toHaveBeenCalledWith(expect.objectContaining({
      root: rootCID, path: '', payload: emptyPayloadCID, layout: 'rooted-v1'
    })))
    await vi.waitFor(() => expect(wrapper.text()).toContain('This folder is empty'))
  })

  async function proofWorkspace() {
    const selected = bucket('proof-workspace')
    gatewayState.directoryEntries = ['notes.md']
    installAccountGateway({ restored: true, buckets: [selected], heads: { [selected.id]: populatedHead(selected.id) } })
    wrapper = mount(MaltApp, { attachTo: document.body })
    await flushPromises()
    await openBucket(wrapper, selected.id)
    statPath.mockClear()
    verifyAuthenticatedStat.mockClear()
  }

  function localBinding(path = '') {
    return { source: 'Writer ArcSet', root: rootCID, path, target: rootCID, payload: rootCID }
  }

  function gatewayStat() {
    const node = { request: { root: rootCID }, result: { resolved: rootCID } }
    return { key: rootCID, payload: rootCID, authentication: { node } }
  }

  it('opens the row Proof action and reuses an existing Gateway proof', async () => {
    await proofWorkspace()
    await wrapper.get('.malt-app__more').trigger('click')
    await buttonByText(wrapper.get('.malt-app__menu'), 'Proof').trigger('click')
    await vi.waitFor(() => expect(wrapper.get('.malt-app__proof-json').text()).toContain(rootCID))
    expect(wrapper.get('.proof-toggle').text()).toContain('Proof verified')
    expect(wrapper.get('.proof-toggle').attributes('aria-expanded')).toBe('true')
    expect(wrapper.get('.malt-app__proof-sidebar').text()).toContain('notes.md')
    expect(statPath).not.toHaveBeenCalled()
  })

  it('fetches and checks the ProofList on explicit row Proof without replacing local verification', async () => {
    await proofWorkspace()
    const binding = localBinding('notes.md')
    const read = readContentBlob.getMockImplementation()
    readContentBlob.mockImplementationOnce(async request => ({ ...await read(request), authentication: binding }))
    const gate = deferred()
    statPath.mockReturnValueOnce(gate.promise)
    await wrapper.get('.malt-app__more').trigger('click')
    await buttonByText(wrapper.get('.malt-app__menu'), 'Proof').trigger('click')
    await vi.waitFor(() => expect(wrapper.text()).toContain('Fetching and verifying'))
    expect(wrapper.get('.proof-toggle').text()).toContain('Writer verified')
    expect(wrapper.find('.malt-app__proof-json').exists()).toBe(false)
    expect(wrapper.text()).not.toContain('Download proof JSON')
    gate.resolve(gatewayStat())
    await vi.waitFor(() => expect(wrapper.text()).toContain('Download proof JSON'))
    expect(verifyAuthenticatedStat).toHaveBeenCalledWith(expect.objectContaining({ expectedRoot: rootCID, expectedPath: 'notes.md' }))
    expect(wrapper.model.proofView.authentication).toEqual(binding)
    expect(JSON.parse(wrapper.get('.malt-app__proof-json').text())).toEqual(gatewayStat().authentication)
    await wrapper.get('.proof-toggle').trigger('click')
    await wrapper.get('.malt-app__more').trigger('click')
    await buttonByText(wrapper.get('.malt-app__menu'), 'Proof').trigger('click')
    expect(wrapper.get('.malt-app__proof-json').text()).toContain(rootCID)
    const details = wrapper.get('#verification-panel dl').text()
    expect(details).toContain('Main revision3')
    expect(details).toContain('Root' + rootCID)
    expect(statPath).toHaveBeenCalledTimes(1)
  })

  it('keeps Writer reads local and allows retry after a mismatched payload or failed proof', async () => {
    await proofWorkspace()
    wrapper.model.proofView = { ...wrapper.model.proofView, authentication: localBinding() }
    await wrapper.get('.proof-toggle').trigger('click')
    expect(statPath).not.toHaveBeenCalled()
    statPath.mockResolvedValueOnce({ ...gatewayStat(), payload: candidateCID })
    await buttonByText(wrapper, 'Get ProofList').trigger('click')
    await vi.waitFor(() => expect(wrapper.text()).toContain('does not match'))
    expect(wrapper.model.proofView.verification.valid).toBe(true)
    expect(wrapper.find('.malt-app__proof-json').exists()).toBe(false)
    statPath.mockResolvedValueOnce(gatewayStat())
    verifyAuthenticatedStat.mockRejectedValueOnce(new Error('invalid path proof'))
    await buttonByText(wrapper, 'Retry ProofList').trigger('click')
    await vi.waitFor(() => expect(wrapper.text()).toContain('invalid path proof'))
    expect(wrapper.text()).not.toContain('Download proof JSON')
    statPath.mockResolvedValueOnce(gatewayStat())
    await buttonByText(wrapper, 'Retry ProofList').trigger('click')
    await vi.waitFor(() => expect(wrapper.text()).toContain('Download proof JSON'))
    expect(wrapper.text()).not.toContain('invalid path proof')
  })

  it('offers a portable proof in file preview without fetching it just to inspect the Writer', async () => {
    await proofWorkspace()
    const read = readContentBlob.getMockImplementation()
    readContentBlob.mockImplementationOnce(async request => ({ ...await read(request), authentication: localBinding('notes.md') }))
    await buttonByText(wrapper, 'notes.md').trigger('click')
    await vi.waitFor(() => expect(wrapper.get('.proof-toggle').text()).toContain('Writer verified'))
    await wrapper.get('.proof-toggle').trigger('click')
    expect(wrapper.get('[aria-label="File ProofList"]').text()).toContain('Local Writer')
    expect(statPath).not.toHaveBeenCalled()
    statPath.mockResolvedValueOnce(gatewayStat())
    await buttonByText(wrapper, 'Get ProofList').trigger('click')
    await vi.waitFor(() => expect(wrapper.get('.malt-app__proof-json').text()).toContain(rootCID))
    expect(statPath).toHaveBeenCalledTimes(1)
    expect(statPath.mock.calls[0][0]).toMatchObject({ root: rootCID, path: 'notes.md' })
  })

  it('ignores a late ProofList after the user selects another path', async () => {
    await proofWorkspace()
    wrapper.model.proofView = { ...wrapper.model.proofView, authentication: localBinding() }
    const gate = deferred()
    statPath.mockReturnValueOnce(gate.promise)
    const request = wrapper.model.requestGatewayProof()
    await vi.waitFor(() => expect(statPath).toHaveBeenCalledTimes(1))
    const next = { path: 'notes.md', authentication: localBinding('notes.md'), verification: { valid: true } }
    wrapper.model.proofView = next
    gate.resolve(gatewayStat())
    await request
    expect(wrapper.model.proofView).toBe(next)
    expect(verifyAuthenticatedStat).not.toHaveBeenCalled()
  })

  it('exports selected typed proof pairs locally without account data or a network handoff', async () => {
    const writable = bucket('proof-export')
    const requests = installAccountGateway({ restored: true, buckets: [writable], heads: { [writable.id]: populatedHead(writable.id) } })
    wrapper = mount(MaltApp, { attachTo: document.body })
    await flushPromises()
    await openBucket(wrapper, writable.id)
    const pair = { request: { profile: 'malt.authentication/5', root: rootCID, steps: [], operation: 'resolve' }, result: { profile: 'malt.authentication/5', resolved: rootCID } }
    wrapper.model.proofView = { verification: { valid: true }, authentication: { node: { ...pair, session: 'secret' }, account: 'private' } }
    await wrapper.settle()
    let saved
    const create = vi.spyOn(URL, 'createObjectURL').mockImplementation(blob => { saved = blob; return 'blob:local-proof' })
    const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {})
    try {
      const before = requests.length
      await buttonByText(wrapper, 'Download proof JSON').trigger('click')
      expect(JSON.parse(await saved.text())).toEqual({ node: pair })
      expect(requests).toHaveLength(before)
      expect(window.sessionStorage.length).toBe(0)
    } finally { create.mockRestore(); click.mockRestore() }
  })

  it('warms the single portable verifier on every page without delaying account access or Bucket selection', async () => {
    const verifierGate = deferred()
    loadBrowserVerifier.mockReturnValueOnce(verifierGate.promise)
    const writable = bucket('default-bucket')
    const requests = installAccountGateway({
      restored: true,
      buckets: [writable],
      heads: { [writable.id]: populatedHead(writable.id) }
    })
    gatewayState.directoryEntries = ['kzg-ready-before-portable.txt']

    wrapper = mount(MaltApp, { attachTo: document.body })
    await flushPromises()

    expect(wrapper.text()).toContain('Bernard')
    expect(wrapper.text()).toContain('Your Buckets')
    expect(loadBrowserVerifier).toHaveBeenCalledWith({
      wasmURL: '/verifier/malt-verifier.wasm',
      beforeWorkerStart: expect.any(Function),
      lease: expect.any(Object)
    })
    expect(loadBrowserVerifier).toHaveBeenCalledTimes(1)

    await openBucket(wrapper, writable.id)
    expect(loadBrowserVerifier).toHaveBeenCalledTimes(1)
    expect(wrapper.text()).toContain('kzg-ready-before-portable.txt')
    expect(buttonByText(wrapper, 'kzg-ready-before-portable.txt').attributes('disabled'))
      .toBeDefined()
    expect(wrapper.get('.malt-app__path-activity.is-verification').attributes('title'))
      .toContain('Verifying the current path locally')

    verifierGate.resolve({})
    await flushPromises()

    expect(loadBrowserVerifier).toHaveBeenCalledTimes(1)
    expect(wrapper.text()).toContain('proof + payload valid')
    expect(buttonByText(wrapper, 'kzg-ready-before-portable.txt').attributes('disabled'))
      .toBeUndefined()
    expect(wrapper.find('.malt-app__path-activity.is-verification').exists()).toBe(false)
    expect(gatewayState.directoryReads).toHaveLength(1)
    expect(gatewayState.directoryReads[0]).toMatchObject({
      bucketID: writable.id,
      root: rootCID
    })
    expect(gatewayState.directoryReads[0].apiKey).toBe('')
    for (const { options } of requests) {
      expect(options.credentials).toBe('include')
    }
    expect(storedValues(window.localStorage).join('\n')).not.toContain('session')
    expect(storedValues(window.sessionStorage).join('\n')).not.toContain('session')
  })

  it('keeps restored sessions interactive and waits for explicit Bucket selection while warming the verifier', async () => {
    const verifierGate = deferred()
    loadBrowserVerifier.mockReturnValueOnce(verifierGate.promise)
    const writable = bucket('remembered-verifier-bucket')
    window.localStorage.setItem(
      `malt-app-profile:${identity.tenant_id}/${identity.principal_id}`,
      JSON.stringify({ bucketID: writable.id })
    )
    const requests = installAccountGateway({
      restored: true,
      buckets: [writable],
      heads: { [writable.id]: populatedHead(writable.id) }
    })
    gatewayState.directoryEntries = ['pending-proof.txt']

    wrapper = mount(MaltApp, { attachTo: document.body })
    await flushPromises()
    expect(wrapper.text()).toContain('Bernard')
    expect(wrapper.text()).toContain('Your Buckets')
    expect(wrapper.text()).not.toContain('pending-proof.txt')
    expect(
      requests.filter(
        ({ url }) => url.pathname === `/api/v1/buckets/${writable.id}/branches`
      )
    ).toHaveLength(0)
    expect(gatewayState.directoryReads).toHaveLength(0)
    expect(loadBrowserVerifier).toHaveBeenCalledTimes(1)
    expect(buttonByText(wrapper, 'Buckets').attributes('disabled')).toBeUndefined()
    const accountMenu = wrapper.get('button[aria-label="Account menu"]')
    expect(accountMenu.attributes('disabled')).toBeUndefined()

    await accountMenu.trigger('click')
    expect(wrapper.text()).toContain('Sign out')
    expect(buttonByText(wrapper, 'Profile').attributes('disabled')).toBeUndefined()
    expect(buttonByText(wrapper, 'Sign out').attributes('disabled')).toBeUndefined()
    await accountMenu.trigger('click')

    void bucketCard(wrapper, writable.id).trigger('click')
    await new Promise((resolve) => setTimeout(resolve, 0))
    await wrapper.settle()

    expect(
      requests.filter(
        ({ url }) => url.pathname === `/api/v1/buckets/${writable.id}/branches`
      )
    ).toHaveLength(1)
    expect(gatewayState.directoryReads).toHaveLength(1)
    expect(loadBrowserVerifier).toHaveBeenCalledTimes(1)
    expect(wrapper.text()).toContain('pending-proof.txt')
    expect(wrapper.text()).toContain('verifying locally')
    expect(buttonByText(wrapper, 'pending-proof.txt').attributes('disabled')).toBeDefined()

    verifierGate.resolve({})
    await flushPromises()

    expect(buttonByText(wrapper, 'pending-proof.txt').attributes('disabled')).toBeUndefined()
    expect(loadBrowserVerifier).toHaveBeenCalledTimes(1)
  })

  it('invalidates an explicitly selected Bucket whose head request finishes after unmount', async () => {
    const writable = bucket('unmount-head-bucket')
    const headGate = deferred()
    window.localStorage.setItem(
      `malt-app-profile:${identity.tenant_id}/${identity.principal_id}`,
      JSON.stringify({ bucketID: writable.id })
    )
    const requests = installAccountGateway({
      restored: true,
      buckets: [writable],
      heads: { [writable.id]: populatedHead(writable.id) },
      headGates: { [writable.id]: headGate }
    })

    wrapper = mount(MaltApp, { attachTo: document.body })
    await flushPromises()
    void bucketCard(wrapper, writable.id).trigger('click')
    await new Promise((resolve) => setTimeout(resolve, 0))
    const headRequest = requests.find(
      ({ url }) => url.pathname === `/api/v1/buckets/${writable.id}/branches`
    )
    expect(headRequest).toBeDefined()
    expect(headRequest.options.signal.aborted).toBe(false)
    const setupState = wrapper.model

    wrapper.unmount()
    wrapper = undefined
    expect(headRequest.options.signal.aborted).toBe(true)
    expect(setupState.bucketID).toBe('')
    expect(setupState.root).toBe('')
    expect(setupState.activeProfile).toBe('')
    const historyState = structuredClone(window.history.state)
    const historyPath = window.location.href
    const storageValues = storedValues(window.localStorage)
    const replaceState = vi.spyOn(window.history, 'replaceState')
    const pushState = vi.spyOn(window.history, 'pushState')
    const setItem = vi.spyOn(Storage.prototype, 'setItem')
    try {
      headGate.resolve()
      await flushPromises()

      expect(replaceState).not.toHaveBeenCalled()
      expect(pushState).not.toHaveBeenCalled()
      expect(setItem).not.toHaveBeenCalled()
      expect(window.history.state).toEqual(historyState)
      expect(window.location.href).toBe(historyPath)
      expect(storedValues(window.localStorage)).toEqual(storageValues)
      expect(setupState.bucketID).toBe('')
      expect(setupState.root).toBe('')
    } finally {
      replaceState.mockRestore()
      pushState.mockRestore()
      setItem.mockRestore()
    }
  })

  it('aborts pending local verification and prevents browser-state writes after unmount', async () => {
    const writable = bucket('unmount-verifier-bucket')
    window.localStorage.setItem(
      `malt-app-profile:${identity.tenant_id}/${identity.principal_id}`,
      JSON.stringify({ bucketID: writable.id })
    )
    installAccountGateway({
      restored: true,
      buckets: [writable],
      heads: { [writable.id]: populatedHead(writable.id) }
    })
    gatewayState.directoryEntries = ['pending-after-unmount.txt']
    const verificationGate = deferred()
    let verificationSignal
    gatewayState.verificationGate = async ({ signal }) => {
      verificationSignal = signal
      await verificationGate.promise
    }

    wrapper = mount(MaltApp, { attachTo: document.body })
    await flushPromises()
    void bucketCard(wrapper, writable.id).trigger('click')
    await new Promise((resolve) => setTimeout(resolve, 0))
    await wrapper.settle()

    expect(verificationSignal).toBeDefined()
    expect(verificationSignal.aborted).toBe(false)
    const historyState = structuredClone(window.history.state)
    const historyPath = window.location.href
    const storageValues = storedValues(window.localStorage)

    wrapper.unmount()
    wrapper = undefined
    expect(verificationSignal.aborted).toBe(true)
    const replaceState = vi.spyOn(window.history, 'replaceState')
    const pushState = vi.spyOn(window.history, 'pushState')
    const setItem = vi.spyOn(Storage.prototype, 'setItem')
    try {
      verificationGate.resolve()
      await flushPromises()

      expect(replaceState).not.toHaveBeenCalled()
      expect(pushState).not.toHaveBeenCalled()
      expect(setItem).not.toHaveBeenCalled()
      expect(window.history.state).toEqual(historyState)
      expect(window.location.href).toBe(historyPath)
      expect(storedValues(window.localStorage)).toEqual(storageValues)
    } finally {
      replaceState.mockRestore()
      pushState.mockRestore()
      setItem.mockRestore()
    }
  })

  it('checks the active release only after a writable Bucket has rendered', async () => {
    const releaseGate = deferred()
    assertCurrentConsoleRelease.mockReturnValueOnce(releaseGate.promise)
    const writable = bucket('idle-release-check')
    installAccountGateway({
      buckets: [writable],
      heads: { [writable.id]: populatedHead(writable.id) }
    })

    wrapper = mount(MaltApp, { attachTo: document.body })
    await wrapper.settle()

    expect(assertCurrentConsoleRelease).not.toHaveBeenCalled()
    expect(createBrowserMaltWriter).not.toHaveBeenCalled()

    await signIn(wrapper)
    await openBucket(wrapper, writable.id)
    await vi.waitFor(() => expect(assertCurrentConsoleRelease).toHaveBeenCalledOnce())
    expect(createBrowserMaltWriter).not.toHaveBeenCalled()

    releaseGate.resolve()
    await flushPromises()

    expect(createBrowserMaltWriter).toHaveBeenCalledOnce()
  })

  it('rechecks the active release after browser writer initialization fails', async () => {
    createBrowserMaltWriter.mockRejectedValueOnce(
      new Error('simulated browser writer initialization failure')
    )
    const writable = bucket('idle-writer-failure')
    installAccountGateway({
      buckets: [writable],
      heads: { [writable.id]: populatedHead(writable.id) }
    })

    wrapper = mount(MaltApp, { attachTo: document.body })
    await signIn(wrapper)
    await openBucket(wrapper, writable.id)

    await vi.waitFor(() => expect(createBrowserMaltWriter).toHaveBeenCalledOnce())
    await vi.waitFor(() => expect(assertCurrentConsoleRelease).toHaveBeenCalledTimes(2))
  })

  it.each(['kzg', 'ipa'])(
    'rechecks the active release when the %s browser writer Worker fails to load',
    async (backend) => {
      let reportStatus
      createBrowserMaltWriter.mockImplementationOnce(async ({ onStatus }) => {
        reportStatus = onStatus
        return {
          closeAuthentication: vi.fn(async () => {}),
          terminate: vi.fn()
        }
      })
      const writable = bucket(`idle-${backend}-asset-failure`)
      installAccountGateway({
        buckets: [writable],
        heads: { [writable.id]: populatedHead(writable.id) }
      })

      wrapper = mount(MaltApp, { attachTo: document.body })
      await signIn(wrapper)
      await openBucket(wrapper, writable.id)

      await vi.waitFor(() => expect(createBrowserMaltWriter).toHaveBeenCalledOnce())
      const releaseChecksBeforeFailure = assertCurrentConsoleRelease.mock.calls.length
      reportStatus({
        backend,
        state: 'failed',
        error: `simulated ${backend} Worker asset failure`
      })
      await flushPromises()

      expect(assertCurrentConsoleRelease).toHaveBeenCalledTimes(releaseChecksBeforeFailure + 1)
    }
  )
  it.each([
    ['KZG', 'kzg', 0x300102, 48],
    ['IPA', 'ipa', 0x300102, 32]
  ])(
    'starts the selected %s writer after render while CAS ingress stays independent',
    async (label, backend, codec, size) => {
      const writerGate = deferred()
      writerState.readyGates[backend] = writerGate
      const writable = bucket(`${backend}-writer-warmup`)
      const selectedRoot = typedRoot(codec, size, 1)
      gatewayState.candidateRoot = typedRoot(codec, size, 2)
      installAccountGateway({
        buckets: [writable],
        heads: {
          [writable.id]: { ...populatedHead(writable.id), root: selectedRoot }
        }
      })

      wrapper = mount(MaltApp, { attachTo: document.body })
      await signIn(wrapper)
      await openBucket(wrapper, writable.id)

      await vi.waitFor(() => expect(writerState.runtimes).toHaveLength(1))
      expect(writerState.runtimes[0].whenReady).toHaveBeenCalledWith(backend)
      expect(wrapper.text()).not.toContain(`Preparing ${label} writer…`)

      dispatchFileDrop({
        types: ['Files'],
        dropEffect: '',
        items: [],
        files: [new File(['hello'], `${backend}.txt`, { type: 'text/plain' })]
      })
      await wrapper.settle()
      await new Promise((resolve) => setTimeout(resolve, 0))

      await vi.waitFor(() => expect(gatewayState.uploadCalls).toHaveLength(1))
      expect(gatewayState.materializeCalls).toHaveLength(0)
		writerState.runtimes[0].reportStatus({
			backend,
			state: 'loading',
			phase: 'fetching-wasm'
		})
		await wrapper.settle()
		expect(wrapper.text()).toContain(`Fetching the ${label} writer WASM…`)
		expect(wrapper.text()).not.toContain(`Preparing ${label} writer…`)

		writerState.runtimes[0].reportStatus({
			backend,
			state: 'loading',
			phase: 'compiling-wasm'
		})
		await wrapper.settle()
		expect(wrapper.text()).toContain(`Compiling the ${label} writer WASM…`)

		writerState.runtimes[0].reportStatus({
			backend,
			state: 'loading',
			phase: 'starting-worker'
		})
		await wrapper.settle()
		expect(wrapper.text()).toContain(`Starting the ${label} writer Worker…`)

		writerState.runtimes[0].reportStatus({
			backend,
			state: 'loading',
			phase: 'initializing-scheme'
		})
		await wrapper.settle()
		expect(wrapper.text()).toContain(`Initializing ${label} commitment parameters…`)
      expect(wrapper.text()).not.toContain('Uploading')

      writerGate.resolve()
      await flushPromises()

      expect(gatewayState.uploadCalls).toHaveLength(1)
      expect(gatewayState.materializeCalls[0].root).toBe(selectedRoot)
      expect(wrapper.text()).not.toContain(`Preparing ${label} writer…`)
    }
  )

	it('renders and verifies the current path before idle writer replay starts', async () => {
		let runIdle
		vi.stubGlobal('requestIdleCallback', vi.fn((callback) => {
			runIdle = callback
			return 1
		}))
		vi.stubGlobal('cancelIdleCallback', vi.fn())
		const writable = bucket('render-before-writer-replay')
		installAccountGateway({
			restored: true,
			buckets: [writable],
			heads: { [writable.id]: populatedHead(writable.id) }
		})

		wrapper = mount(MaltApp, { attachTo: document.body })
		await flushPromises()
		await openBucket(wrapper, writable.id)
		await vi.waitFor(() => expect(runIdle).toBeTypeOf('function'))

		expect(wrapper.text()).toContain('No entries')
		expect(wrapper.text()).not.toContain('Recomputing current root commitments locally…')
		expect(writerState.runtimes).toHaveLength(0)
		expect(gatewayState.writerSessionPreloads).toHaveLength(0)

		runIdle()
		await vi.waitFor(() => expect(gatewayState.writerSessionPreloads).toHaveLength(1))
	})

	it('retains the verified writer session when only the commit changes', async () => {
		const writable = bucket('same-root-new-head')
		const heads = { [writable.id]: populatedHead(writable.id) }
		installAccountGateway({ restored: true, buckets: [writable], heads })

		wrapper = mount(MaltApp, { attachTo: document.body })
		await flushPromises()
		await openBucket(wrapper, writable.id)
		await vi.waitFor(() => expect(gatewayState.writerSessionPreloads).toHaveLength(1))

		const firstSession = gatewayState.writerSessionPreloads[0].writerSession
		heads[writable.id] = {
			...heads[writable.id],
			revision: 4,
			commit_id: 'commit-4'
		}
		await buttonByText(wrapper, 'Refresh files').trigger('click')

		await vi.waitFor(() => expect(wrapper.model.localHead.revision).toBe(4))
		expect(writerState.runtimes[0].closeAuthentication).not.toHaveBeenCalled()
		expect(gatewayState.writerSessionPreloads).toHaveLength(1)
		expect(gatewayState.writerSessionPreloads[0].writerSession).toBe(firstSession)
	})

	it('keeps candidate warmup out of navigation loading without locking verified file actions', async () => {
		const writable = bucket('path-update-view-spinner')
		gatewayState.directoryEntries = ['ready.txt']
		gatewayState.writerSessionGate = deferred()
		installAccountGateway({
			restored: true,
			buckets: [writable],
			heads: { [writable.id]: populatedHead(writable.id) }
		})

		wrapper = mount(MaltApp, { attachTo: document.body })
		await flushPromises()
		await openBucket(wrapper, writable.id)
		await vi.waitFor(() => expect(gatewayState.writerSessionPreloads).toHaveLength(1))
		await wrapper.settle()

		expect(wrapper.find('.malt-app__path-activity').exists()).toBe(false)
		expect(wrapper.text()).not.toContain('Fetching current root state')
		expect(buttonByText(wrapper, 'ready.txt').attributes('disabled')).toBeUndefined()

		gatewayState.writerSessionGate.resolve()
		await flushPromises()

		expect(wrapper.find('.malt-app__path-activity').exists()).toBe(false)
		expect(buttonByText(wrapper, 'ready.txt').attributes('disabled')).toBeUndefined()
	})

	it('restores a bound authenticated Writer snapshot without candidate imports or file-action locking', async () => {
		const writable = bucket('authenticated-writer-snapshot')
		const selectedRoot = populatedHead(writable.id).root
		gatewayState.directoryEntries = ['ready.txt']
		writerSnapshotState.available = true
		writerSnapshotState.restoreGate = deferred()
		writerSnapshotState.restoreCandidate = candidateShape(selectedRoot)
		writerSnapshotState.readResult = {
			snapshot: JSON.stringify({
				profile: 'malt.console.authentication-snapshot/0',
				root: selectedRoot
			}),
			secret: new Uint8Array(32).fill(12)
		}
		installAccountGateway({
			restored: true,
			buckets: [writable],
			heads: { [writable.id]: populatedHead(writable.id) }
		})

		wrapper = mount(MaltApp, { attachTo: document.body })
		await flushPromises()
		await openBucket(wrapper, writable.id)
		await vi.waitFor(() => expect(writerSnapshotState.restoreCalls).toHaveLength(1))
		await wrapper.settle()

		expect(writerSnapshotState.reads).toHaveLength(1)
		expect(writerSnapshotState.reads[0]).toMatchObject({
			bucketID: writable.id,
			root: selectedRoot,
			backend: 'kzg',
			layout: writable.layout || 'flat-v1'
		})
		expect(gatewayState.writerSessionPreloads).toHaveLength(0)
		expect(wrapper.find('.malt-app__path-activity').exists()).toBe(false)
		expect(buttonByText(wrapper, 'ready.txt').attributes('disabled')).toBeUndefined()

		writerSnapshotState.restoreGate.resolve()
		await flushPromises()

		expect(gatewayState.writerSessionPreloads).toHaveLength(0)
		expect(wrapper.find('.malt-app__path-activity').exists()).toBe(false)
		expect(buttonByText(wrapper, 'ready.txt').attributes('disabled')).toBeUndefined()
	})

	it('deletes a rejected authenticated snapshot and falls back to full candidate imports', async () => {
		const writable = bucket('rejected-writer-snapshot')
		const selectedRoot = populatedHead(writable.id).root
		writerSnapshotState.available = true
		writerSnapshotState.restoreCandidate = null
    writerSnapshotState.restoreCalls = []
    writerSnapshotState.snapshotCalls = []
		writerSnapshotState.readResult = {
			snapshot: JSON.stringify({
				profile: 'malt.console.authentication-snapshot/0',
				root: selectedRoot
			}),
			secret: new Uint8Array(32).fill(13)
		}
		installAccountGateway({
			restored: true,
			buckets: [writable],
			heads: { [writable.id]: populatedHead(writable.id) }
		})

		wrapper = mount(MaltApp, { attachTo: document.body })
		await flushPromises()
		await openBucket(wrapper, writable.id)
		await vi.waitFor(() => expect(gatewayState.writerSessionPreloads).toHaveLength(1))

		expect(writerSnapshotState.restoreCalls).toHaveLength(1)
		expect(writerSnapshotState.removes).toHaveLength(1)
		expect(writerSnapshotState.removes[0]).toMatchObject({
			bucketID: writable.id,
			root: selectedRoot
		})
	})


	it('keeps a healthy preloaded writer session when folder validation fails before writer use', async () => {
		const writable = bucket('invalid-folder-keeps-writer')

		installAccountGateway({
			restored: true,
			buckets: [writable],
			heads: { [writable.id]: populatedHead(writable.id) }
		})

		wrapper = mount(MaltApp, { attachTo: document.body })
		await flushPromises()
		await openBucket(wrapper, writable.id)
		await vi.waitFor(() => expect(gatewayState.writerSessionPreloads).toHaveLength(1))

		await buttonByText(wrapper, 'New folder').trigger('click')
		const form = wrapper.get('.malt-app__folder-create')
		await form.get('input').setValue('nested/folder')
		await form.trigger('submit')
		await flushPromises()

		expect(wrapper.text()).toContain('folder name must be one immediate name')
		expect(gatewayState.folderCalls).toHaveLength(0)
		expect(gatewayState.writerSessionPreloads).toHaveLength(1)
		expect(writerState.runtimes[0].closeAuthentication).not.toHaveBeenCalled()
	})

  it('waits for the observed Bucket head before choosing an IPA writer backend', async () => {
    const headGate = deferred()
    const writable = bucket('delayed-ipa-writer-head')
    const ipaRoot = typedRoot(0x300102, 32, 3)
    installAccountGateway({
      buckets: [writable],
      heads: {
        [writable.id]: { ...populatedHead(writable.id), root: ipaRoot }
      },
      headGates: { [writable.id]: headGate }
    })

    wrapper = mount(MaltApp, { attachTo: document.body })
    await signIn(wrapper)
    void bucketCard(wrapper, writable.id).trigger('click')
    await new Promise((resolve) => setTimeout(resolve, 0))
    await wrapper.settle()

    expect(writerState.runtimes).toHaveLength(0)

    headGate.resolve()
    await vi.waitFor(() => expect(writerState.runtimes).toHaveLength(1))

    expect(writerState.runtimes[0].whenReady).toHaveBeenCalledTimes(1)
    expect(writerState.runtimes[0].whenReady).toHaveBeenCalledWith('ipa')
    expect(writerState.runtimes[0].whenReady).not.toHaveBeenCalledWith('kzg')
  })

  it('prevents page-level verifier warm-up from starting a Worker after unmount', async () => {
    const verifierStartGate = deferred()
    const verifierStart = { attempted: false }
    loadBrowserVerifier.mockImplementationOnce(async ({ beforeWorkerStart }) => {
      await verifierStartGate.promise
      await beforeWorkerStart()
      verifierStart.attempted = true
      return {}
    })
    installAccountGateway()

    wrapper = mount(MaltApp, { attachTo: document.body })
    await wrapper.settle()

    expect(loadBrowserVerifier).toHaveBeenCalledOnce()
    const setupState = wrapper.model
    expect(setupState.activeVerifierDemands.size).toBe(0)

    wrapper.unmount()
    wrapper = undefined
    await flushPromises()
    expect(setupState.activeVerifierDemands.size).toBe(0)
    expect(releaseBrowserVerifier).toHaveBeenCalledWith(
      loadBrowserVerifier.mock.calls[0][0].lease
    )

    verifierStartGate.resolve()
    await flushPromises()

    expect(verifierStart.attempted).toBe(false)
    expect(setupState.verifierLoaderPromise).toBe(null)
  })

  it('signs out without opening its persisted Bucket while reusing page-level verifier warm-up', async () => {
    const writable = bucket('remembered-signout-bucket')
    window.localStorage.setItem(
      `malt-app-profile:${identity.tenant_id}/${identity.principal_id}`,
      JSON.stringify({ bucketID: writable.id })
    )
    const requests = installAccountGateway({
      restored: true,
      buckets: [writable],
      heads: { [writable.id]: populatedHead(writable.id) }
    })
    gatewayState.directoryEntries = ['stale-after-signout.txt']

    wrapper = mount(MaltApp, { attachTo: document.body })
    await flushPromises()
    expect(loadBrowserVerifier).toHaveBeenCalledTimes(1)
    expect(gatewayState.directoryReads).toHaveLength(0)
    expect(
      requests.filter(
        ({ url }) => url.pathname === `/api/v1/buckets/${writable.id}/branches`
      )
    ).toHaveLength(0)

    await wrapper.get('button[aria-label="Account menu"]').trigger('click')
    await buttonByText(wrapper, 'Sign out').trigger('click')
    await flushPromises()

    expect(wrapper.text()).toContain('Sign in')
    expect(wrapper.text()).not.toContain('stale-after-signout.txt')
    expect(loadBrowserVerifier).toHaveBeenCalledTimes(1)
    expect(wrapper.text()).toContain('Sign in')
    expect(wrapper.text()).not.toContain('stale-after-signout.txt')
    expect(
      requests.filter(
        ({ url, options }) =>
          url.pathname === '/api/v1/auth/logout' && options.method === 'POST'
      )
    ).toHaveLength(1)
  })

  it('cancels Bucket verification but keeps page-level verifier warm-up when signing out', async () => {
    const verifierStartGate = deferred()
    const verifierStart = { attempted: false }
    loadBrowserVerifier.mockImplementationOnce(async ({ beforeWorkerStart }) => {
      await verifierStartGate.promise
      await beforeWorkerStart()
      verifierStart.attempted = true
      return {}
    })
    const writable = bucket('explicit-signout-bucket')
    const requests = installAccountGateway({
      restored: true,
      buckets: [writable],
      heads: { [writable.id]: populatedHead(writable.id) }
    })
    gatewayState.directoryEntries = ['cancel-before-worker-start.txt']

    wrapper = mount(MaltApp, { attachTo: document.body })
    await flushPromises()
    void bucketCard(wrapper, writable.id).trigger('click')
    await new Promise((resolve) => setTimeout(resolve, 0))
    await wrapper.settle()

    expect(loadBrowserVerifier).toHaveBeenCalledOnce()
    const setupState = wrapper.model
    expect(setupState.activeVerifierDemands.size).toBe(1)
    const accountMenu = wrapper.get('button[aria-label="Account menu"]')
    expect(accountMenu.attributes('disabled')).toBeUndefined()
    await accountMenu.trigger('click')
    await buttonByText(wrapper, 'Sign out').trigger('click')
    await flushPromises()

    expect(setupState.activeVerifierDemands.size).toBe(0)
    expect(wrapper.text()).toContain('Sign in')
    expect(wrapper.text()).not.toContain('cancel-before-worker-start.txt')
    const username = wrapper.get('input[autocomplete="username"]')
    const submit = wrapper.get('.malt-app__auth-form button[type="submit"]')
    expect(username.attributes('disabled')).toBeUndefined()
    expect(submit.attributes('disabled')).toBeUndefined()
    expect(submit.text()).toBe('Sign in')

    verifierStartGate.resolve()
    await flushPromises()

    expect(verifierStart.attempted).toBe(true)
    expect(setupState.verifierLoaderPromise).not.toBe(null)
    expect(releaseBrowserVerifier).not.toHaveBeenCalled()
    expect(setupState.verifiedPaths).toEqual({})
    expect(
      requests.filter(
        ({ url, options }) =>
          url.pathname === '/api/v1/auth/logout' && options.method === 'POST'
      )
    ).toHaveLength(1)
  })

  it('serializes logout before a new login can create another cookie session', async () => {
    const logoutGate = deferred()
    const requests = installAccountGateway({ restored: true, logoutGate })

    wrapper = mount(MaltApp, { attachTo: document.body })
    await flushPromises()
    await wrapper.get('button[aria-label="Account menu"]').trigger('click')
    await buttonByText(wrapper, 'Sign out').trigger('click')
    await wrapper.settle()

    expect(
      requests.filter(({ url }) => url.pathname === '/api/v1/auth/logout')
    ).toHaveLength(1)
    expect(wrapper.text()).toContain('Sign in')
    const username = wrapper.get('input[autocomplete="username"]')
    const password = wrapper.get('input[autocomplete="current-password"]')
    const submit = wrapper.get('.malt-app__auth-form button[type="submit"]')
    expect(username.attributes('disabled')).toBeDefined()
    expect(password.attributes('disabled')).toBeDefined()
    expect(submit.attributes('disabled')).toBeDefined()

    await username.setValue('bernard')
    await password.setValue(accountPassword)
    await wrapper.get('.malt-app__auth-form').trigger('submit')
    await flushPromises()
    expect(
      requests.filter(({ url }) => url.pathname === '/api/v1/auth/login')
    ).toHaveLength(0)

    logoutGate.resolve()
    await flushPromises()
    expect(username.attributes('disabled')).toBeUndefined()
    expect(password.attributes('disabled')).toBeUndefined()
    expect(submit.attributes('disabled')).toBeUndefined()

    await username.setValue('bernard')
    await password.setValue(accountPassword)
    await wrapper.get('.malt-app__auth-form').trigger('submit')
    await flushPromises()

    expect(
      requests
        .filter(({ url }) =>
          ['/api/v1/auth/logout', '/api/v1/auth/login'].includes(url.pathname)
        )
        .map(({ url }) => url.pathname)
    ).toEqual(['/api/v1/auth/logout', '/api/v1/auth/login'])
    expect(wrapper.text()).toContain('Bernard')
    expect(wrapper.text()).toContain('Your Buckets')
  })

  it('does not let an explicitly opened Bucket verification overwrite a manual Bucket switch', async () => {
    const verifierGate = deferred()
    loadBrowserVerifier.mockReturnValueOnce(verifierGate.promise)
    const remembered = bucket('remembered-old-bucket')
    const selected = bucket('manually-selected-bucket')
    window.localStorage.setItem(
      `malt-app-profile:${identity.tenant_id}/${identity.principal_id}`,
      JSON.stringify({ bucketID: remembered.id })
    )
    installAccountGateway({
      restored: true,
      buckets: [remembered, selected],
      heads: {
        [remembered.id]: populatedHead(remembered.id),
        [selected.id]: {
          ...populatedHead(selected.id),
          root: candidateCID,
          revision: 5,
          commit_id: 'commit-5'
        }
      }
    })
    gatewayState.directoryEntries = ({ root }) => [
      root === candidateCID ? 'selected-bucket.txt' : 'remembered-bucket.txt'
    ]

    wrapper = mount(MaltApp, { attachTo: document.body })
    await flushPromises()
    void bucketCard(wrapper, remembered.id).trigger('click')
    await new Promise((resolve) => setTimeout(resolve, 0))
    await wrapper.settle()

    expect(buttonByText(wrapper, 'Buckets').attributes('disabled')).toBeUndefined()
    expect(wrapper.text()).toContain('remembered-bucket.txt')

    await buttonByText(wrapper, 'Buckets').trigger('click')
    void bucketCard(wrapper, selected.id).trigger('click')
    await new Promise((resolve) => setTimeout(resolve, 0))
    await wrapper.settle()
    expect(wrapper.text()).toContain('selected-bucket.txt')

    verifierGate.resolve({})
    await flushPromises()

    expect(wrapper.find('.malt-app__error').exists()).toBe(false)
    expect(window.location.pathname).toBe(`/${selected.id}`)
    const setupState = wrapper.model
    expect(setupState.root).toBe(candidateCID)
    expect(setupState.proofView?.authentication?.node?.result?.root).toBe(candidateCID)
    expect(Object.keys(setupState.verifiedPaths)).toEqual([`${candidateCID}\n`])
    const persistedProfile = JSON.parse(
      window.localStorage.getItem(
        `malt-app-profile:${identity.tenant_id}/${identity.principal_id}`
      )
    )
    expect(persistedProfile.root).toBe(candidateCID)
    expect(Object.keys(persistedProfile.verifiedPaths)).toEqual([`${candidateCID}\n`])
    await buttonByText(wrapper, 'Buckets').trigger('click')
    expect(wrapper.get('.malt-app__bucket-card[aria-current="true"]').text()).toContain(selected.id)
    expect(loadBrowserVerifier).toHaveBeenCalledTimes(1)
  })

  it('keeps navigation locked while a newly selected Bucket head is pending', async () => {
    const verifierGate = deferred()
    const selectedHeadGate = deferred()
    loadBrowserVerifier.mockReturnValueOnce(verifierGate.promise)
    const remembered = bucket('remembered-verifying-bucket')
    const selected = bucket('selected-head-pending-bucket')
    window.localStorage.setItem(
      `malt-app-profile:${identity.tenant_id}/${identity.principal_id}`,
      JSON.stringify({ bucketID: remembered.id })
    )
    installAccountGateway({
      restored: true,
      buckets: [remembered, selected],
      heads: {
        [remembered.id]: populatedHead(remembered.id),
        [selected.id]: populatedHead(selected.id)
      },
      headGates: { [selected.id]: selectedHeadGate }
    })
    gatewayState.directoryEntries = ['pending-proof.txt']

    wrapper = mount(MaltApp, { attachTo: document.body })
    await flushPromises()
    void bucketCard(wrapper, remembered.id).trigger('click')
    await new Promise((resolve) => setTimeout(resolve, 0))
    await wrapper.settle()

    verifierGate.resolve({})
    await flushPromises()

    await buttonByText(wrapper, 'Buckets').trigger('click')
    void bucketCard(wrapper, selected.id).trigger('click')
    await new Promise((resolve) => setTimeout(resolve, 0))
    await wrapper.settle()
    expect(buttonByText(wrapper, 'Buckets').attributes('disabled')).toBeDefined()
    expect(wrapper.get('button[aria-label="Account menu"]').attributes('disabled')).toBeDefined()

    selectedHeadGate.resolve()
    await flushPromises()

    expect(buttonByText(wrapper, 'Buckets').attributes('disabled')).toBeUndefined()
    await buttonByText(wrapper, 'Buckets').trigger('click')
    expect(wrapper.get('.malt-app__bucket-card[aria-current="true"]').text()).toContain(selected.id)
  })

  it('opens a persisted Bucket only after explicit selection and then uses the current Gateway main head', async () => {
    const writable = bucket('remembered-bucket')
    const currentHead = {
      ...populatedHead(writable.id),
      revision: 4,
      commit_id: 'commit-4',
      root: candidateCID
    }
    window.localStorage.setItem(
      `malt-app-profile:${identity.tenant_id}/${identity.principal_id}`,
      JSON.stringify({
        bucketID: writable.id,
        root: rootCID,
        currentPath: 'stale/path'
      })
    )
    const requests = installAccountGateway({
      restored: true,
      buckets: [writable],
      heads: { [writable.id]: currentHead }
    })

    wrapper = mount(MaltApp, { attachTo: document.body })
    await flushPromises()

    expect(
      requests.filter(
        ({ url }) => url.pathname === `/api/v1/buckets/${writable.id}/branches`
      )
    ).toHaveLength(0)
    expect(gatewayState.directoryReads).toHaveLength(0)
    expect(loadBrowserVerifier).toHaveBeenCalledTimes(1)
    expect(window.location.pathname).toBe('/buckets')

    await openBucket(wrapper, writable.id)

    expect(
      requests.filter(
        ({ url }) => url.pathname === `/api/v1/buckets/${writable.id}/branches`
      )
    ).toHaveLength(1)
    expect(gatewayState.directoryReads).toHaveLength(1)
    expect(gatewayState.directoryReads[0]).toMatchObject({
      bucketID: writable.id,
      root: candidateCID,
      path: ''
    })
    expect(window.location.pathname).toBe(`/${writable.id}`)
    expect(wrapper.text()).not.toContain('Using main revision 4.')
    await openPicker(wrapper)
    expect(wrapper.text()).toContain('Your Buckets')
    expect(wrapper.find('.malt-app__status-line').exists()).toBe(false)
  })

  it('uses sign-in as the guest landing page and restores register history', async () => {
    window.history.replaceState(null, '', '/')
    installAccountGateway({})
    wrapper = mount(MaltApp, { attachTo: document.body })
    await flushPromises()
    expect(window.location.pathname).toBe('/signin')
    expect(wrapper.get('.malt-app__login-name').text()).toBe('Studio')
    await buttonByText(wrapper, 'Register').trigger('click')
    expect(window.location.pathname).toBe('/register')
    window.history.replaceState(null, '', '/signin')
    window.dispatchEvent(new PopStateEvent('popstate'))
    await flushPromises()
    expect(wrapper.model.authView).toBe('login')
  })

  it('pushes a workspace and never toggles the Buckets page back into the app', async () => {
    const owned = bucket('nav', 'owner')
    installAccountGateway({ restored: true, buckets: [owned], heads: { [owned.id]: emptyHead(owned.id) } })
    wrapper = mount(MaltApp, { attachTo: document.body })
    await flushPromises()
    const start = window.history.length
    await openBucket(wrapper, owned.id)
    expect(window.history.length).toBe(start + 1)
    expect(window.location.pathname).toBe('/' + owned.id)
    await openPicker(wrapper)
    expect(window.location.pathname).toBe('/buckets')
    expect(wrapper.find('[title="Return to files"]').exists()).toBe(false)
    await openPicker(wrapper)
    expect(wrapper.model.bucketPickerOpen).toBe(true)
    expect(window.history.length).toBe(start + 2)
    window.history.replaceState(null, '', '/' + owned.id + '?view=files')
    window.dispatchEvent(new PopStateEvent('popstate'))
    await flushPromises()
    expect(wrapper.model.bucketPickerOpen).toBe(false)
    expect(wrapper.model.showFiles).toBe(true)
    await openPicker(wrapper)
    await openBucket(wrapper, owned.id)
    expect(wrapper.model.showFiles).toBe(false)
    expect(window.location.search).toBe('')
  })

  it('offers the same password-free Google action on both account views', async () => {
    installAccountGateway({ google: { enabled: true } })
    wrapper = mount(MaltApp, { attachTo: document.body })
    await flushPromises()
    for (const view of ['login', 'register']) {
      if (view === 'register') await buttonByText(wrapper, 'Register').trigger('click')
      const form = wrapper.get('form.google-access')
      expect(form.attributes('method')).toBe('post')
      expect(form.attributes('action')).toBe('/api/v1/auth/google/start')
      expect(form.find('input').exists()).toBe(false)
      expect(form.get('button').text()).toBe('Continue with Google')
    }
  })

  it('hides Google when the Gateway does not support it', async () => {
    installAccountGateway()
    wrapper = mount(MaltApp, { attachTo: document.body })
    await flushPromises()
    expect(wrapper.find('.google-access').exists()).toBe(false)
    expect(wrapper.find('input[autocomplete="current-password"]').exists()).toBe(true)
  })

  it('explains a cancelled Google sign-in once and clears its status from the URL', async () => {
    window.history.replaceState(null, '', '/?google=cancelled')
    installAccountGateway({ google: { enabled: true } })
    wrapper = mount(MaltApp, { attachTo: document.body })
    await flushPromises()
    expect(wrapper.get('[role="alert"]').text()).toContain('cancelled')
    expect(window.location.search).toBe('')
    expect(wrapper.find('.google-access').exists()).toBe(true)
  })

  it('restores the Google cookie session on return and permits linking from Profile', async () => {
    window.history.replaceState(null, '', '/')
    const requests = installAccountGateway({ google: { enabled: true }, restored: true })
    wrapper = mount(MaltApp, { attachTo: document.body })
    await flushPromises()
    expect(window.location.pathname).toBe('/buckets')
    expect(wrapper.text()).toContain('default-bucket')
    expect(requests.some(({ url }) => url.pathname === '/api/v1/auth/register')).toBe(false)
    await wrapper.get('button[aria-label="Account menu"]').trigger('click')
    await buttonByText(wrapper, 'Profile').trigger('click')
    await flushPromises()
    expect(wrapper.get('.google-access').attributes('action')).toBe('/api/v1/auth/google/link')
  })

  it('shows a confirmed Google binding after the profile redirect', async () => {
    window.history.replaceState(null, '', '/?google=linked')
    installAccountGateway({ google: { enabled: true, linked: true }, restored: true })
    wrapper = mount(MaltApp, { attachTo: document.body })
    await flushPromises()
    expect(wrapper.text()).toContain('Google account linked')
    expect(wrapper.find('.google-access').exists()).toBe(false)
    await buttonByText(wrapper, 'Unlink Google').trigger('click')
    expect(wrapper.text()).toContain('Confirm unlink')
    await buttonByText(wrapper, 'Cancel').trigger('click')
    expect(wrapper.text()).toContain('Unlink Google')
  })

  it('registers an account, exposes its default Bucket, and never persists credentials', async () => {
    const password = 'correct horse battery staple'
    const writable = bucket('new-user-default', 'admin')
    const requests = installAccountGateway({
      buckets: [writable],
      heads: { [writable.id]: emptyHead(writable.id) }
    })

    wrapper = mount(MaltApp, { attachTo: document.body })
    await flushPromises()
    await buttonByText(wrapper, 'Register').trigger('click')
    await wrapper.get('input[type="email"]').setValue('new@example.com')
    await wrapper.get('input[autocomplete="username"]').setValue('new-user')
    await wrapper.get('input[autocomplete="name"]').setValue('New User')
    await wrapper.get('input[autocomplete="new-password"]').setValue(password)
    await wrapper.get('.malt-app__auth-form').trigger('submit')
    await flushPromises()

    const registration = requests.find(({ url }) => url.pathname === '/api/v1/auth/register')
    expect(registration.body).toEqual({
      email: 'new@example.com',
      username: 'new-user',
      password,
      display_name: 'New User'
    })
    expect(registration.options.credentials).toBe('include')
    expect(wrapper.text()).toContain('new-user-default')
    await wrapper.get('button[aria-label="Account menu"]').trigger('click')
    expect(wrapper.get('.malt-app__account-popover').text()).toContain('Profile')
    expect(wrapper.get('.malt-app__account-popover').text()).not.toContain('Administration')
    await wrapper.get('button[aria-label="Account menu"]').trigger('click')
    expect(storedValues(window.localStorage).join('\n')).not.toContain(password)
    expect(storedValues(window.sessionStorage).join('\n')).not.toContain(password)
    expect(JSON.stringify(window.history.state)).not.toContain(password)

    await wrapper.get('button[aria-label="Account menu"]').trigger('click')
    await buttonByText(wrapper, 'Sign out').trigger('click')
    await flushPromises()
    const logout = requests.find(({ url }) => url.pathname === '/api/v1/auth/logout')
    expect(logout.options).toMatchObject({ method: 'POST', credentials: 'include' })
    expect(wrapper.text()).toContain('Sign in')
  })

  it('signs in with an email or username through a cookie session', async () => {
    const password = 'account-login-password'
    const writable = bucket('returning-user-default')
    const requests = installAccountGateway({
      buckets: [writable],
      heads: { [writable.id]: emptyHead(writable.id) }
    })

    wrapper = mount(MaltApp, { attachTo: document.body })
    await flushPromises()
    await wrapper.get('input[autocomplete="username"]').setValue('bernard')
    await wrapper.get('input[autocomplete="current-password"]').setValue(password)
    await wrapper.get('.malt-app__auth-form').trigger('submit')
    await flushPromises()

    const login = requests.find(({ url }) => url.pathname === '/api/v1/auth/login')
    expect(login.body).toEqual({ login: 'bernard', password })
    expect(login.options.credentials).toBe('include')
    expect(wrapper.text()).toContain('returning-user-default')
    expect(wrapper.find('input[type="password"]').exists()).toBe(false)
    expect(storedValues(window.localStorage).join('\n')).not.toContain(password)
    expect(storedValues(window.sessionStorage).join('\n')).not.toContain(password)
    expect(JSON.stringify(window.history.state)).not.toContain(password)
  })

  it('signs in with a discoverable Passkey and establishes only a cookie session', async () => {
    vi.stubGlobal('isSecureContext', true)
    vi.stubGlobal('PublicKeyCredential', class {})
    const getCredential = vi.fn(async () => ({
      id: 'credential-1',
      rawId: Uint8Array.from([1, 2, 3]).buffer,
      type: 'public-key',
      authenticatorAttachment: 'platform',
      getClientExtensionResults: () => ({}),
      response: {
        clientDataJSON: Uint8Array.from([4]).buffer,
        authenticatorData: Uint8Array.from([5]).buffer,
        signature: Uint8Array.from([6]).buffer,
        userHandle: new TextEncoder().encode('user-1').buffer
      }
    }))
    vi.stubGlobal('navigator', { credentials: { get: getCredential } })
    const requests = []
    let session = false
    globalThis.fetch = vi.fn(async (input, options = {}) => {
      const url = new URL(String(input))
      const body = options.body ? JSON.parse(options.body) : null
      requests.push({ url, options, body })
      if (url.pathname === '/api/v1/profile') {
        return jsonResponse({ message: 'authentication required' }, 401)
      }
      if (url.pathname === '/api/v1/auth/passkeys/login/options') {
        return jsonResponse({
          ceremony_id: 'ceremony-1',
          publicKey: {
            challenge: 'AQID',
            rpId: 'gateway.deweb.world',
            userVerification: 'required'
          }
        })
      }
      if (url.pathname === '/api/v1/auth/passkeys/login') {
        session = true
        return jsonResponse({ user: accountUser() })
      }
      if (url.pathname === '/api/v1/me' && session) {
        return jsonResponse({ ...identity, credential_id: '', auth_method: 'session' })
      }
      if (url.pathname === '/api/v1/buckets' && session) {
        return jsonResponse({ buckets: [bucket('passkey-bucket')] })
      }
      throw new Error(`unexpected Gateway request: ${url}`)
    })

    wrapper = mount(MaltApp, { attachTo: document.body })
    await flushPromises()
    await buttonByText(wrapper, 'Sign in with a passkey').trigger('click')
    await flushPromises()

    expect(getCredential).toHaveBeenCalledOnce()
    expect([...getCredential.mock.calls[0][0].publicKey.challenge]).toEqual([1, 2, 3])
    const finish = requests.find(({ url }) => url.pathname === '/api/v1/auth/passkeys/login')
    expect(finish.body).toMatchObject({
      ceremony_id: 'ceremony-1',
      credential: {
        id: 'credential-1',
        rawId: 'AQID',
        response: {
          clientDataJSON: 'BA',
          authenticatorData: 'BQ',
          signature: 'Bg',
          userHandle: 'dXNlci0x'
        }
      }
    })
    expect(finish.options.credentials).toBe('include')
    expect(wrapper.text()).toContain('passkey-bucket')
    expect(storedValues(window.localStorage).join('\n')).not.toContain('credential-1')
    expect(storedValues(window.sessionStorage).join('\n')).not.toContain('credential-1')
  })

  it('fails closed without stale Loading when restored-session Buckets fail', async () => {
    const unavailable = bucket('unavailable-bucket')
    const requests = installAccountGateway({
      restored: true,
      buckets: [unavailable],
      failBucketLoad: true
    })

    wrapper = mount(MaltApp, { attachTo: document.body })
    await flushPromises()

    expect(wrapper.find('.malt-app__auth-form').exists()).toBe(true)
    expect(wrapper.find('button[aria-label="Account menu"]').exists()).toBe(false)
    expect(wrapper.text()).toContain('Bucket service unavailable')
    expect(wrapper.text()).not.toContain('Loading your Buckets')
    expect(wrapper.text()).not.toContain(unavailable.id)
    expect(wrapper.text()).not.toContain('Refresh list')
    expect(wrapper.text()).not.toContain('Create Bucket')
    expect(
      requests.filter(({ url }) => url.pathname === '/api/v1/me')
    ).toHaveLength(1)
  })

  it('clears a transient account-load error after automatic login recovery succeeds', async () => {
    const recovered = bucket('automatic-recovery-bucket')
    const requests = installAccountGateway({
      buckets: [recovered],
      failBucketLoad: (requestIndex) => requestIndex === 0
    })

    wrapper = mount(MaltApp, { attachTo: document.body })
    await flushPromises()
    await wrapper.get('input[autocomplete="username"]').setValue('bernard')
    await wrapper.get('input[autocomplete="current-password"]').setValue(accountPassword)
    await wrapper.get('.malt-app__auth-form').trigger('submit')
    await flushPromises()

    expect(wrapper.find('.malt-app__auth-form').exists()).toBe(false)
    expect(wrapper.text()).toContain(recovered.id)
    expect(wrapper.text()).not.toContain('Bucket service unavailable')
    expect(wrapper.text()).not.toContain('Loading your Buckets')
    expect(
      requests.filter(({ url }) => url.pathname === '/api/v1/buckets')
    ).toHaveLength(2)
  })

  it('adopts profile updates only for the same account', async () => {
    const requests = installAccountGateway({ restored: true })
    wrapper = mount(MaltApp, { attachTo: document.body })
    await vi.waitFor(() => expect(wrapper.model.account?.id).toBe('user-1'))
    await wrapper.model.openProfile()
    await wrapper.get('.malt-app__profile-form input[autocomplete="name"]').setValue('Another name')
    await wrapper.model.saveProfile()
    expect(wrapper.model.account.display_name).toBe('Another name')
    for (const {url, options} of requests) {
      if (url.pathname === '/api/v1/profile/passkeys' || options.method === 'PATCH')
        expect(options.headers['X-Malt-Expected-Account']).toBe('user-1')
    }
    expect(requests.filter(r => r.options.method === 'PATCH')).toHaveLength(1)
  })

  it.each(['open', 'save', 'passkey'])('rejects a changed cookie account before profile %s', async action => {
    let current = accountUser()
    const requests = installAccountGateway({ restored: true, gatewayAccount: () => current })
    wrapper = mount(MaltApp, { attachTo: document.body })
    await vi.waitFor(() => expect(wrapper.model.account?.id).toBe('user-1'))
    const app = wrapper.model
    if (action !== 'open') await app.openProfile()
    // A different account ID must fail even when tenant and principal match.
    current = accountUser({ id: 'user-2', email: 'other@example.com' })
    if (action === 'open') await app.openProfile()
    if (action === 'save') await app.saveProfile()
    if (action === 'passkey') await app.removePasskey({ id: 'otherkey' })
    await flushPromises()
    expect(app.account).toBeNull()
    expect(app.buckets).toEqual([])
    expect(wrapper.text()).not.toContain('other@example.com')
    expect(requests.some(r => ['PATCH', 'DELETE'].includes(r.options.method))).toBe(false)
    expect(requests.some(r => r.url.pathname === '/api/v1/auth/logout')).toBe(false)
  })

  it('does not recover a failed account load as a different cookie identity', async () => {
    const switchedAccount = accountUser({
      id: 'user-2',
      tenant_id: 'tenant-2',
      principal_id: 'alice',
      username: 'alice',
      email: 'alice@example.com'
    })
    const requests = installAccountGateway({
      buckets: [bucket('identity-bound-recovery-bucket')],
      failBucketLoad: (requestIndex) => requestIndex === 0,
      gatewayAccount: switchedAccount,
      gatewayIdentity: (requestIndex) =>
        requestIndex === 0
          ? identity
          : {
              tenant_id: switchedAccount.tenant_id,
              principal_id: switchedAccount.principal_id,
              credential_id: '',
              auth_method: 'session'
            }
    })

    wrapper = mount(MaltApp, { attachTo: document.body })
    await flushPromises()
    await wrapper.get('input[autocomplete="username"]').setValue('bernard')
    await wrapper.get('input[autocomplete="current-password"]').setValue(accountPassword)
    await wrapper.get('.malt-app__auth-form').trigger('submit')
    await flushPromises()

    expect(wrapper.text()).toContain('Gateway cookie session changed identity; sign in again')
    expect(wrapper.find('.malt-app__auth-form').exists()).toBe(true)
    expect(wrapper.find('button[aria-label="Account menu"]').exists()).toBe(false)
    expect(wrapper.text()).not.toContain('alice@example.com')
    expect(
      requests.filter(({ url }) => url.pathname === '/api/v1/buckets')
    ).toHaveLength(1)
  })

  it('does not expose account operations before restored-session identity validation', async () => {
    const identityReady = deferred()
    const pending = bucket('pending-identity-bucket')
    installAccountGateway({
      restored: true,
      buckets: [pending],
      identityGate: identityReady
    })

    wrapper = mount(MaltApp, { attachTo: document.body })
    await new Promise((resolve) => setTimeout(resolve, 0))
    await wrapper.settle()

    expect(wrapper.find('.malt-app__auth-form').exists()).toBe(false)
    expect(wrapper.text()).toContain('Opening Studio')
    expect(wrapper.find('.malt-app__login').exists()).toBe(false)
    expect(wrapper.find('button[aria-label="Account menu"]').exists()).toBe(false)
    expect(wrapper.text()).not.toContain('Refresh list')
    expect(wrapper.text()).not.toContain('Create Bucket')
    expect(wrapper.text()).not.toContain(pending.id)

    identityReady.resolve()
    await flushPromises()

    expect(wrapper.find('.malt-app__auth-form').exists()).toBe(false)
    expect(wrapper.get('button[aria-label="Account menu"]').exists()).toBe(true)
    expect(wrapper.text()).toContain(pending.id)
  })

  it.each([
    [
      'a different tenant',
      { ...identity, tenant_id: 'different-tenant' },
      'Gateway returned a Bucket for a different tenant'
    ],
    [
      'a missing auth method',
      { ...identity, auth_method: '' },
      'Gateway did not establish a cookie session'
    ],
    [
      'an API-key auth method',
      { ...identity, credential_id: 'different-key', auth_method: 'api_key' },
      'Gateway did not establish a cookie session'
    ]
  ])('rejects restored identity with %s', async (_label, gatewayIdentity, expectedError) => {
    const hidden = bucket('rejected-identity-bucket')
    installAccountGateway({
      restored: true,
      buckets: [hidden],
      gatewayIdentity
    })

    wrapper = mount(MaltApp, { attachTo: document.body })
    await flushPromises()

    expect(wrapper.text()).toContain(expectedError)
    expect(wrapper.find('.malt-app__auth-form').exists()).toBe(true)
    expect(wrapper.find('button[aria-label="Account menu"]').exists()).toBe(false)
    expect(wrapper.text()).not.toContain('Refresh list')
    expect(wrapper.text()).not.toContain('Create Bucket')
    expect(wrapper.text()).not.toContain(hidden.id)
  })

  it('fails closed when Refresh observes a different session identity', async () => {
    const selected = bucket('refresh-identity-bucket', 'owner')
    installAccountGateway({
      restored: true,
      buckets: [selected],
      heads: { [selected.id]: populatedHead(selected.id) },
      gatewayIdentity: (requestIndex) =>
        requestIndex === 1
          ? { ...identity, principal_id: 'different-principal' }
          : identity
    })
    gatewayState.directoryEntries = ['old-session-file.txt']

    wrapper = mount(MaltApp, { attachTo: document.body })
    await flushPromises()
    await openBucket(wrapper, selected.id)
    expect(wrapper.text()).toContain('old-session-file.txt')

    await openPicker(wrapper)
    await buttonByText(wrapper, 'Settings').trigger('click')
    expect(wrapper.text()).toContain('Bucket settings')
    await buttonByText(wrapper, 'Refresh list').trigger('click')
    await flushPromises()

    expect(wrapper.text()).toContain('Gateway returned an account for a different identity')
    expect(wrapper.find('.malt-app__auth-form').exists()).toBe(true)
    expect(wrapper.find('button[aria-label="Account menu"]').exists()).toBe(false)
    expect(wrapper.text()).not.toContain('Refresh list')
    expect(wrapper.text()).not.toContain(selected.id)
    expect(wrapper.text()).not.toContain('old-session-file.txt')

    await signIn(wrapper)
    expect(wrapper.text()).toContain(selected.id)
    expect(wrapper.find('.malt-app__bucket-editor').exists()).toBe(false)
    expect(wrapper.text()).not.toContain('Bucket settings')
  })

  it('fails closed when Refresh no longer observes cookie-session authentication', async () => {
    const selected = bucket('refresh-auth-method-bucket')
    installAccountGateway({
      restored: true,
      buckets: [selected],
      gatewayIdentity: (requestIndex) =>
        requestIndex === 0
          ? identity
          : { ...identity, credential_id: 'replacement-key', auth_method: 'api_key' }
    })

    wrapper = mount(MaltApp, { attachTo: document.body })
    await flushPromises()
    await buttonByText(wrapper, 'Refresh list').trigger('click')
    await flushPromises()

    expect(wrapper.text()).toContain('Gateway did not establish a cookie session')
    expect(wrapper.find('.malt-app__auth-form').exists()).toBe(true)
    expect(wrapper.find('button[aria-label="Account menu"]').exists()).toBe(false)
    expect(wrapper.text()).not.toContain('Refresh list')
    expect(wrapper.text()).not.toContain(selected.id)
  })

  it('fails closed when Refresh receives an unsupported authentication method', async () => {
    const selected = bucket('invalid-refresh-identity-bucket')
    installAccountGateway({
      restored: true,
      buckets: [selected],
      gatewayIdentity: (requestIndex) =>
        requestIndex === 0
          ? identity
          : { ...identity, auth_method: 'bearer' }
    })

    wrapper = mount(MaltApp, { attachTo: document.body })
    await flushPromises()
    expect(wrapper.text()).toContain(selected.id)

    await buttonByText(wrapper, 'Refresh list').trigger('click')
    await flushPromises()

    expect(wrapper.text()).toContain('gateway returned an incomplete identity')
    expect(wrapper.find('.malt-app__auth-form').exists()).toBe(true)
    expect(wrapper.find('button[aria-label="Account menu"]').exists()).toBe(false)
    expect(wrapper.text()).not.toContain('Refresh list')
    expect(wrapper.text()).not.toContain(selected.id)
  })

  it('fails closed when Refresh observes an expired cookie session', async () => {
    const selected = bucket('expired-session-bucket')
    installAccountGateway({
      restored: true,
      buckets: [selected],
      expireSessionOnIdentity: (requestIndex) => requestIndex === 1
    })

    wrapper = mount(MaltApp, { attachTo: document.body })
    await flushPromises()
    expect(wrapper.text()).toContain(selected.id)

    await buttonByText(wrapper, 'Refresh list').trigger('click')
    await flushPromises()

    expect(wrapper.text()).toContain('gateway API error (401): authentication required')
    expect(wrapper.find('.malt-app__auth-form').exists()).toBe(true)
    expect(wrapper.find('button[aria-label="Account menu"]').exists()).toBe(false)
    expect(wrapper.text()).not.toContain('Refresh list')
    expect(wrapper.text()).not.toContain(selected.id)
  })

  it('fails closed when an expired cookie session returns a non-JSON 401', async () => {
    const selected = bucket('expired-proxy-session-bucket')
    installAccountGateway({
      restored: true,
      buckets: [selected],
      expireSessionOnIdentity: (requestIndex) =>
        requestIndex === 1 ? 'non-json' : false
    })

    wrapper = mount(MaltApp, { attachTo: document.body })
    await flushPromises()
    expect(wrapper.text()).toContain(selected.id)

    await buttonByText(wrapper, 'Refresh list').trigger('click')
    await flushPromises()

    expect(wrapper.text()).toContain(
      'gateway API error (401): <html>proxy authentication required</html>'
    )
    expect(wrapper.find('.malt-app__auth-form').exists()).toBe(true)
    expect(wrapper.find('button[aria-label="Account menu"]').exists()).toBe(false)
    expect(wrapper.text()).not.toContain('Refresh list')
    expect(wrapper.text()).not.toContain(selected.id)
  })

  it('clears Bucket editor drafts across sign out and sign in', async () => {
    const owned = bucket('editor-reset-bucket', 'owner')
    installAccountGateway({
      restored: true,
      buckets: [owned]
    })

    wrapper = mount(MaltApp, { attachTo: document.body })
    await flushPromises()
    await buttonByText(wrapper, 'Create Bucket').trigger('click')
    const draftInput = wrapper.get('.malt-app__bucket-editor input')
    await draftInput.setValue('private draft')
    expect(draftInput.element.value).toBe('private draft')

    await wrapper.get('button[aria-label="Account menu"]').trigger('click')
    await buttonByText(wrapper, 'Sign out').trigger('click')
    await flushPromises()
    await signIn(wrapper)

    expect(wrapper.text()).toContain(owned.id)
    expect(wrapper.find('.malt-app__bucket-editor').exists()).toBe(false)
    const setupState = wrapper.model
    expect(setupState.bucketCreateOpen).toBe(false)
    expect(setupState.bucketNameDraft).toBe('')
    expect(setupState.bucketQuotaDraft).toBe(0)
    expect(setupState.bucketSettingsID).toBe('')
    expect(setupState.bucketSettingsQuotaDraft).toBe(0)
  })

  it('closes and rechecks Bucket settings after management access is revoked', async () => {
    const owned = bucket('revoked-settings-bucket', 'owner')
    const requests = installAccountGateway({
      restored: true,
      buckets: [owned]
    })

    wrapper = mount(MaltApp, { attachTo: document.body })
    await flushPromises()
    await buttonByText(wrapper, 'Settings').trigger('click')
    const editor = wrapper.get('.malt-app__bucket-editor')
    expect(wrapper.text()).toContain('Bucket settings')

    const setupState = wrapper.model
    setupState.buckets[0].role = 'reader'
    await editor.trigger('submit')
    await flushPromises()
    expect(
      requests.filter(
        ({ url, options }) =>
          url.pathname.endsWith('/quota') && options.method === 'PATCH'
      )
    ).toHaveLength(0)

    owned.role = 'reader'
    await buttonByText(wrapper, 'Refresh list').trigger('click')
    await flushPromises()

    expect(wrapper.find('.malt-app__bucket-editor').exists()).toBe(false)
    expect(wrapper.text()).not.toContain('Bucket settings')
    expect(wrapper.text()).not.toContain('Settings')
  })

  it('updates profile display name and limits Administration to system administrators', async () => {
    const admin = accountUser({ system_role: 'admin' })
    const managedUser = accountUser({
      id: 'user-2',
      username: 'reader',
      email: 'reader@example.com',
      display_name: 'Reader',
      system_role: 'user'
    })
    const requests = installAccountGateway({
      user: admin,
      restored: true,
      adminUsers: [admin, managedUser]
    })

    wrapper = mount(MaltApp, { attachTo: document.body })
    await flushPromises()
    await wrapper.get('button[aria-label="Account menu"]').trigger('click')
    expect(wrapper.text()).toContain('Profile')
    expect(wrapper.text()).toContain('Administration')

    await buttonByText(wrapper, 'Profile').trigger('click')
    await flushPromises()
    expect(window.location.pathname).toBe('/profile')
    expect(wrapper.text()).toContain('1.0 GiB')
    await wrapper.get('.malt-app__profile-form input[autocomplete="name"]').setValue(
      'Bernard Updated'
    )
    await wrapper.get('.malt-app__profile-form').trigger('submit')
    await flushPromises()
    const profileUpdate = requests.find(
      ({ url, options }) => url.pathname === '/api/v1/profile' && options.method === 'PATCH'
    )
    expect(profileUpdate.body).toEqual({ display_name: 'Bernard Updated' })

    await wrapper.get('button[aria-label="Account menu"]').trigger('click')
    await buttonByText(wrapper, 'Administration').trigger('click')
    await flushPromises()
    expect(wrapper.get('[aria-label="Administrator console"]').text()).toContain(
      'reader@example.com'
    )
    expect(window.location.pathname).toBe('/administration')
    expect(wrapper.get('.malt-app__admin-table select').findAll('option').map(option => option.text()))
      .toEqual(['Free · 1 GB', 'Standard · 10 GB', 'Pro · 100 GB', 'Ultra · 1 TB'])
    await wrapper.get('.malt-app__admin-table select').setValue('pro')
    await wrapper.get('.malt-app__admin-table button').trigger('click')
    await flushPromises()
    const tierUpdate = requests.find(({ url }) => url.pathname.endsWith('/user-1/tier'))
    expect(tierUpdate?.body).toEqual({ tier: 'pro' })
    expect(
      requests.filter(({ url }) => url.pathname === '/api/v1/admin/overview')
    ).toHaveLength(2)
    expect(requests.every(({ options }) => options.credentials === 'include')).toBe(true)
  })

  it('reviews and updates a shared capacity without changing individual plans', async () => {
    const admin = accountUser({ system_role: 'admin' })
    const reader = accountUser({ id: 'user-2', username: 'reader' })
    const requests = installAccountGateway({ user: admin, restored: true, adminUsers: [admin, reader] })
    wrapper = mount(MaltApp, { attachTo: document.body })
    await flushPromises()
    await buttonByText(wrapper, 'Change plan').trigger('click')
    await flushPromises()
    const row = wrapper.get('.plan-capacity-row')
    expect(row.text()).toContain('2 accounts')
    await row.get('input').setValue('5')
    await buttonByText(row, 'Review change').trigger('click')
    expect(row.text()).toContain('Free · 5 GB')
    expect(requests.some(({ options }) => options.method === 'PATCH')).toBe(false)
    await buttonByText(row, 'Apply to all Free accounts').trigger('click')
    await flushPromises()
    expect(requests.find(({ url }) => url.pathname.endsWith('/admin/tiers/free'))?.body)
      .toEqual({ expected_quota_bytes: 1024 ** 3, quota_bytes: 5 * 1024 ** 3 })
    for (const user of wrapper.findAll('.malt-app__admin-table tbody tr')) {
      expect(user.get('select').element.value).toBe('free')
      expect(user.get('option').text()).toBe('Free · 5 GB')
      expect(user.text()).toContain('5.0 GiB')
    }
    expect(wrapper.get('.malt-app__admin-stats').text()).toContain('10 GiB')
    await buttonByText(wrapper, 'Close').trigger('click')
    await flushPromises()
    expect(wrapper.get('[aria-label="Account storage summary"]').text()).toContain('Free · 5 GB')
  })

  it('lets an administrator change their own plan from storage and expand an existing Bucket', async () => {
    const admin = accountUser({ system_role: 'admin' })
    const managedUser = accountUser({ id: 'user-2', username: 'reader' })
    const owned = bucket('personal-bucket', 'owner')
    const requests = installAccountGateway({
      user: admin,
      restored: true,
      buckets: [owned],
      adminUsers: [managedUser, admin]
    })

    wrapper = mount(MaltApp, { attachTo: document.body })
    await flushPromises()
    const summary = wrapper.get('[aria-label="Account storage summary"]')
    expect(summary.text()).toContain('Free · 1 GB')
    await buttonByText(summary, 'Change plan').trigger('click')
    await flushPromises()

    const ownRow = wrapper.get('.malt-app__admin-table tbody tr')
    expect(ownRow.text()).toContain('bernard@example.com')
    expect(ownRow.text()).toContain('(you)')
    expect(wrapper.text()).toContain('Bucket capacities')
    await ownRow.get('select').setValue('standard')
    await buttonByText(ownRow, 'Save plan').trigger('click')
    await flushPromises()
    expect(requests.find(({ url }) => url.pathname.endsWith('/user-1/tier'))?.body)
      .toEqual({ tier: 'standard' })
    expect(wrapper.get('[role="status"]').text()).toContain('Standard · 10 GB')
    expect(ownRow.text()).toContain('10 GiB')
    expect(buttonByText(ownRow, 'Save plan').attributes('disabled')).toBeDefined()

    await buttonByText(wrapper, 'Close').trigger('click')
    expect(wrapper.get('[aria-label="Account storage summary"]').text()).toContain('10 GiB')
    await buttonByText(wrapper, 'Settings').trigger('click')
    const editor = wrapper.get('.malt-app__bucket-editor')
    expect(editor.get('select').element.value).toBe(String(10 * 1024 ** 2))
    await editor.get('select').setValue(String(10 * 1024 ** 3))
    await editor.trigger('submit')
    await flushPromises()
    expect(requests.find(({ url }) => url.pathname.endsWith(`/${owned.id}/quota`))?.body)
      .toEqual({ quota_bytes: 10 * 1024 ** 3 })
    await buttonByText(wrapper, 'Refresh list').trigger('click')
    await flushPromises()
    expect(wrapper.get('[aria-label="Account storage summary"]').text()).toContain('Standard · 10 GB')
    expect(wrapper.get('.malt-app__bucket-table').text()).toContain('10 GiB')

    await wrapper.get('button[aria-label="Account menu"]').trigger('click')
    await buttonByText(wrapper, 'Profile').trigger('click')
    await flushPromises()
    await buttonByText(wrapper.get('[aria-label="Profile"]'), 'Change plan').trigger('click')
    await flushPromises()
    expect(wrapper.get('.malt-app__admin-table select').element.value).toBe('standard')
  })

  it.each(['owner', 'admin'])('keeps plan administration hidden for ordinary accounts with Bucket %s access', async (role) => {
    const requests = installAccountGateway({ restored: true, buckets: [bucket('shared-bucket', role)] })
    wrapper = mount(MaltApp, { attachTo: document.body })
    await flushPromises()
    expect(wrapper.text()).not.toContain('Change plan')
    expect(wrapper.text()).not.toContain('Administration')
    await wrapper.get('button[aria-label="Account menu"]').trigger('click')
    expect(wrapper.get('.malt-app__account-popover').text()).not.toContain('Administration')
    await buttonByText(wrapper, 'Profile').trigger('click')
    await flushPromises()
    expect(wrapper.get('[aria-label="Profile"]').text()).not.toContain('Change plan')
    expect(requests.filter(({ url }) => url.pathname.startsWith('/api/v1/admin/'))).toHaveLength(0)
  })

  it('keeps the current plan and quota when a plan change is rejected', async () => {
    const admin = accountUser({ system_role: 'admin' })
    installAccountGateway({ user: admin, restored: true, adminUsers: [admin], failTierUpdate: true })
    wrapper = mount(MaltApp, { attachTo: document.body })
    await flushPromises()
    await buttonByText(wrapper, 'Change plan').trigger('click')
    await flushPromises()
    const ownRow = wrapper.get('.malt-app__admin-table tbody tr')
    await ownRow.get('select').setValue('ultra')
    await buttonByText(ownRow, 'Save plan').trigger('click')
    await flushPromises()
    expect(wrapper.get('.malt-app__error').text()).toContain('Plan change rejected')
    expect(wrapper.find('[role="status"]').exists()).toBe(false)
    expect(ownRow.findAll('td')[2].text()).toContain('1.0 GiB')
    expect(buttonByText(ownRow, 'Save plan').attributes('disabled')).toBeUndefined()
    await buttonByText(wrapper, 'Close').trigger('click')
    expect(wrapper.get('[aria-label="Account storage summary"]').text()).toContain('Free · 1 GB')
  })

  it('reports a saved plan for another user even if refreshing statistics fails', async () => {
    const admin = accountUser({ system_role: 'admin' })
    const managedUser = accountUser({ id: 'user-2', username: 'reader', display_name: 'Reader' })
    const requests = installAccountGateway({
      user: admin,
      restored: true,
      adminUsers: [admin, managedUser],
      failAdminOverview: (request) => request > 0
    })
    wrapper = mount(MaltApp, { attachTo: document.body })
    await flushPromises()
    await buttonByText(wrapper, 'Change plan').trigger('click')
    await flushPromises()
    const row = wrapper.findAll('.malt-app__admin-table tbody tr')[1]
    await row.get('select').setValue('ultra')
    await buttonByText(row, 'Save plan').trigger('click')
    await flushPromises()
    expect(requests.find(({ url }) => url.pathname.endsWith('/user-2/tier'))?.body).toEqual({ tier: 'ultra' })
    expect(wrapper.get('[role="status"]').text()).toContain('Plan updated for Reader: Ultra · 1 TB')
    expect(wrapper.get('.malt-app__error').text()).toContain('The plan was saved, but storage statistics could not be refreshed')
    expect(row.findAll('td')[2].text()).toContain('1.0 TiB')
    expect(buttonByText(row, 'Save plan').attributes('disabled')).toBeDefined()
    await buttonByText(wrapper, 'Close').trigger('click')
    expect(wrapper.get('[aria-label="Account storage summary"]').text()).toContain('Free · 1 GB')
  })

  it('reads public immutable payload blocks without sending account credentials', async () => {
    const requests = []
    globalThis.fetch = vi.fn(async (input, options) => {
      requests.push({ url: new URL(String(input)), options })
      return new Response(new Uint8Array(), {
        status: 200,
        headers: { 'Content-Type': 'application/octet-stream' }
      })
    })

    await expect(
      readPayloadBlock({
        baseURL: 'https://malt.example/api',
        cid: emptyPayloadCID
      })
    ).resolves.toEqual(new Uint8Array())
    expect(requests[0].url.pathname).toBe(`/api/v1/cas/${emptyPayloadCID}`)
    expect(requests[0].options).toMatchObject({ credentials: 'omit', cache: 'default' })
  })

  it('submits directly even when browser storage is full', async () => {
    const writable = bucket('no-browser-quota')
    installAccountGateway({ restored: true, buckets: [writable] })
    wrapper = mount(MaltApp, { attachTo: document.body })
    await flushPromises()
    await openBucket(wrapper, writable.id)
    const setItem = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new DOMException('Storage quota exceeded', 'QuotaExceededError')
    })
    try {
      dispatchFileDrop({ types: ['Files'], items: [], files: [new File(['hello'], 'direct.txt')] })
      await flushPromises()
      expect(gatewayState.materializeCalls).toHaveLength(1)
      expect(gatewayState.materializeCalls[0]).not.toHaveProperty('journal')
      expect(gatewayState.pushCalls).toHaveLength(1)
      expect(gatewayState.pushCalls[0]).toMatchObject({
        pushID: 'web_writer_mock-operation-1', candidateRoot: candidateCID, baseRevision: 0
      })
      expect(wrapper.get('.malt-app__success-toast').text()).toContain('Saved 1 change.')
      expect(setItem.mock.calls.map(([key]) => key).join('\n')).not.toMatch(/writer-journal|write-intent|stash/)
    } finally {
      setItem.mockRestore()
    }
  })

  it('does not share or replay an in-flight upload when another tab opens the same Bucket', async () => {
    const writable = bucket('live-writer')
    const requests = installAccountGateway({ restored: true, buckets: [writable] })
    wrapper = mount(MaltApp, { attachTo: document.body })
    await flushPromises()
    await openBucket(wrapper, writable.id)
    const gate = deferred()
    gatewayState.uploadResult = async () => { await gate.promise }
    dispatchFileDrop({ types: ['Files'], items: [], files: [new File(['hello'], 'in-flight.txt')] })
    await flushPromises()
    expect(gatewayState.materializeCalls).toHaveLength(1)
    expect(storedValues(window.localStorage).join('\n')).not.toContain('in-flight.txt')

    const second = mount(MaltApp, { attachTo: document.body })
    try {
      await flushPromises()
      expect(second.model.bucketID).toBe(writable.id)
      expect(second.text()).not.toContain('Retry push')
      expect(gatewayState.materializeCalls).toHaveLength(1)
      expect(gatewayState.pushCalls).toHaveLength(0)
      gate.resolve()
      await flushPromises()
      expect(gatewayState.pushCalls.map(({ pushID }) => pushID)).toEqual(['web_writer_mock-operation-1'])
      expect(requests.filter(({ url }) => url.pathname.endsWith('/authentication/update-batches'))).toHaveLength(0)
    } finally {
      gate.resolve()
      second.unmount()
    }
  })

  it('retries only the original push in the originating page and Bucket after a lost response', async () => {
    const writable = bucket('retry-push')
    const other = bucket('different-bucket')
    const head = { ...populatedHead(writable.id), revision: 2, commit_id: 'commit-2', root: typedRoot(0x300102, 48, 3) }
    const heads = { [writable.id]: head }
    installAccountGateway({ restored: true, buckets: [writable, other], heads })
    wrapper = mount(MaltApp, { attachTo: document.body })
    await flushPromises()
    await openBucket(wrapper, writable.id)
    gatewayState.pushStatus = 'failed'
    dispatchFileDrop({ types: ['Files'], items: [], files: [new File(['hello'], 'pending.txt')] })
    await flushPromises()
    expect(gatewayState.pushCalls).toHaveLength(1)
    const original = { ...gatewayState.pushCalls[0] }
    expect(original).toMatchObject({
      bucketID: writable.id, pushID: 'web_writer_mock-operation-1', candidateRoot: candidateCID,
      baseCommit: head.commit_id, baseRevision: head.revision, baseRoot: head.root, createdAt: expect.any(String)
    })
    expect(wrapper.text()).toContain('Retry push')
    expect(wrapper.text()).toContain('Publication is unconfirmed')
    wrapper.model.pendingPush.retryState.signed = { id: 'commit-3' }
    await gatewayState.headObserver.onHead({ ...head, revision: 3, commit_id: 'commit-3', root: candidateCID })
    await flushPromises()
    expect(wrapper.text()).toContain('Retry push to verify the receipt')
    expect(wrapper.text()).not.toContain('Refresh to latest')
    expect(storedValues(window.localStorage).join('\n')).not.toContain(original.pushID)
    expect(storedValues(window.sessionStorage).join('\n')).not.toContain(original.pushID)

    const second = mount(MaltApp, { attachTo: document.body })
    try {
      await flushPromises()
      expect(second.model.bucketID).toBe(writable.id)
      expect(second.text()).not.toContain('Retry push')
    } finally {
      second.unmount()
    }
    await openPicker(wrapper)
    await openBucket(wrapper, other.id)
    expect(wrapper.text()).not.toContain('Retry push')
    heads[writable.id] = populatedHead(writable.id)
    await openPicker(wrapper)
    await openBucket(wrapper, writable.id)
    expect(wrapper.model.bucketHead.root).toBe(heads[writable.id].root)
    expect(gatewayState.pushCalls).toHaveLength(1)
    gatewayState.pushStatus = 'branched'
    await buttonByText(wrapper, 'Retry push').trigger('click')
    await flushPromises()
    expect(gatewayState.uploadCalls).toHaveLength(1)
    expect(gatewayState.materializeCalls).toHaveLength(1)
    expect(gatewayState.pushCalls).toHaveLength(2)
    expect(gatewayState.pushCalls[1]).toMatchObject({
      bucketID: writable.id, pushID: original.pushID, createdAt: original.createdAt, candidateRoot: original.candidateRoot,
      baseRoot: original.baseRoot, baseCommit: original.baseCommit, baseRevision: original.baseRevision, message: original.message
    })
    expect(wrapper.text()).not.toContain('Retry push')
    expect(wrapper.text()).toContain('conflicts/bernard/web-test')
  })

  it('allows dismissing a failed publication without replaying it or losing later edits', async () => {
    const writable = bucket('dismiss-retry')
    installAccountGateway({ restored: true, buckets: [writable], heads: { [writable.id]: populatedHead(writable.id) } })
    wrapper = mount(MaltApp, { attachTo: document.body })
    await flushPromises()
    await openBucket(wrapper, writable.id)
    gatewayState.pushStatus = 'failed'
    const upload = async (name) => {
      dispatchFileDrop({ types: ['Files'], items: [], files: [new File(['hello'], name)] })
      await flushPromises()
    }
    await upload('failed.txt')
    await upload('later.txt')
    expect(gatewayState.pushCalls).toHaveLength(1)
    await buttonByText(wrapper, 'Dismiss retry').trigger('click')
    await buttonByText(wrapper, 'Keep pending').trigger('click')
    expect(wrapper.text()).toContain('Retry push')
    await buttonByText(wrapper, 'Dismiss retry').trigger('click')
    await buttonByText(wrapper, 'Stop retrying').trigger('click')
    expect(wrapper.text()).not.toContain('Retry push')
    expect(gatewayState.pushCalls).toHaveLength(1)
    gatewayState.pushStatus = 'fast_forward'
    await buttonByText(wrapper, 'Retry changes').trigger('click')
    await flushPromises()
    expect(gatewayState.pushCalls).toHaveLength(2)
    expect(gatewayState.pushCalls[1].pushID).not.toBe(gatewayState.pushCalls[0].pushID)
    expect(gatewayState.materializeCalls[1].intents.map(intent => intent.path)).toEqual(['later.txt'])
  })

  it('keeps the upload and Bucket push flow available to a cookie session', async () => {
    const writable = bucket('cookie-writer')
    installAccountGateway({
      restored: true,
      buckets: [writable],
      heads: { [writable.id]: emptyHead(writable.id) }
    })

    wrapper = mount(MaltApp, { attachTo: document.body })
    await flushPromises()
    await openBucket(wrapper, writable.id)
    dispatchFileDrop({
      types: ['Files'],
      dropEffect: '',
      items: [],
      files: [
        new File(['cookie session'], 'session.txt', { type: 'text/plain' }),
        new File(['second file'], 'second.txt', { type: 'text/plain' })
      ]
    })
    await flushPromises()

    expect(gatewayState.uploadCalls).toHaveLength(1)
    expect(gatewayState.uploadCalls[0].files.map(({ path }) => path)).toEqual([
      'session.txt',
      'second.txt'
    ])
    expect(gatewayState.uploadCalls[0]).toMatchObject({
      bucketID: writable.id,
      apiKey: ''
    })
		expect(gatewayState.uploadCalls[0].writerSession).toBeUndefined()
		expect(gatewayState.materializeCalls[0].writerSession).toBeDefined()
		expect(gatewayState.writerSessionPreloads).toHaveLength(0)
    expect(gatewayState.pushCalls).toHaveLength(1)
    expect(gatewayState.pushCalls[0]).toMatchObject({
      bucketID: writable.id,
      apiKey: '',
      candidateRoot: candidateCID,
      baseRevision: 0
    })
    expect(window.location.pathname).toBe(`/${writable.id}`)
    expect(wrapper.get('.malt-app__success-toast').text()).toContain('Saved 2 changes.')
		expect(wrapper.get('.malt-app__success-toast').attributes()).toMatchObject({
			role: 'status',
			'aria-live': 'polite',
			'aria-atomic': 'true'
		})
		expect(wrapper.get('.malt-app__success-toast').element.closest('.malt-app__content')).toBeNull()
    expect(wrapper.text()).not.toContain('Candidate root')
    expect(wrapper.text()).not.toContain('Trust status')
    expect(wrapper.text()).not.toContain('Gateway push')
    expect(wrapper.text()).not.toContain('Main root')
    expect(wrapper.text()).not.toContain('Open candidate root')
    expect(storedValues(window.localStorage).join('\n')).toContain(`"root":"${candidateCID}"`)
  })

  it('shows the real CAS, directory verification, root commitment, and refresh phases', async () => {
    const casGate = deferred()
		const directoryGate = deferred()
    const rootGate = deferred()
    const refreshGate = deferred()
    let refreshStarted = false
    const writable = bucket('upload-phase-status')
    installAccountGateway({
      restored: true,
      buckets: [writable],
      heads: { [writable.id]: populatedHead(writable.id) }
    })
    gatewayState.uploadResult = async (request) => {
      request.onPhase({ phase: 'uploading-cas', kind: 'file', index: 0, total: 1, path: 'slow.txt' })
      await casGate.promise
			request.onPhase({ phase: 'loading-existing-tree' })
			await directoryGate.promise
      request.onPhase({ phase: 'computing-root', backend: 'kzg' })
      await rootGate.promise
      return null
    }
    gatewayState.directoryGate = async (request) => {
      if (!refreshStarted && request.root === candidateCID) {
        refreshStarted = true
        await refreshGate.promise
      }
    }

    wrapper = mount(MaltApp, { attachTo: document.body })
    await flushPromises()
    await openBucket(wrapper, writable.id)
    dispatchFileDrop({
      types: ['Files'],
      dropEffect: '',
      items: [],
      files: [new File(['slow upload'], 'slow.txt', { type: 'text/plain' })]
    })
    await vi.waitFor(() => {
      expect(wrapper.text()).toContain('Uploading CAS 1/1: slow.txt')
    })
		expect(wrapper.get('.malt-app__file-list').attributes('aria-busy')).toBe('true')
		expect(wrapper.get('.malt-app__write-overlay').text()).toContain('Uploading CAS 1/1: slow.txt')
		expect(wrapper.find('.malt-app__operation-status').exists()).toBe(false)

    casGate.resolve()
    await vi.waitFor(() => {
			expect(wrapper.text()).toContain('Loading and verifying the current directory…')
		})

		directoryGate.resolve()
		await vi.waitFor(() => {
      expect(wrapper.text()).toContain('Computing the new KZG root commitment…')
    })
		expect(wrapper.get('.malt-app__write-overlay').text()).toContain('Updating KZG root')
		expect(wrapper.get('.malt-app__write-overlay').text()).toContain('Computing the new KZG root commitment…')
		expect(wrapper.get('.malt-app__file-list-content').attributes()).toHaveProperty('inert')
		expect(wrapper.get('.malt-app__file-list').attributes('aria-busy')).toBe('true')
		expect(wrapper.get('.malt-app__write-overlay').element.parentElement).toBe(wrapper.get('.malt-app__file-list').element)
		expect(wrapper.get('.malt-app__crumbbar').attributes()).not.toHaveProperty('inert')
		expect(wrapper.get('.malt-app__proof-sidebar').attributes()).not.toHaveProperty('inert')

		const originalSetTimeout = window.setTimeout.bind(window)
		let dismissUploadSuccess = null
		const timeoutSpy = vi.spyOn(window, 'setTimeout').mockImplementation((callback, delay, ...args) => {
			if (delay === 5000) {
				dismissUploadSuccess = callback
				return 1
			}
			return originalSetTimeout(callback, delay, ...args)
		})
    rootGate.resolve()
    await vi.waitFor(() => expect(refreshStarted).toBe(true))
    expect(wrapper.text()).toContain('Refreshing and verifying the uploaded directory…')
		expect(wrapper.get('.malt-app__write-overlay').text()).toContain('Refreshing and verifying the uploaded directory…')
		expect(wrapper.get('.malt-app__file-list').attributes('aria-busy')).toBe('true')

    refreshGate.resolve()
    await flushPromises()

		expect(gatewayState.writerSessionPreloads).toHaveLength(1)
		expect(gatewayState.materializeCalls[0].writerSession).toBe(
			gatewayState.writerSessionPreloads[0].writerSession
		)
		expect(gatewayState.writerSessionPreloads[0].writerSession.root).toBe(candidateCID)
    expect(wrapper.get('.malt-app__success-toast').text()).toContain('Saved 1 change.')
    expect(wrapper.find('.malt-app__operation-status').exists()).toBe(false)
		expect(wrapper.get('.malt-app__success-toast').element.closest('.malt-app__content')).toBeNull()

		expect(wrapper.find('.malt-app__write-overlay').exists()).toBe(false)
		expect(wrapper.get('.malt-app__file-list-content').attributes()).not.toHaveProperty('inert')
		expect(dismissUploadSuccess).toBeTypeOf('function')
		dismissUploadSuccess()
		timeoutSpy.mockRestore()
		await wrapper.settle()
		expect(wrapper.find('.malt-app__success-toast').exists()).toBe(false)
  })

  it.each([
    { kind: 'put-file', invalidReceipt: false },
    { kind: 'create-directory', invalidReceipt: false },
    { kind: 'delete-path', invalidReceipt: false },
    { kind: 'create-directory', invalidReceipt: true }
  ])('submits a rooted $kind delta and verifies its receipt before publication (invalid=$invalidReceipt)', async ({ kind, invalidReceipt }) => {
    const client = await vi.importActual('../src/lib/malt-client.mjs')
    const blocks = new Map(), candidates = new Map()
    const encode = (value) => new TextEncoder().encode(JSON.stringify(value))
    const put = async (bytes, codec = 0x55) => {
      const cid = CID.createV1(codec, await sha256.digest(bytes)).toString()
      blocks.set(cid, bytes)
      return cid
    }
    // Exercise the actual materializer, HTTP request builder and component
    // publication gate. The SDK double retains the batch passed for validation.
    const writer = authenticationWriter()
    const prepare = writer.prepareAuthentication
    const payload = await put(new TextEncoder().encode('file contents'))
    const manifest = await put(encode({ entries: [{ name: 'delete.txt', type: 'file' }] }), client.maltManifestCodecV2)
    const initial = JSON.parse(await prepare('kzg', encode({
      descriptor: { version: 0, layout: 1, derivation_profile: 2, vc_profile: 1 },
      entries: [
        { label: 'QHBheWxvYWQ=', target: { '/': manifest } },
        { label: btoa('delete.txt'), target: { '/': payload } }
      ]
    })))
    candidates.set(initial.root, initial)
    const writable = { ...bucket(`rooted-${kind}`), layout: 'rooted-v1' }
    const head = { ...populatedHead(writable.id), root: initial.root }
    installAccountGateway({ restored: true, buckets: [writable], heads: { [writable.id]: head } })
    wrapper = mount(MaltApp, { attachTo: document.body })
    await flushPromises()
    await openBucket(wrapper, writable.id)
    const setup = wrapper.model
    const scope = setup.currentBucketScope()
    const context = setup.writeUploadContextForHead(scope, head)
    const accountFetch = globalThis.fetch
    const submitted = []
    globalThis.fetch = vi.fn(async (input, options = {}) => {
      const url = new URL(String(input))
      const suffix = url.pathname.split(`/buckets/${writable.id}`)[1] || url.pathname.replace(/^\/api\/v1/, '')
      if (suffix === '/cas' && options.method === 'POST') {
        return jsonResponse({ cid: await put(options.body, Number(url.searchParams.get('codec'))) }, 201)
      }
      if (suffix === '/cas/batch' && options.method === 'POST') {
        const batch = JSON.parse(options.body), results = []
        for (const { codec, data } of batch.blocks) {
          results.push({ cid: await put(Buffer.from(data, 'base64'), codec), status: 'stored' })
        }
        return jsonResponse({ profile: batch.profile, results }, 201)
      }
      if (suffix.startsWith('/cas/')) return new Response(blocks.get(decodeURIComponent(suffix.slice(5))))
      if (suffix === '/authentication/update-batches' && options.method === 'POST') {
        const wire = JSON.parse(options.body)
        expect(writer.validateAuthenticationBatch).toHaveBeenCalledTimes(1)
        const batch = decode(writer.validateAuthenticationBatch.mock.calls[0][1])
        const receipt = await writer.receipt(batch)
        expect(wire).toEqual({
          r0: head.root, r1: batch.root,
          delta: {
            transaction_id: batch.transaction_id,
            digest: receipt.digest,
            updates: batch.candidates.map(candidate => ({
              r0: candidate.previous || '', r1: candidate.root,
              delta: { profile: 'malt.authentication-delta/2', changes: expect.any(Array) }
            }))
          }
        })
        const finalDelta = decode(writer.applyAuthentication.mock.calls.at(-1)[2])
        expect(wire.delta.updates.at(-1).delta).toEqual(finalDelta)
        submitted.push(batch.root)
        return jsonResponse(invalidReceipt ? { ...receipt, digest: 'mismatched' } : receipt, 201)
      }
      if (suffix.startsWith('/authentication/updates/')) return jsonResponse(updateBase(candidates.get(decodeURIComponent(suffix.split('/').at(-1)))))
      if (isSnapshotRequest(url, 'malt.authentication/5')) {
        expect(options).toMatchObject({ method: 'GET', cache: 'default' })
        expect(options.body).toBeUndefined()
        const query = snapshotRequest(url)
        let root = query.root
        for (const step of query.steps) {
          const entry = candidates.get(root).state.entries.find(({ label }) => JSON.stringify(label) === JSON.stringify(step))
          if (!entry) throw new Error('missing test entry')
          root = entry.target['/']
        }
        return jsonResponse({ profile: query.profile, resolved: root })
      }
      return accountFetch(input, options)
    })
    const materialize = () => client.materializeUnixFSWriteIntents({
      ...context.access, root: head.root, writer, layout: writable.layout,
      verifyExistingContent: async () => ({ valid: true }), verifyExistingResolve: async () => ({ valid: true }),
      intents: [{ id: 'intent-one', kind, path: kind === 'delete-path' ? 'delete.txt' : kind === 'put-file' ? 'new.txt' : 'new-dir',
        ...(kind === 'put-file' ? { payloadCID: payload } : {}), ...(kind === 'delete-path' ? { expectedKind: 'file' } : {}) }]
    })
    if (invalidReceipt) {
      await expect(materialize()).rejects.toThrow('receipt changed exact batch')
      expect(writer.validateAuthenticationReceipt).toHaveBeenCalledTimes(1)
      expect(gatewayState.pushCalls).toHaveLength(0)
      return
    }
    const transaction = await materialize()
    expect(writer.validateAuthenticationReceipt).toHaveBeenCalledTimes(1)
    expect(submitted).toEqual([transaction.newRoot])
    expect(transaction.writes[0].response.receipt).toMatchObject({
      transaction_id: transaction.transactionID, base: head.root, root: transaction.newRoot
    })
    expect(transaction.writes.every((write) => write.transactionID === transaction.transactionID)).toBe(true)
    const publish = (writes = transaction.writes) => setup.publishUnixFSWrites({
      uploadContext: context, currentRoot: transaction.newRoot, writes, writerBinding: null,
      successMessage: 'Transaction published', conflictMessage: () => 'Conflict', localMessage: ''
    })
    const [write] = transaction.writes
    await expect(publish([{ ...write, transactionID: 'different-transaction' }])).rejects.toThrow(/transaction|receipt/)
    await expect(publish([{ ...write, response: {} }])).rejects.toThrow(/transaction|receipt/)
    expect(gatewayState.pushCalls).toHaveLength(0)
    const published = await publish()
    expect(published.status).toBe('fast_forward')
    expect(gatewayState.pushCalls).toHaveLength(1)
    expect(gatewayState.pushCalls[0]).toMatchObject({
      candidateRoot: transaction.newRoot, baseRoot: head.root, baseCommit: head.commit_id,
      baseRevision: head.revision, pushID: `web_writer_${transaction.transactionID}`
    })
    expect(storedValues(window.localStorage).join('\n')).not.toContain(transaction.transactionID)
  })

  it('reports an all-no-op upload without pushing the unchanged root', async () => {
    const writable = bucket('no-op-writer')
    gatewayState.uploadResult = (request) => ({
      newRoot: request.root,
      transactionID: '',
      writes: request.files.map(({ path }) => ({
        path,
        newRoot: request.root,
        transactionID: ''
      }))
    })
    installAccountGateway({
      restored: true,
      buckets: [writable],
      heads: { [writable.id]: populatedHead(writable.id) }
    })

    wrapper = mount(MaltApp, { attachTo: document.body })
    await flushPromises()
    await openBucket(wrapper, writable.id)
    dispatchFileDrop({
      types: ['Files'],
      dropEffect: '',
      items: [],
      files: [new File(['same bytes'], 'same.txt', { type: 'text/plain' })]
    })
    await flushPromises()

    expect(gatewayState.uploadCalls).toHaveLength(1)
    expect(gatewayState.pushCalls).toHaveLength(0)
    expect(wrapper.text()).toContain('No changes detected. The current Bucket root is unchanged.')
    expect(wrapper.text()).not.toContain('browser writer did not return the final transaction ID')
  })

  it('pushes a changed batch using its single transaction ID', async () => {
    const writable = bucket('batch-writer')
    installAccountGateway({
      restored: true,
      buckets: [writable],
      heads: { [writable.id]: emptyHead(writable.id) }
    })

    wrapper = mount(MaltApp, { attachTo: document.body })
    await flushPromises()
    await openBucket(wrapper, writable.id)
    dispatchFileDrop({
      types: ['Files'],
      dropEffect: '',
      items: [],
      files: [
        new File(['changed'], 'first.txt', { type: 'text/plain' }),
        new File(['already present'], 'second.txt', { type: 'text/plain' })
      ]
    })
    await flushPromises()

    expect(gatewayState.uploadCalls).toHaveLength(1)
    expect(gatewayState.uploadCalls[0].files.map(({ path }) => path)).toEqual([
      'first.txt',
      'second.txt'
    ])
    expect(gatewayState.pushCalls).toHaveLength(1)
    expect(gatewayState.pushCalls[0]).toMatchObject({
      candidateRoot: candidateCID,
      pushID: 'web_writer_mock-operation-1'
    })
    expect(wrapper.text()).toContain('Saved 2 changes.')
    expect(wrapper.text()).not.toContain('browser writer did not return the final transaction ID')
  })

	it('uploads later payloads while one transaction is active and drains them in the next batch', async () => {
		const firstTransactionGate = deferred()
		const secondPayloadGate = deferred()
		const writable = bucket('queued-next-batch')
		installAccountGateway({
			restored: true,
			buckets: [writable],
			heads: { [writable.id]: emptyHead(writable.id) }
		})
		gatewayState.uploadResult = async () => {
			if (gatewayState.materializeCalls.length === 1) await firstTransactionGate.promise
			return null
		}

		wrapper = mount(MaltApp, { attachTo: document.body })
		await flushPromises()
		await openBucket(wrapper, writable.id)
		dispatchFileDrop({
			types: ['Files'],
			dropEffect: '',
			items: [],
			files: [new File(['first'], 'first.txt', { type: 'text/plain' })]
		})
		await vi.waitFor(() => expect(gatewayState.materializeCalls).toHaveLength(1))
		expect(wrapper.find('.malt-app__write-overlay').exists()).toBe(true)
		expect(wrapper.get('.malt-app__file-list-content').attributes()).toHaveProperty('inert')

		gatewayState.payloadUploadGate = secondPayloadGate
		dispatchFileDrop({
			types: ['Files'],
			dropEffect: '',
			items: [],
			files: [new File(['second'], 'second.txt', { type: 'text/plain' })]
		})
		await vi.waitFor(() => expect(gatewayState.uploadCalls).toHaveLength(2))
		await vi.waitFor(() => expect(wrapper.text()).toContain('Uploading CAS 1/1: second.txt'))
		expect(gatewayState.materializeCalls).toHaveLength(1)

		secondPayloadGate.resolve()
		await flushPromises()
		firstTransactionGate.resolve()
		await vi.waitFor(() => expect(gatewayState.materializeCalls).toHaveLength(2))
		expect(gatewayState.materializeCalls[0].intents.map(({ path }) => path)).toEqual(['first.txt'])
		expect(gatewayState.materializeCalls[1].intents.map(({ path }) => path)).toEqual(['second.txt'])
	})

  it('lets a user cancel a rejected batch and upload an independent file without replaying it', async () => {
    const writable = bucket('rejected-batch')
    installAccountGateway({ restored: true, buckets: [writable] })
    gatewayState.uploadResult = vi.fn().mockRejectedValueOnce(new GatewayAPIError(413, 'Bucket quota exceeded'))
    wrapper = mount(MaltApp, { attachTo: document.body })
    await flushPromises()
    await openBucket(wrapper, writable.id)
    dispatchFileDrop({ types: ['Files'], items: [], files: [new File(['large'], 'rejected.txt')] })
    await flushPromises()
    expect(gatewayState.materializeCalls).toHaveLength(1)
    expect(gatewayState.pushCalls).toHaveLength(0)
    expect(wrapper.text()).toContain('Bucket quota exceeded')
    expect(wrapper.text()).not.toContain('Retry changes')
    expect(storedValues(window.localStorage).join('\n')).not.toContain('rejected.txt')

    await buttonByText(wrapper, 'Cancel failed change').trigger('click')
    await flushPromises()
    dispatchFileDrop({ types: ['Files'], items: [], files: [new File(['ok'], 'small.txt')] })
    await flushPromises()
    expect(gatewayState.materializeCalls.map(call => call.intents.map(intent => intent.path)))
      .toEqual([['rejected.txt'], ['small.txt']])
    expect(gatewayState.pushCalls).toHaveLength(1)
    expect(wrapper.text()).not.toContain('Cancel failed change')
  })

  it('waits for manual retry after a network failure and reuses the uploaded payload', async () => {
    const writable = bucket('network-failure')
    const head = populatedHead(writable.id)
    installAccountGateway({ restored: true, buckets: [writable], heads: { [writable.id]: head } })
    gatewayState.uploadResult = vi.fn().mockRejectedValueOnce(new TypeError('Failed to fetch'))
    wrapper = mount(MaltApp, { attachTo: document.body })
    await flushPromises()
    await openBucket(wrapper, writable.id)
    dispatchFileDrop({ types: ['Files'], items: [], files: [new File(['hello'], 'retry.txt')] })
    await flushPromises()
    expect(gatewayState.materializeCalls).toHaveLength(1)
    expect(gatewayState.pushCalls).toHaveLength(0)
    expect(wrapper.text()).not.toContain('Retry push')
    await buttonByText(wrapper, 'Retry changes').trigger('click')
    await flushPromises()
    expect(gatewayState.uploadCalls).toHaveLength(1)
    expect(gatewayState.materializeCalls).toHaveLength(2)
    expect(gatewayState.materializeCalls[1].intents).toEqual(gatewayState.materializeCalls[0].intents)
    expect(gatewayState.pushCalls).toHaveLength(1)
    expect(gatewayState.pushCalls[0]).toMatchObject({
      baseRoot: head.root, baseCommit: head.commit_id, baseRevision: head.revision
    })
    expect(wrapper.text()).not.toContain('Retry changes')
  })

  it('never replays an interrupted deletion when an independent upload arrives', async () => {
    const writable = bucket('paused-delete')
    const head = populatedHead(writable.id)
    installAccountGateway({ restored: true, buckets: [writable], heads: { [writable.id]: head } })
    gatewayState.uploadResult = vi.fn().mockRejectedValueOnce(new TypeError('Failed to fetch'))
    wrapper = mount(MaltApp, { attachTo: document.body })
    await flushPromises()
    await openBucket(wrapper, writable.id)
    const app = wrapper.model
    const context = app.writeUploadContextForHead(app.currentBucketScope(), head)
    await app.enqueueBucketWriteIntents(context, [{ kind: 'delete-path', path: 'keep.txt', expectedKind: 'file' }])
    await flushPromises()
    expect(wrapper.text()).toContain('Retry changes')
    dispatchFileDrop({ types: ['Files'], items: [], files: [new File(['hello'], 'unrelated.txt')] })
    await flushPromises()
    expect(gatewayState.materializeCalls.map(call => call.intents.map(item => item.path)))
      .toEqual([['keep.txt'], ['unrelated.txt']])
    expect(gatewayState.pushCalls).toHaveLength(1)
    await buttonByText(wrapper, 'Cancel failed change').trigger('click')
    expect(wrapper.text()).not.toContain('Retry changes')
  })

  it('keeps failed changes visible without replaying them on the next upload', async () => {
    const writable = bucket('failed-change')
    installAccountGateway({
      restored: true,
      buckets: [writable],
      heads: { [writable.id]: emptyHead(writable.id) }
    })
    gatewayState.uploadResult = ({ intents }) => {
      const conflict = intents.find(intent => intent.path === 'docs')
      if (conflict) throw new UnixFSWriteConflict(conflict.id, 'directory "docs" already exists')
    }
    wrapper = mount(MaltApp, { attachTo: document.body })
    await flushPromises()
    await openBucket(wrapper, writable.id)
    await buttonByText(wrapper, 'New folder').trigger('click')
    const form = wrapper.get('.malt-app__folder-create')
    await form.get('input').setValue('docs')
    await form.trigger('submit')
    await flushPromises()
    expect(wrapper.text()).toContain('directory "docs" already exists')
    expect(gatewayState.pushCalls).toHaveLength(0)
    dispatchFileDrop({
      types: ['Files'], dropEffect: '', items: [],
      files: [new File(['ok'], 'unrelated.txt')]
    })
    await flushPromises()
    expect(gatewayState.materializeCalls.map(call => call.intents.map(intent => intent.path)))
      .toEqual([['docs'], ['unrelated.txt']])
    expect(gatewayState.pushCalls).toHaveLength(1)
    await buttonByText(wrapper, 'Cancel failed change').trigger('click')
    await flushPromises()
    expect(wrapper.text()).not.toContain('directory "docs" already exists')
    expect(storedValues(window.localStorage).join('\n')).not.toContain('gateway.browser-write-intent-queue')
  })

  it('creates an empty folder through the captured Bucket push flow', async () => {
    const writable = bucket('folder-writer')
    gatewayState.directoryEntries = ({ root }) => (root === candidateCID ? ['docs'] : [])
    installAccountGateway({
      restored: true,
      buckets: [writable],
      heads: { [writable.id]: emptyHead(writable.id) }
    })

    wrapper = mount(MaltApp, { attachTo: document.body })
    await flushPromises()
    await openBucket(wrapper, writable.id)

    await buttonByText(wrapper, 'New folder').trigger('click')
    const folderForm = wrapper.get('.malt-app__folder-create')
    const folderName = folderForm.get('input')
    expect(wrapper.find('.malt-app__folder-create-backdrop').exists()).toBe(true)
    expect(folderForm.attributes('role')).toBe('dialog')
    expect(folderForm.attributes('aria-modal')).toBe('true')
    expect(document.activeElement).toBe(folderName.element)
    expect(folderForm.get('.malt-app__folder-create-title').text()).toContain('Inside /')
    expect(buttonByText(wrapper, 'Create folder').exists()).toBe(true)

    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }))
    await flushPromises()

    expect(wrapper.find('.malt-app__folder-create-backdrop').exists()).toBe(false)
    await buttonByText(wrapper, 'New folder').trigger('click')
    const reopenedForm = wrapper.get('.malt-app__folder-create')
    const reopenedFolderName = reopenedForm.get('input')
    await reopenedFolderName.setValue('nested/folder')
    await reopenedForm.trigger('submit')
    await flushPromises()

    expect(gatewayState.folderCalls).toHaveLength(0)
    expect(wrapper.text()).toContain('folder name must be one immediate name')

    await reopenedFolderName.setValue('docs')
    await reopenedForm.trigger('submit')
    await flushPromises()

    expect(gatewayState.folderCalls).toHaveLength(1)
    expect(gatewayState.folderCalls[0]).toMatchObject({
      bucketID: writable.id,
      apiKey: '',
      root: '',
      path: 'docs'
    })
    expect(gatewayState.folderCalls[0].verifyExistingContent).toBeTypeOf('function')
    expect(gatewayState.folderCalls[0].verifyExistingResolve).toBeTypeOf('function')
		expect(gatewayState.folderCalls[0].writerSession).toBeDefined()
    verifyAuthenticatedStat.mockClear()
    await gatewayState.folderCalls[0].verifyExistingResolve(
      'existing',
      { authentication: { node: { result: { resolved: rootCID } }, payload: { result: { resolved: candidateCID } } }, key: rootCID, payload: candidateCID },
      new AbortController().signal
    )
    expect(verifyAuthenticatedStat).toHaveBeenCalledTimes(1)
    expect(verifyAuthenticatedStat.mock.calls[0][0]).toMatchObject({ expectedRoot: '', expectedPath: 'existing' })
    expect(gatewayState.pushCalls).toHaveLength(1)
    expect(gatewayState.pushCalls[0]).toMatchObject({
      bucketID: writable.id,
      candidateRoot: candidateCID,
      baseRoot: '',
      baseRevision: 0
    })
    expect(wrapper.find('.malt-app__folder-create').exists()).toBe(false)
    expect(wrapper.text()).toContain('Saved 1 change.')
    expect(window.location.pathname).toBe(`/${writable.id}`)
    const createdFolderRow = wrapper
      .findAll('.malt-app__row')
      .find((row) => row.text().includes('docs'))
    expect(createdFolderRow).toBeDefined()
    expect(createdFolderRow.get('.malt-app__file-icon').classes()).toContain('is-dir')
    expect(createdFolderRow.get('.malt-app__name').attributes('title')).toBe('Folder')
    const createdTreeRow = wrapper
      .findAll('.malt-app__tree-row')
      .find((row) => row.text().includes('docs'))
    expect(createdTreeRow).toBeDefined()
    expect(createdTreeRow.get('.malt-app__file-icon').classes()).toContain('is-dir')
  })

  it.each([
    { name: 'docs', type: 'dir', label: 'folder' },
    { name: 'note.txt', type: 'file', label: 'file' }
  ])('deletes a $label through the captured Bucket push flow', async ({ name, type, label }) => {
    const writable = bucket(`delete-${label}`)
    gatewayState.directoryEntries = ({ root }) =>
      root === candidateCID ? [] : [{ name, type }]
    installAccountGateway({
      restored: true,
      buckets: [writable],
      heads: { [writable.id]: populatedHead(writable.id) }
    })

    wrapper = mount(MaltApp, { attachTo: document.body })
    await flushPromises()
    await openBucket(wrapper, writable.id)
    const row = wrapper
      .findAll('.malt-app__row')
      .find((candidate) => candidate.text().includes(name))
    expect(row).toBeDefined()
    await row.get('button[aria-label="Actions"]').trigger('click')
    await row
      .findAll('.malt-app__menu button')
      .find((button) => button.text().trim() === 'Delete')
      .trigger('click')

    const confirmation = wrapper.get('.malt-app__delete-confirm')
    expect(confirmation.attributes('role')).toBe('dialog')
    expect(confirmation.text()).toContain(`Delete ${label}?`)
    expect(confirmation.text()).toContain(`/${name}`)
    if (type === 'dir') {
      expect(confirmation.text()).toContain('every item inside it')
    }
    await confirmation.trigger('submit')
    await flushPromises()

    expect(gatewayState.deleteCalls).toHaveLength(1)
    expect(gatewayState.deleteCalls[0]).toMatchObject({
      bucketID: writable.id,
      root: rootCID,
      path: name,
      kind: type
    })
    expect(gatewayState.deleteCalls[0].verifyExistingContent).toBeTypeOf('function')
    expect(gatewayState.deleteCalls[0].verifyExistingResolve).toBeTypeOf('function')
		expect(gatewayState.writerSessionPreloads).toHaveLength(1)
		expect(gatewayState.deleteCalls[0].writerSession).toBe(
			gatewayState.writerSessionPreloads[0].writerSession
		)
    expect(gatewayState.pushCalls).toHaveLength(1)
    expect(gatewayState.pushCalls[0]).toMatchObject({
      bucketID: writable.id,
      candidateRoot: candidateCID,
      baseRoot: rootCID,
      baseRevision: 3
    })
    expect(wrapper.find('.malt-app__delete-confirm').exists()).toBe(false)
    expect(wrapper.text()).toContain('Saved 1 change.')
    expect(wrapper.findAll('.malt-app__row').some((candidate) => candidate.text().includes(name))).toBe(false)
  })

  it('renders directory names while verification locks file actions but keeps safe navigation available', async () => {
    const writable = bucket('progressive-directory')
    window.localStorage.setItem(
      `malt-app-profile:${identity.tenant_id}/${identity.principal_id}`,
      JSON.stringify({ bucketID: writable.id })
    )
    installAccountGateway({
      restored: true,
      buckets: [writable],
      heads: { [writable.id]: populatedHead(writable.id) }
    })
    gatewayState.directoryEntries = ['visible-while-verifying.txt']
    const verificationGate = deferred()
    gatewayState.verificationGate = async () => verificationGate.promise

    wrapper = mount(MaltApp, { attachTo: document.body })
    await flushPromises()
    void bucketCard(wrapper, writable.id).trigger('click')
    await new Promise((resolve) => setTimeout(resolve, 0))
    await wrapper.settle()

    expect(wrapper.text()).toContain('visible-while-verifying.txt')
    const pathActivity = wrapper.get('.malt-app__path-activity.is-verification')
    expect(pathActivity.attributes('title')).toContain('Verifying the current path locally')
    expect(wrapper.text()).not.toContain('File actions will unlock after verification succeeds.')
    expect(buttonByText(wrapper, 'visible-while-verifying.txt').attributes('disabled')).toBeDefined()
    expect(buttonByText(wrapper, 'Buckets').attributes('disabled')).toBeUndefined()

    verificationGate.resolve()
    await flushPromises()

    expect(wrapper.text()).toContain('proof + payload valid')
    expect(wrapper.find('.malt-app__path-activity').exists()).toBe(false)
    expect(wrapper.text()).not.toContain('File actions will unlock after verification succeeds.')
    expect(buttonByText(wrapper, 'visible-while-verifying.txt').attributes('disabled')).toBeUndefined()
    expect(buttonByText(wrapper, 'Buckets').attributes('disabled')).toBeUndefined()
  })

  it('keeps safe navigation available when selection work overlaps directory verification', async () => {
    const writable = bucket('overlapping-shared-busy')
    installAccountGateway({
      restored: true,
      buckets: [writable],
      heads: { [writable.id]: populatedHead(writable.id) }
    })
    gatewayState.directoryEntries = ['pending-proof.txt']
    const verificationGate = deferred()
    gatewayState.verificationGate = async () => verificationGate.promise

    wrapper = mount(MaltApp, { attachTo: document.body })
    await flushPromises()
    void bucketCard(wrapper, writable.id).trigger('click')
    await new Promise((resolve) => setTimeout(resolve, 0))
    await wrapper.settle()

    expect(wrapper.model.directoryVerification).toBeTruthy()
    expect(buttonByText(wrapper, 'Buckets').attributes('disabled')).toBeUndefined()
    const accountMenu = wrapper.get('button[aria-label="Account menu"]')
    expect(accountMenu.attributes('disabled')).toBeUndefined()
    await accountMenu.trigger('click')
    expect(buttonByText(wrapper, 'Profile').attributes('disabled')).toBeDefined()
    expect(buttonByText(wrapper, 'Sign out').attributes('disabled')).toBeUndefined()

    verificationGate.resolve()
    await flushPromises()
    expect(buttonByText(wrapper, 'Buckets').attributes('disabled')).toBeUndefined()
  })

  it('filters and sorts the Bucket collection without navigating or losing its view', async () => {
    const zulu = { ...bucket('zulu'), quota_bytes: 0, used_bytes: 3 * 1024 ** 2 }
    const alpha = { ...bucket('alpha'), updated_at: '2026-08-01T00:00:00Z' }
    const beta = { ...bucket('beta'), reserved_bytes: 4 * 1024 ** 2 }
    const requests = installAccountGateway({ restored: true, buckets: [zulu, alpha, beta] })
    wrapper = mount(MaltApp, { attachTo: document.body })
    await flushPromises()
    const names = () => wrapper.findAll('.malt-app__bucket-card strong').map(node => node.text())
    const search = wrapper.get('input[aria-label="Search Buckets"]')
    const sort = wrapper.get('select[aria-label="Sort Buckets"]')
    const grid = wrapper.get('button[aria-label="Grid view"]')
    const list = wrapper.get('button[aria-label="List view"]')
    expect(grid.attributes('aria-pressed')).toBe('true')
    expect(bucketCard(wrapper, zulu.id).text()).toContain('3.0 MiB used · Account quota only')
    expect(bucketCard(wrapper, zulu.id).find('.meter').exists()).toBe(false)
    expect(bucketCard(wrapper, beta.id).find('.meter').exists()).toBe(true)
    await sort.setValue('name')
    expect(names()).toEqual(['alpha', 'beta', 'zulu'])
    await list.trigger('click')
    expect(list.attributes('aria-pressed')).toBe('true')
    expect(wrapper.get('.malt-app__bucket-table').classes()).toContain('compact')
    await search.setValue(' BKT_ZULU ')
    expect(names()).toEqual(['zulu'])
    await search.setValue('absent')
    expect(names()).toEqual([])
    await buttonByText(wrapper, 'Clear search').trigger('click')
    expect(names()).toEqual(['alpha', 'beta', 'zulu'])
    await sort.setValue('usage')
    expect(names()).toEqual(['beta', 'zulu', 'alpha'])
    expect(bucketCard(wrapper, zulu.id).text()).toContain('3.0 MiB used · Account quota only')
    expect(bucketCard(wrapper, zulu.id).find('.meter').exists()).toBe(false)
    await sort.setValue('recent')
    expect(names()[0]).toBe('alpha')
    await grid.trigger('click')
    expect(wrapper.get('.malt-app__bucket-table').classes()).not.toContain('compact')
    expect(requests.some(({ url }) => url.pathname.endsWith('/branches'))).toBe(false)
  })

  it('offers settings only for manageable Buckets and edits the chosen card', async () => {
    const owned = bucket('owned', 'owner')
    const managed = bucket('managed', 'admin')
    installAccountGateway({
      restored: true,
      buckets: [owned, managed, bucket('shared'), bucket('reader', 'reader'),
        bucket('archived', 'owner', 'archived'), { ...bucket('private', 'owner'), encryption: 'e2ee' }]
    })
    wrapper = mount(MaltApp, { attachTo: document.body })
    await flushPromises()
    const actions = wrapper.findAll('button[aria-label^="Settings for "]')
    expect(actions.map(button => button.attributes('aria-label')).sort()).toEqual(['Settings for managed', 'Settings for owned'])
    await wrapper.get('button[aria-label="Settings for managed"]').trigger('click')
    const dialog = wrapper.get('dialog[aria-label="Bucket settings"]')
    expect(dialog.text()).toContain(managed.id)
    expect(dialog.text()).not.toContain('Delete Bucket')
    await buttonByText(dialog, 'Cancel').trigger('click')
    await wrapper.get('button[aria-label="Settings for owned"]').trigger('click')
    expect(wrapper.get('.malt-app__bucket-editor').text()).toContain('Delete Bucket')
  })

  it('defaults to the account quota and lets owners add and remove a separate Bucket limit', async () => {
    const requests = installAccountGateway({ restored: true, buckets: [] })
    wrapper = mount(MaltApp, { attachTo: document.body })
    await flushPromises()
    await buttonByText(wrapper, 'Create Bucket').trigger('click')
    const editor = () => wrapper.get('.malt-app__bucket-editor')
    await editor().get('input').setValue('Shared storage')
    expect(editor().get('select').element.value).toBe('0')
    await editor().trigger('submit')
    await flushPromises()
    expect(requests.find(({ url, options }) =>
      url.pathname === '/api/v1/buckets' && options.method === 'POST'
    )?.body).toEqual({ name: 'Shared storage', layout: 'rooted-v1' })

    const card = () => wrapper.get('.malt-app__bucket-card')
    expect(card().text()).toContain('Account quota only')
    expect(card().find('.meter').exists()).toBe(false)
    const limit = 10 * 1024 ** 2
    for (const [before, after] of [[0, limit], [limit, 0]]) {
      await buttonByText(wrapper, 'Settings').trigger('click')
      expect(editor().get('select').element.value).toBe(String(before))
      await editor().get('select').setValue(String(after))
      await editor().trigger('submit')
      await flushPromises()
      expect(card().find('.meter').exists()).toBe(after > 0)
    }
    expect(requests.filter(({ url }) => url.pathname.endsWith('/quota')).map(({ body }) => body))
      .toEqual([{ quota_bytes: limit }, { quota_bytes: 0 }])
    expect(wrapper.get('.malt-app__status-line').text()).toContain('without a separate limit')
    expect(wrapper.get('[aria-label="Account storage summary"]').text()).toContain('1.0 GiB')
  })

  it('switches an unused My Bucket in place and can save its limit in the same request', async () => {
    const owned = { ...bucket('default', 'owner'), name: 'My Bucket', layout_editable: true, used_bytes: 0 }
    const requests = installAccountGateway({ restored: true, buckets: [owned] })
    wrapper = mount(MaltApp, { attachTo: document.body })
    await flushPromises()
    const editor = () => wrapper.get('.malt-app__bucket-editor')
    const layout = () => editor().get('select[aria-label="Layout"]')
    await buttonByText(wrapper, 'Settings').trigger('click')
    expect(layout().element.disabled).toBe(false)
    expect(layout().element.value).toBe('flat-v1')
    expect(layout().findAll('option').map(o => o.text())).toEqual(['Hierarchical', 'Flat'])
    await layout().setValue('rooted-v1')
    await editor().trigger('submit')
    await flushPromises()
    await buttonByText(wrapper, 'Settings').trigger('click')
    expect(layout().element.value).toBe('rooted-v1')
    await layout().setValue('flat-v1')
    await editor().get('select').setValue('0')
    await editor().trigger('submit')
    await flushPromises()
    expect(requests.filter(r => r.options.method === 'PATCH').map(r => [r.url.pathname, r.body])).toEqual([
      [`/api/v1/buckets/${owned.id}/layout`, { layout: 'rooted-v1' }],
      [`/api/v1/buckets/${owned.id}/layout`, { layout: 'flat-v1', quota_bytes: 0 }]
    ])
    await buttonByText(wrapper, 'Create Bucket').trigger('click')
    expect(layout().element.value).toBe('rooted-v1')
  })

  it('keeps Bucket metadata on the list page and lets owners manage capacity', async () => {
    const owned = {
      ...bucket('managed-capacity', 'owner'),
      quota_bytes: 1024 ** 3,
      used_bytes: 256 * 1024 ** 2
    }
    const requests = installAccountGateway({
      restored: true,
      user: accountUser({ tier: 'standard', quota_bytes: 10 * 1024 ** 3 }),
      buckets: [owned],
      heads: { [owned.id]: populatedHead(owned.id) }
    })

    wrapper = mount(MaltApp, { attachTo: document.body })
    await flushPromises()

    expect(wrapper.text()).toContain('Account storage')
    expect(bucketCard(wrapper, owned.id).text()).toContain('256 MiB of 1.0 GiB')
    await buttonByText(wrapper, 'Settings').trigger('click')
    const layout = wrapper.get('.malt-app__bucket-editor select[aria-label="Layout"]')
    expect(layout.element.disabled).toBe(true)
    expect(layout.element.value).toBe('flat-v1')
    await wrapper.get('.malt-app__bucket-editor select').setValue(String(10 * 1024 ** 3))
    await wrapper.get('.malt-app__bucket-editor').trigger('submit')
    await flushPromises()

    expect(
      requests.map(({ url, options, body }) => ({
        path: url.pathname,
        method: options.method || 'GET',
        body
      }))
    ).toContainEqual({
      path: `/api/v1/buckets/${owned.id}/quota`,
      method: 'PATCH',
      body: { quota_bytes: 10 * 1024 ** 3 }
    })

    await buttonByText(wrapper, 'Create Bucket').trigger('click')
    await wrapper.get('.malt-app__bucket-editor input').setValue('Research data')
    const createSelects = wrapper.findAll('.malt-app__bucket-editor select')
    expect(createSelects).toHaveLength(2)
    expect(createSelects[1].element.value).toBe('rooted-v1')
    expect(createSelects[1].findAll('option').map((option) => option.element.value))
      .toEqual(['rooted-v1', 'flat-v1'])
    await createSelects[0].setValue(String(1024 ** 3))
    await createSelects[1].setValue('flat-v1')
    await wrapper.get('.malt-app__bucket-editor').trigger('submit')
    await flushPromises()

    const createRequest = requests.find(
      ({ url, options }) => url.pathname === '/api/v1/buckets' && options.method === 'POST'
    )
    expect(createRequest?.body).toEqual({
      name: 'Research data',
      layout: 'flat-v1',
      quota_bytes: 1024 ** 3
    })
    expect(wrapper.text()).toContain('Research data')

    await openBucket(wrapper, owned.id)
    expect(wrapper.text()).not.toContain(owned.id)
    expect(wrapper.text()).not.toContain('1.0 GiB')
    expect(wrapper.text()).not.toContain('owner · active')
  })

  it('requires the Bucket name before an owner can delete a Bucket', async () => {
    const owned = bucket('delete-bucket', 'owner')
    const requests = installAccountGateway({
      restored: true,
      buckets: [owned],
      heads: { [owned.id]: populatedHead(owned.id) }
    })

    wrapper = mount(MaltApp, { attachTo: document.body })
    await flushPromises()
    await buttonByText(wrapper, 'Settings').trigger('click')
    await buttonByText(wrapper, 'Delete Bucket').trigger('click')

    const confirmation = wrapper.get('.malt-app__delete-confirm')
    const submit = confirmation
      .findAll('button')
      .find((button) => button.text().trim() === 'Delete Bucket')
    expect(confirmation.text()).toContain(owned.name)
    expect(confirmation.text()).toContain('account storage is not reclaimed automatically')
    expect(submit.attributes('disabled')).toBeDefined()
    await confirmation.get('input').setValue(owned.name)
    expect(submit.attributes('disabled')).toBeUndefined()
    await confirmation.trigger('submit')
    await flushPromises()

    expect(
      requests.map(({ url, options }) => ({
        path: url.pathname,
        method: options.method || 'GET'
      }))
    ).toContainEqual({
      path: `/api/v1/buckets/${owned.id}`,
      method: 'DELETE'
    })
    expect(wrapper.find('.malt-app__delete-confirm').exists()).toBe(false)
    expect(wrapper.text()).toContain(`Deleted ${owned.name}.`)
    expect(wrapper.findAll('.malt-app__bucket-card')).toHaveLength(0)
  })

  it('keeps file filters local and expands proof details and the file tree on demand', async () => {
    const selected = bucket('workspace-tools')
    gatewayState.directoryEntries = ['Planning', 'notes.md', 'photo.jpg']
    installAccountGateway({ restored: true, buckets: [selected], heads: { [selected.id]: populatedHead(selected.id) } })
    wrapper = mount(MaltApp, { attachTo: document.body })
    await flushPromises()
    await openBucket(wrapper, selected.id)
    const reads = gatewayState.directoryReads.length
    const filter = wrapper.get('input[aria-label="Filter this folder"]')
    const names = () => wrapper.findAll('.malt-app__row .malt-app__name-text').map(node => node.text())
    await filter.setValue('NOTES')
    expect(names()).toEqual(['notes.md'])
    await filter.setValue('missing')
    expect(names()).toEqual([])
    await buttonByText(wrapper, 'Clear filter').trigger('click')
    expect(names()).toEqual(['Planning', 'notes.md', 'photo.jpg'])
    const proof = wrapper.get('.proof-toggle')
    expect(proof.attributes('aria-expanded')).toBe('false')
    expect(wrapper.find('.malt-app__proof-json').exists()).toBe(false)
    await proof.trigger('click')
    expect(proof.attributes('aria-expanded')).toBe('true')
    expect(wrapper.get('.malt-app__proof-json').text()).toContain(rootCID)
    const details = wrapper.get('#verification-panel dl').text()
    expect(details).toContain('Main revision3')
    expect(details).toContain('Root' + rootCID)
    await proof.trigger('click')
    expect(wrapper.find('.malt-app__proof-json').exists()).toBe(false)
    const tree = wrapper.get('button[aria-label="Toggle file tree"]')
    expect(tree.attributes('aria-expanded')).toBe('false')
    await tree.trigger('click')
    expect(tree.attributes('aria-expanded')).toBe('true')
    expect(wrapper.get('#file-tree').classes()).toContain('tree-open')
    await tree.trigger('click')
    expect(wrapper.get('#file-tree').classes()).not.toContain('tree-open')
    expect(gatewayState.directoryReads).toHaveLength(reads)
  })

  it('opens the file chooser and publishes selected files together against the observed head', async () => {
    const selected = bucket('upload-button')
    const head = populatedHead(selected.id)
    installAccountGateway({ restored: true, buckets: [selected], heads: { [selected.id]: head } })
    wrapper = mount(MaltApp, { attachTo: document.body })
    await flushPromises()
    await openBucket(wrapper, selected.id)
    const chooser = wrapper.get('input[type="file"][multiple]')
    const open = vi.spyOn(chooser.element, 'click').mockImplementation(() => {})
    try {
      await buttonByText(wrapper, 'Upload files').trigger('click')
      expect(open).toHaveBeenCalledTimes(1)
    } finally {
      open.mockRestore()
    }
    await chooser.trigger('change')
    expect(gatewayState.uploadCalls).toHaveLength(0)
    const files = [new File(['first'], 'one.txt'), new File(['second'], 'two.txt')]
    Object.defineProperty(chooser.element, 'files', { configurable: true, value: files })
    await chooser.trigger('change')
    await flushPromises()
    expect(gatewayState.uploadCalls).toHaveLength(1)
    expect(gatewayState.uploadCalls[0].files.map(item => item.path)).toEqual(['one.txt', 'two.txt'])
    expect(gatewayState.materializeCalls).toHaveLength(1)
    expect(gatewayState.pushCalls).toHaveLength(1)
    expect(gatewayState.pushCalls[0]).toMatchObject({
      bucketID: selected.id, baseRoot: head.root, baseCommit: head.commit_id, baseRevision: head.revision
    })
  })

  it('blocks drops on the Bucket picker even when a writable Bucket remains selected', async () => {
    const selected = bucket('previous-workspace')
    installAccountGateway({ restored: true, buckets: [selected], heads: { [selected.id]: emptyHead(selected.id) } })
    wrapper = mount(MaltApp, { attachTo: document.body })
    await flushPromises()
    await openBucket(wrapper, selected.id)
    await openPicker(wrapper)
    expect(dispatchFileDrag('dragenter').dropEffect).toBe('none')
    const drop = dispatchFileDrop({ types: ['Files'], items: [], files: [new File(['blocked'], 'blocked.txt')] })
    await flushPromises()
    expect(drop.defaultPrevented).toBe(true)
    expect(gatewayState.uploadCalls).toHaveLength(0)
    expect(gatewayState.materializeCalls).toHaveLength(0)
    expect(gatewayState.pushCalls).toHaveLength(0)
  })

  it('does not upload a page drop while Profile is open', async () => {
    const writable = bucket('cookie-writer')
    installAccountGateway({
      restored: true,
      buckets: [writable],
      heads: { [writable.id]: emptyHead(writable.id) }
    })

    wrapper = mount(MaltApp, { attachTo: document.body })
    await flushPromises()
    await openBucket(wrapper, writable.id)
    await wrapper.get('button[aria-label="Account menu"]').trigger('click')
    await buttonByText(wrapper, 'Profile').trigger('click')
    await flushPromises()

    dispatchFileDrop({
      types: ['Files'],
      dropEffect: '',
      items: [],
      files: [new File(['must not upload'], 'blocked.txt', { type: 'text/plain' })]
    })
    await flushPromises()

    expect(gatewayState.uploadCalls).toHaveLength(0)
    expect(gatewayState.pushCalls).toHaveLength(0)
    expect(wrapper.text()).toContain('close Profile or Administration before uploading')
  })

  async function fixtureApp() {
    const pkg = {
      manifest: {
        api: 1, id: 'example.tally', name: 'Tally', description: 'Count events',
        version: '0.0.1', entry: 'index.html', permissions: ['data.read', 'data.write']
      },
      html: '<!doctype html><p>Standalone app</p>',
      initial: { 'count.json': 0 }
    }
    return { pkg, sha256: await packageDigest(pkg) }
  }

  async function installedApp(role = 'writer', openingSnapshot, listRefs) {
    const selected = bucket('app-tree', role)
    if (openingSnapshot) Object.assign(selected, { graph_snapshot: true, open_snapshot: true })
    installAccountGateway({ restored: true, buckets: [selected], heads: { [selected.id]: populatedHead(selected.id) }, openingSnapshot, listRefs })
    gatewayState.directoryEntries = ({ path }) => path ? ['count.json'] : ['app', 'app.json', 'data']
    const { pkg, sha256 } = await fixtureApp()
    gatewayState.files = {
      'app.json': JSON.stringify({ id: pkg.manifest.id, version: pkg.manifest.version, sha256 }),
      'app/package.json': JSON.stringify(pkg),
      'data/count.json': '7'
    }
    wrapper = mount(MaltApp, { attachTo: document.body })
    await flushPromises()
    await openBucket(wrapper, selected.id)
    return wrapper.model
  }

  it('returns from Files to a verified app after the opening snapshot connection resets', async () => {
    const reset = vi.fn(async () => { throw new TypeError('Failed to fetch') })
    const app = await installedApp('writer', reset)
    await vi.waitFor(() => expect(wrapper.find('.app-consent').exists()).toBe(true))
    await buttonByText(wrapper, 'Trust and open').trigger('click')
    await wrapper.get('[aria-label="View app data"]').trigger('click')
    expect(app.showFiles).toBe(true)
    await buttonByText(wrapper, 'Open app').trigger('click')
    await vi.waitFor(() => expect(wrapper.find('.studio-app-frame').exists()).toBe(true))
    await wrapper.get('[aria-label="View app data"]').trigger('click')
    await openPicker(wrapper)
    await openBucket(wrapper, 'bkt_app-tree')
    await vi.waitFor(() => expect(wrapper.find('.studio-app-frame').exists()).toBe(true))
    expect(reset).toHaveBeenCalledTimes(2)
    expect(app.showFiles).toBe(false)
    expect(app.appSession.root).toBe(rootCID)
  })

  it('does not fall back from a denied opening snapshot', async () => {
    const denied = vi.fn(async () => jsonResponse({ message: 'access denied' }, 403))
    const app = await installedApp('writer', denied)
    expect(denied).toHaveBeenCalledOnce()
    expect(app.bucketPickerOpen).toBe(true)
    expect(app.appSession).toBeFalsy()
  })

  it('keeps the app mounted if the user cancels leaving an unsaved draft', async () => {
    const app = await installedApp()
    await vi.waitFor(() => expect(wrapper.find('.app-consent').exists()).toBe(true))
    await buttonByText(wrapper, 'Trust and open').trigger('click')
    const iframe = wrapper.get('.studio-app-frame').element
    const confirm = vi.fn(() => false)
    vi.stubGlobal('confirm', confirm)
    app.appEditing = true
    const unload = new Event('beforeunload', { cancelable: true })
    window.dispatchEvent(unload)
    expect(unload.defaultPrevented).toBe(true)
    await wrapper.get('.home-link').trigger('click')
    await app.openProfile()
    expect(confirm).toHaveBeenCalledTimes(2)
    expect(wrapper.get('.studio-app-frame').element).toBe(iframe)
    confirm.mockReturnValue(true)
    await wrapper.get('.home-link').trigger('click')
    expect(wrapper.find('.studio-app-frame').exists()).toBe(false)
  })

  it.each(['disconnect', 'replacement commit'])('cancels app admission after %s during upload', async reason => {
    const app = await installedApp()
    await vi.waitFor(() => expect(wrapper.find('.app-consent').exists()).toBe(true))
    await buttonByText(wrapper, 'Trust and open').trigger('click')
    const lifetime = new AbortController()
    gatewayState.payloadUploadGate = deferred()
    const pending = app.commitApp({ type: 'commit', id: 'guard', root: rootCID,
      changes: [{ path: 'count.json', value: 8 }] }, app.appSession, lifetime.signal)
    await vi.waitFor(() => expect(gatewayState.uploadCalls).toHaveLength(1))
    if (reason === 'disconnect') lifetime.abort()
    else app.localHead = { ...app.localHead, commit_id: 'another-commit', revision: app.localHead.revision + 1 }
    gatewayState.payloadUploadGate.resolve()
    await expect(pending).rejects.toThrow()
    expect(gatewayState.materializeCalls).toHaveLength(0)
    expect(gatewayState.pushCalls).toHaveLength(0)
    expect(app.queuedWriteIntentCount).toBe(0)
  })

  it('keeps a provisional app root out of the UI until publication reports a conflict', async () => {
    const app = await installedApp('writer', null, (head, since) => jsonResponse(
      since ? { revision: since, unchanged: true } : refsSnapshot(4, head)
    ))
    await vi.waitFor(() => expect(wrapper.find('.app-consent').exists()).toBe(true))
    await buttonByText(wrapper, 'Trust and open').trigger('click')
    const push = deferred()
    gatewayState.pushResult = () => push.promise
    await app.commitApp({ type: 'commit', id: '1', root: rootCID,
      changes: [{ path: 'count.json', value: 8 }] }, app.appSession)
    await vi.waitFor(() => expect(gatewayState.pushCalls).toHaveLength(1))
    expect(app.uploadResult.candidateRoot).toBeTruthy()
    expect(wrapper.find('.malt-app__result').exists()).toBe(false)
    const head = populatedHead('bkt_app-tree')
    const branch = { ...head, kind: 'conflict', name: 'conflicts/bernard/web-test',
      root: candidateCID, revision: 1, commit_id: 'mine' }
    push.resolve({ status: 'branched', head, branch, bucket_head: refsSnapshot(5, head, branch) })
    await vi.waitFor(() => expect(wrapper.text()).toContain('Open conflict copy'))
    expect(wrapper.find('.malt-app__result').exists()).toBe(false)
    expect(app.root).toBe(rootCID)
    await buttonByText(wrapper, 'Open conflict copy').trigger('click')
    await vi.waitFor(() => expect(app.appSession?.root).toBe(candidateCID))
    expect(app.sessionWritable).toBe(false)
    expect(app.bucketHead.root).toBe(rootCID)
    await buttonByText(wrapper, 'Return to main').trigger('click')
    await vi.waitFor(() => expect(app.appSession?.root, wrapper.text()).toBe(rootCID))
    expect(app.sessionWritable).toBe(true)
    expect(gatewayState.pushCalls).toHaveLength(1)
  })

  it('cancels a failed app transaction as one change, including its revision marker', async () => {
    const app = await installedApp()
    await vi.waitFor(() => expect(wrapper.find('.app-consent').exists()).toBe(true))
    await buttonByText(wrapper, 'Trust and open').trigger('click')
    gatewayState.uploadResult = vi.fn().mockRejectedValueOnce(new TypeError('Failed to fetch'))
    await app.commitApp({ type: 'commit', id: '1', root: rootCID,
      changes: [{ path: 'count.json', value: 8 }] }, app.appSession)
    await vi.waitFor(() => expect(wrapper.text()).toContain('Cancel app changes'))
    expect(wrapper.text()).not.toContain('Cancel failed change')
    expect(app.failedWriteIntents).toHaveLength(1)
    await buttonByText(wrapper, 'Cancel app changes').trigger('click')
    expect(app.queuedWriteIntentCount).toBe(0)
    expect(app.failedWriteIntents).toEqual([])
    expect(gatewayState.pushCalls).toHaveLength(0)
  })

  it('keeps the desktop Obsidian handoff out of hosted bucket creation', async () => {
    installAccountGateway({ restored: true })
    wrapper = mount(MaltApp, { attachTo: document.body })
    await flushPromises()
    await buttonByText(wrapper, 'Create Bucket').trigger('click')
    await wrapper.get('.malt-app__bucket-editor input').setValue('Private bucket')
    expect(wrapper.find('.desktop-obsidian').exists()).toBe(false)
    expect(wrapper.find('.app-picker').exists()).toBe(false)
    await buttonByText(wrapper, 'Cancel').trigger('click')
    await buttonByText(wrapper, 'App Store').trigger('click')
    expect(wrapper.find('a[href="?app=obsidian"]').exists()).toBe(false)
    expect(wrapper.text()).not.toContain('Obsidian')
    expect(gatewayState.pushCalls).toHaveLength(0)
  })

  async function storeWithUpdate(role = 'writer', {
    browse = false, multiple = false, community = false, detached = false, collision = false
  } = {}) {
    const selected = bucket('store-update', role)
    const buckets = multiple ? [selected, bucket('Travel')] : [selected]
    const requests = installAccountGateway({ restored: true, buckets,
      heads: Object.fromEntries(buckets.map(b => [b.id, populatedHead(b.id)])) })
    const accountFetch = globalThis.fetch
    const { pkg } = await fixtureApp()
    const { permissions, ...fields } = pkg.manifest
    const bodies = new Map()
    async function release(version, letter) {
      const manifest = { ...fields, version, dataVersion: 1 }
      const files = { 'manifest.json': JSON.stringify(manifest), 'index.html': pkg.html,
        'initial.json': JSON.stringify(pkg.initial) }
      const root = 'b' + letter.repeat(80)
      const file = root + '.studio.json'
      bodies.set('/studio-apps/' + file, { files })
      return { manifest, root, file, sha256: await packageDigest({ files }), publisherId: 'studio',
        tagIds: ['examples'], releaseNotes: 'New features', status: 'published' }
    }
    const installed = await release('0.0.9', 'a')
    const update = await release('0.0.10', 'b')
    const apps = [installed, update]
    if (community) {
      const other = await release('0.0.2', 'c')
      apps.push({ ...other, publisherId: 'alice', manifest: { ...other.manifest, id: 'studio.notes', name: 'Notes' } })
    }
    globalThis.fetch = vi.fn(async (url, options) => {
      if (!String(url).includes('/studio-apps/')) return accountFetch(url, options)
      return Response.json(url.pathname.endsWith('/catalog.json')
        ? { api: 1, apps } : bodies.get(url.pathname))
    })
    const lock = { id: fields.id, version: installed.manifest.version, root: installed.root }
    const saved = { lock, publisherId: installed.publisherId, sha256: installed.sha256 }
    const binding = detached ? 'app.uninstalled.json' : 'app.json'
    gatewayState.directoryEntries = ({ path }) => path ? ['count.json'] :
      collision ? ['app.json', 'data', 'app.uninstalled.json'] : [binding, 'data']
    gatewayState.files = { [binding]: JSON.stringify(detached ? saved : lock), 'data/count.json': '7' }
    wrapper = mount(MaltApp, { attachTo: document.body })
    await flushPromises()
    if (browse) return requests
    await openBucket(wrapper, selected.id)
    if (detached) return installed
    await vi.waitFor(() => expect(wrapper.find('.app-consent').exists()).toBe(true))
    expect(wrapper.find('.app-update').exists()).toBe(false)
    await buttonByText(wrapper, 'Trust and open').trigger('click')
    return update
  }

  it('keeps the independent store destination through sign-in', async () => {
    window.history.replaceState(null, '', '/app-store')
    installAccountGateway({ buckets: [] })
    wrapper = mount(MaltApp, { attachTo: document.body })
    await flushPromises()
    expect(window.location.pathname).toBe('/signin')
    expect(window.history.state.destination).toBe('/app-store')
    await signIn(wrapper)
    expect(window.location.pathname).toBe('/app-store')
    expect(wrapper.get('h1').text()).toBe('App Store')
  })

  it('restores the store as a page and groups apps by publisher even with a studio ID', async () => {
    window.history.replaceState({}, '', '/app-store')
    await storeWithUpdate('writer', { browse: true, community: true })
    await vi.waitFor(() => expect(wrapper.findAll('.store-card')).toHaveLength(2))
    expect(window.location.pathname).toBe('/app-store')
    expect(wrapper.find('dialog').exists()).toBe(false)
    expect(wrapper.find('.malt-app__bucket-card').exists()).toBe(false)
    expect(wrapper.get('[aria-label="MALT apps"]').text()).toContain('Tally')
    expect(wrapper.get('[aria-label="MALT apps"]').text()).not.toContain('Notes')
    expect(wrapper.get('[aria-label="Third-party apps"]').text()).toContain('alice')
    await wrapper.get('[aria-label="Search apps"]').setValue('alice')
    expect(wrapper.findAll('.store-card')).toHaveLength(1)
    expect(wrapper.get('.store-card').text()).toContain('Notes')
    await openPicker(wrapper)
    expect(window.location.pathname).toBe('/buckets')
    window.history.replaceState({}, '', '/app-store')
    window.dispatchEvent(new PopStateEvent('popstate'))
    await vi.waitFor(() => expect(wrapper.findAll('.store-card')).toHaveLength(2))
  })

  it('recognizes an older release in the collection and opens it without creating another instance', async () => {
    const requests = await storeWithUpdate('writer', { browse: true })
    await vi.waitFor(() => expect(wrapper.find('.tile .studio-app-icon').exists()).toBe(true))
    expect(wrapper.get('.tile strong').text()).toBe('Tally')
    expect(gatewayState.contentReads.map(read => read.path)).toEqual(['app.json'])
    expect(wrapper.find('iframe').exists()).toBe(false)
    await wrapper.get('[aria-label="Search Buckets"]').setValue('tally')
    expect(wrapper.findAll('.tile')).toHaveLength(1)
    await buttonByText(wrapper, 'App Store').trigger('click')
    expect(window.location.pathname).toBe('/app-store')
    await vi.waitFor(() => expect(wrapper.get('.store-card').text()).toContain('Installed'))
    expect(wrapper.text()).toContain('No third-party apps available yet.')
    await wrapper.get('.store-card').trigger('click')
    await buttonByText(wrapper, 'Open').trigger('click')
    await vi.waitFor(() => expect(wrapper.find('.app-consent').exists()).toBe(true))
    expect(wrapper.model.bucketID).toBe('bkt_store-update')
    expect(requests.some(r => r.url.pathname === '/api/v1/buckets' && r.options.method === 'POST')).toBe(false)
  })

  it('labels multiple instances and only creates an additional one with a distinct name', async () => {
    const requests = await storeWithUpdate('writer', { browse: true, multiple: true })
    await vi.waitFor(() => expect(wrapper.findAll('.instance-name')).toHaveLength(2))
    await wrapper.get('[aria-label="Search Buckets"]').setValue('travel')
    expect(wrapper.get('.instance-name').text()).toBe('Travel')
    await buttonByText(wrapper, 'App Store').trigger('click')
    await vi.waitFor(() => expect(wrapper.get('.store-card').text()).toContain('Installed'))
    await wrapper.get('.store-card').trigger('click')
    expect(wrapper.get('.app-instances').text()).toContain('Open Travel')
    await buttonByText(wrapper, 'New instance').trigger('click')
    await vi.waitFor(() => expect(wrapper.find('.app-store label input').exists()).toBe(true))
    const creates = () => requests.filter(r => r.url.pathname === '/api/v1/buckets' && r.options.method === 'POST')
    expect(buttonByText(wrapper, 'Create instance').element.disabled).toBe(true)
    await wrapper.get('.app-store label input').setValue(' travel ')
    await wrapper.get('.app-store').trigger('submit')
    expect(creates()).toHaveLength(0)
    expect(wrapper.text()).toContain('Choose a different name')
    await wrapper.get('.app-store label input').setValue(' Home ')
    await wrapper.get('.app-store').trigger('submit')
    await vi.waitFor(() => expect(creates()).toHaveLength(1))
    expect(creates()[0].body).toEqual({ name: 'Home', layout: 'rooted-v1' })
    await vi.waitFor(() => expect(gatewayState.pushCalls).toHaveLength(1))
  })

  it('localizes the app consent screen while keeping the same unapproved release', async () => {
    const app = await installedApp()
    await vi.waitFor(() => expect(wrapper.find('.app-consent').exists()).toBe(true))
    const snapshot = app.appSession
    await wrapper.get('.malt-app__avatar').trigger('click')
    for (const [locale, grant] of [['zh-CN', '信任并打开'], ['ko', '신뢰하고 열기'], ['ja', '信頼して開く'], ['en', 'Trust and open']]) {
      await wrapper.get('.studio-language select').setValue(locale)
      expect(wrapper.get('.app-consent .primary').text()).toBe(grant)
      expect(app.appSession).toBe(snapshot)
      expect(wrapper.find('.studio-app-frame').exists()).toBe(false)
    }
    expect(gatewayState.pushCalls).toHaveLength(0)
  })

  it('switches app update languages without writing or reloading the frame', async () => {
    await storeWithUpdate()
    const frame = wrapper.get('.studio-app-frame').element
    await wrapper.get('.malt-app__avatar').trigger('click')
    for (const [locale, action] of [['zh-CN', '升级'], ['ko', '업데이트'], ['ja', '更新'], ['en', 'Update']]) {
      await wrapper.get('.studio-language select').setValue(locale)
      expect(document.documentElement.lang).toBe(locale)
      expect(wrapper.get('.app-update .primary').text()).toBe(action)
      expect(wrapper.get('.studio-app-frame').element).toBe(frame)
    }
    expect(gatewayState.pushCalls).toHaveLength(0)
    expect(gatewayState.uploadCalls).toHaveLength(0)
  })

  function publishBinding() {
    gatewayState.pushResult = async ({ bucketID, candidateRoot }) => {
      const [{ path, file }] = gatewayState.uploadCalls.at(-1).files
      delete gatewayState.files[gatewayState.deleteCalls.at(-1).path]
      gatewayState.files[path] = await file.text()
      gatewayState.directoryEntries = request => request.path ? ['count.json'] : [path, 'data']
      return { status: 'fast_forward', head: {
        ...populatedHead(bucketID), revision: 4, commit_id: 'commit-4', root: candidateRoot
      } }
    }
  }

  it('uninstalls a specific store instance in one preserve transaction without removing records', async () => {
    await storeWithUpdate('owner')
    const app = wrapper.model
    const current = app.appSession
    const confirm = vi.fn(() => true)
    vi.stubGlobal('confirm', confirm)
    publishBinding()
    await wrapper.get('.malt-app__avatar').trigger('click')
    await buttonByText(wrapper, 'Uninstall app').trigger('click')
    await vi.waitFor(() => expect(app.writeActivityPending, app.error).toBe(false))
    const prompt = confirm.mock.calls[0][0]
    for (const value of ['everyone', 'bkt_store-update', '0.0.9', rootCID, 'data/', 'app.json']) {
      expect(prompt).toContain(value)
    }
    expect(app.error).toBe('')
    expect(gatewayState.pushCalls).toMatchObject([{
      bucketID: 'bkt_store-update', baseRoot: rootCID, baseCommit: 'commit-3', baseRevision: 3,
      mergePolicy: 'preserve', expectedAccount: app.account.id
    }])
    expect(gatewayState.materializeCalls[0].intents).toMatchObject([
      { kind: 'put-file', path: 'app.uninstalled.json' },
      { kind: 'delete-path', path: 'app.json', expectedKind: 'file' }
    ])
    expect(JSON.parse(gatewayState.files['app.uninstalled.json'])).toEqual({
      publisherId: current.publisherId, sha256: current.sha256,
      lock: { id: current.pkg.manifest.id, version: '0.0.9', root: current.release }
    })
    expect(gatewayState.files['data/count.json']).toBe('7')
    expect(gatewayState.files['app.json']).toBeUndefined()
    expect(wrapper.find('iframe').exists()).toBe(false)
    expect(app.appBuckets.has(app.bucketID)).toBe(false)
    expect(Object.keys(localStorage).some(k => k.startsWith('studio.app:') && k.includes(current.release))).toBe(false)
    expect(wrapper.text()).toContain('Restore app')
  })

  it('restores the exact store app from Files, never replaying initial records or granting approval', async () => {
    const installed = await storeWithUpdate('admin', { detached: true })
    const app = wrapper.model
    vi.stubGlobal('confirm', vi.fn(() => true))
    publishBinding()
    await buttonByText(wrapper, 'Restore app').trigger('click')
    await vi.waitFor(() => expect(app.writeActivityPending, app.error).toBe(false))
    expect(app.error).toBe('')
    expect(gatewayState.materializeCalls[0].intents).toMatchObject([
      { kind: 'put-file', path: 'app.json' },
      { kind: 'delete-path', path: 'app.uninstalled.json', expectedKind: 'file' }
    ])
    expect(JSON.parse(gatewayState.files['app.json'])).toEqual({
      id: installed.manifest.id, version: installed.manifest.version, root: installed.root
    })
    expect(gatewayState.files['data/count.json']).toBe('7')
    if (app.showFiles) await buttonByText(wrapper, 'Open app').trigger('click')
    await vi.waitFor(() => expect(wrapper.find('.app-consent').exists()).toBe(true))
    expect(app.appSession.records).toEqual({ 'count.json': 7 })
    expect(app.appSession.approved).toBe(false)
    expect(wrapper.find('iframe').exists()).toBe(false)
  })

  it.each(['reader', 'writer'])('keeps uninstall outside the %s role, including direct calls', async role => {
    await storeWithUpdate(role)
    const confirm = vi.fn(() => true)
    vi.stubGlobal('confirm', confirm)
    await wrapper.get('.malt-app__avatar').trigger('click')
    expect(wrapper.text()).not.toContain('Uninstall app')
    await wrapper.model.uninstallApp()
    expect(confirm).not.toHaveBeenCalled()
    expect(gatewayState.uploadCalls).toHaveLength(0)
    expect(wrapper.model.appSession.approved).toBe(true)
  })

  it('cancels uninstall without revoking local approvals or submitting drafts', async () => {
    await storeWithUpdate('admin')
    const app = wrapper.model
    const confirm = vi.fn(() => false)
    vi.stubGlobal('confirm', confirm)
    app.appEditing = true
    await app.uninstallApp()
    expect(confirm).not.toHaveBeenCalled()
    app.appEditing = false
    await app.uninstallApp()
    expect(confirm).toHaveBeenCalledOnce()
    expect(app.appSession.approved).toBe(true)
    expect(gatewayState.uploadCalls).toHaveLength(0)
    expect(app.writeActivityPending).toBe(false)
  })

  it('aborts a binding move if either destination is occupied', async () => {
    await storeWithUpdate('owner', { collision: true })
    const confirm = vi.fn(() => true)
    vi.stubGlobal('confirm', confirm)
    await wrapper.model.uninstallApp()
    expect(wrapper.model.error).toContain('app.uninstalled.json')
    await wrapper.get('.app-data').trigger('click')
    expect(wrapper.text()).not.toContain('Restore app')
    await wrapper.model.restoreApp()
    expect(confirm).not.toHaveBeenCalled()
    expect(gatewayState.uploadCalls).toHaveLength(0)
  })

  it.each(['changed publisher', 'withdrawn release', 'invalid data', 'modified digest'])(
    'rejects a store binding move with %s before a restore', async issue => {
      const installed = await storeWithUpdate('owner', { detached: true })
      const confirm = vi.fn(() => true)
      vi.stubGlobal('confirm', confirm)
      if (issue === 'changed publisher') installed.publisherId = 'other'
      if (issue === 'withdrawn release') installed.status = 'revoked'
      if (issue === 'invalid data') gatewayState.files['data/count.json'] = '{'
      if (issue === 'modified digest') {
        const saved = JSON.parse(gatewayState.files['app.uninstalled.json'])
        gatewayState.files['app.uninstalled.json'] = JSON.stringify({ ...saved, sha256: '0'.repeat(64) })
      }
      await wrapper.model.restoreApp()
      expect(wrapper.model.error).toContain('Cannot restore')
      expect(confirm).not.toHaveBeenCalled()
      expect(gatewayState.uploadCalls).toHaveLength(0)
    }
  )

  it.each(['new commit at same root', 'demotion', 'signature failure'])(
    'rejects uninstall after %s before uploading anything', async issue => {
      await storeWithUpdate('owner')
      const app = wrapper.model
      const original = globalThis.fetch
      vi.stubGlobal('confirm', vi.fn(() => true))
      if (issue === 'signature failure') gatewayState.verifyCommit = () => { throw new Error('Invalid signature') }
      globalThis.fetch = vi.fn((url, options) => {
        if (issue === 'demotion' && url.pathname === '/api/v1/buckets')
          return jsonResponse({ buckets: [bucket('store-update', 'writer')] })
        if (issue === 'new commit at same root' && url.pathname.endsWith('/branches'))
          return jsonResponse(refsSnapshot(5, { ...populatedHead(app.bucketID), revision: 4, commit_id: 'commit-4' }))
        return original(url, options)
      })
      await app.uninstallApp()
      expect(app.error).toContain('Cannot uninstall')
      expect(app.appSession.approved).toBe(true)
      expect(gatewayState.uploadCalls).toHaveLength(0)
      expect(gatewayState.pushCalls).toHaveLength(0)
    }
  )

  it('rechecks uninstall rights after uploading and before retrying an interrupted publication', async () => {
    await storeWithUpdate('owner')
    const app = wrapper.model
    vi.stubGlobal('confirm', vi.fn(() => true))
    const original = globalThis.fetch
    const upload = gatewayState.payloadUploadGate = deferred()
    const attempt = app.uninstallApp()
    await vi.waitFor(() => expect(gatewayState.uploadCalls).toHaveLength(1))
    globalThis.fetch = vi.fn((url, options) => url.pathname === '/api/v1/buckets'
      ? jsonResponse({ buckets: [bucket('store-update', 'writer')] }) : original(url, options))
    upload.resolve()
    await attempt
    expect(gatewayState.pushCalls).toHaveLength(0)
    expect(app.pendingPush.baseRoot).toBe(rootCID)
    const pushID = app.pendingPush.pushID
    await app.retryPendingPush()
    expect(gatewayState.pushCalls).toHaveLength(0)
    expect(app.error).toContain('Cannot confirm Bucket access')
    globalThis.fetch = original
    publishBinding()
    await app.retryPendingPush()
    expect(gatewayState.pushCalls).toMatchObject([{ pushID, mergePolicy: 'preserve' }])
    expect(gatewayState.materializeCalls).toHaveLength(1)
    expect(app.root).toBe(candidateCID)
    expect(app.pendingPush).toBeFalsy()
  })

  it.each(['demotion', 'withdrawal'])('blocks an automatic binding retry after 503 and %s', async issue => {
    const restoring = issue === 'withdrawal'
    const release = await storeWithUpdate('admin', { detached: restoring })
    const app = wrapper.model
    const original = globalThis.fetch
    const client = await vi.importActual('../src/lib/malt-client.mjs')
    const { signPush } = await import('../src/lib/commit-signing.mjs')
    const keys = await crypto.subtle.generateKey('Ed25519', false, ['sign', 'verify'])
    const sign = vi.fn((url, id, author, request, created) => signPush(url, id, author, request, created, keys))
    // Use the real signing, HTTP retry and lifecycle authorization paths.
    pushBucketRoot.mockImplementationOnce(request => client.pushBucketRoot({ ...request, kms: { sign } }))
    vi.stubGlobal('confirm', vi.fn(() => true))
    const posts = []
    globalThis.fetch = vi.fn((url, options) => {
      if (url.pathname.endsWith('/signing-info')) return jsonResponse({ author: 'bernard', merge_key: 'merge' })
      if (url.pathname.endsWith('/push')) {
        posts.push(JSON.parse(options.body))
        if (restoring) release.status = 'revoked'
        return jsonResponse({ message: 'Gateway unavailable' }, 503)
      }
      if (!restoring && posts.length && url.pathname === '/api/v1/buckets')
        return jsonResponse({ buckets: [bucket('store-update', 'writer')] })
      return original(url, options)
    })
    if (restoring) await app.restoreApp()
    else await app.uninstallApp()
    expect(posts, app.error).toHaveLength(1)
    expect(sign).toHaveBeenCalledOnce()
    expect(app.pendingPush.retryState.signed).toEqual(posts[0].signed_commit)
    expect(app.error).toContain('Could not confirm the app change')
    expect(app.uploadSuccessToast).toBe('')
    expect(app.root).toBe(rootCID)
  })

  it('checks the release again on restore after a failed binding move is resumed', async () => {
    const installed = await storeWithUpdate('owner', { detached: true })
    const app = wrapper.model
    vi.stubGlobal('confirm', vi.fn(() => true))
    gatewayState.uploadResult = vi.fn().mockRejectedValueOnce(new Error('Offline'))
    await app.restoreApp()
    expect(app.failedWriteIntents).toHaveLength(1)
    installed.status = 'revoked'
    app.retryChanges()
    await vi.waitFor(() => expect(app.error).toContain('Cannot confirm Bucket access'))
    expect(gatewayState.pushCalls).toHaveLength(0)
    expect(app.root).toBe(rootCID)
  })

  it.each(['branched', 'failed'])('never reports a %s uninstall as complete', async status => {
    await storeWithUpdate('owner')
    const app = wrapper.model
    vi.stubGlobal('confirm', vi.fn(() => true))
    gatewayState.pushStatus = status
    await app.uninstallApp()
    expect(gatewayState.pushCalls).toHaveLength(1)
    expect(app.root).toBe(rootCID)
    expect(app.appSession.approved).toBe(false)
    expect(app.uploadSuccessToast).toBe('')
    expect(app.appBuckets.has(app.bucketID)).toBe(true)
    if (status === 'branched') expect(app.error).toContain('conflict branch')
    else expect(app.pendingPush).toMatchObject({ mergePolicy: 'preserve', baseCommit: 'commit-3', baseRoot: rootCID })
  })

  it('forgets approvals for one instance and closes the app without touching its data', async () => {
    await storeWithUpdate()
    const app = wrapper.model
    const snapshot = app.appSession
    const confirmation = vi.fn(() => true)
    vi.stubGlobal('confirm', confirmation)
    app.appEditing = true
    app.revokeApp()
    expect(confirmation).not.toHaveBeenCalled()
    app.appEditing = false
    await wrapper.get('#app-reminders button').trigger('click')
    expect(wrapper.get('#app-reminders button').attributes('aria-pressed')).toBe('true')
    await wrapper.get('.malt-app__avatar').trigger('click')
    await buttonByText(wrapper, 'Forget app approvals').trigger('click')
    expect(wrapper.find('iframe').exists()).toBe(false)
    expect(wrapper.get('.app-consent').text()).toContain('Package digest and release Root match')
    expect(app.appSession.root).toBe(snapshot.root)
    expect(app.appSession.records).toEqual(snapshot.records)
    expect(gatewayState.pushCalls).toHaveLength(0)
    await wrapper.get('.app-data').trigger('click')
    await buttonByText(wrapper, 'Open app').trigger('click')
    await vi.waitFor(() => expect(wrapper.find('.app-consent').exists()).toBe(true))
    await buttonByText(wrapper, 'Trust and open').trigger('click')
    expect(wrapper.get('#app-reminders button').attributes('aria-pressed')).toBe('false')
  })

  it('updates the advertised version in one click without opening the picker or rewriting records', async () => {
    const update = await storeWithUpdate()
    const app = wrapper.model
    expect(wrapper.get('.app-update').text()).toContain('Tally 0.0.10')
    expect(wrapper.get('.release-scope').text()).toContain(app.selectedBucket.name)
    expect(wrapper.get('.release-scope').text()).toContain('studio · 0.0.9 → 0.0.10 · Data version 1')
    app.appEditing = true
    await flushPromises()
    expect(wrapper.find('.app-update').exists()).toBe(false)
    await app.updateApp(app.appSession)
    expect(gatewayState.uploadCalls).toHaveLength(0)
    app.appEditing = false
    await flushPromises()
    const push = deferred()
    gatewayState.pushResult = () => push.promise
    await wrapper.get('.app-update .primary').trigger('click')
    await app.updateApp(app.appSession)
    expect(app.appInstaller).toBeFalsy()
    await vi.waitFor(() => expect(gatewayState.pushCalls).toHaveLength(1))
    const files = gatewayState.uploadCalls.flatMap(item => item.files)
    expect(files.map(item => item.path)).toEqual(['app.json'])
    expect(JSON.parse(await files[0].file.text())).toEqual({
      id: update.manifest.id, version: '0.0.10', root: update.root
    })
    expect(Object.keys(localStorage).some(key => key.startsWith('studio.app:') && key.includes(update.root))).toBe(false)
    gatewayState.files['app.json'] = await files[0].file.text()
    push.resolve({ status: 'fast_forward', head: {
      ...populatedHead('bkt_store-update'), revision: 4, commit_id: 'commit-4', root: candidateCID
    } })
    await vi.waitFor(() => expect(app.appSession?.release).toBe(update.root))
    expect(app.appSession.approved).toBe(true)
    expect(app.appSession.records['count.json']).toBe(7)
    expect(wrapper.find('.app-update').exists()).toBe(false)
  })

  it('does not pre-approve a release after an interrupted publication', async () => {
    const update = await storeWithUpdate()
    const current = wrapper.model.appSession
    gatewayState.pushResult = () => { throw new Error('Connection lost') }
    await wrapper.get('.app-update .primary').trigger('click')
    await vi.waitFor(() => expect(gatewayState.pushCalls).toHaveLength(1))
    await vi.waitFor(() => expect(wrapper.model.appInstalling).toBe(false))
    expect(wrapper.model.appSession).toBe(current)
    expect(Object.keys(localStorage).some(key => key.startsWith('studio.app:') && key.includes(update.root))).toBe(false)
  })

  it('keeps the installed app when a suggested release is revoked, and allows deferring the notice', async () => {
    const update = await storeWithUpdate()
    update.status = 'revoked'
    await wrapper.get('.app-update .primary').trigger('click')
    await vi.waitFor(() => expect(wrapper.text()).toContain('Could not update app'))
    expect(wrapper.model.appSession.pkg.manifest.version).toBe('0.0.9')
    expect(gatewayState.uploadCalls).toHaveLength(0)
    await wrapper.get('.app-update button:not(.primary)').trigger('click')
    expect(wrapper.find('.app-update').exists()).toBe(false)
    await wrapper.get('.app-data').trigger('click')
    await buttonByText(wrapper, 'Open app').trigger('click')
    await vi.waitFor(() => expect(wrapper.find('.studio-app-frame').exists()).toBe(true))
    expect(wrapper.find('.app-update').exists()).toBe(false)
    await wrapper.get('.app-data').trigger('click')
    await buttonByText(wrapper, 'App versions').trigger('click')
    await vi.waitFor(() => expect(wrapper.model.appInstaller?.current).toBe(wrapper.model.appSession))
  })

  it('rechecks a long-lived tab on focus without remounting the app or interrupting drafts', async () => {
    const release = await storeWithUpdate()
    const frame = wrapper.get('.studio-app-frame').element
    await buttonByText(wrapper, 'Later').trigger('click')
    release.manifest.version = '0.0.11'
    release.root = 'b' + 'c'.repeat(80)
    release.file = release.root + '.studio.json'
    const now = vi.spyOn(Date, 'now').mockReturnValue(Date.now() + 310000)
    try {
      wrapper.model.appEditing = true
      window.dispatchEvent(new Event('focus'))
      await flushPromises()
      expect(wrapper.find('.app-update').exists()).toBe(false)
      wrapper.model.appEditing = false
      await flushPromises()
      expect(wrapper.get('.app-update').text()).toContain('0.0.11')
      expect(wrapper.get('.studio-app-frame').element).toBe(frame)
      expect(gatewayState.pushCalls).toHaveLength(0)
    } finally {
      now.mockRestore()
    }
  })

  it('does not prompt readers to update a shared app', async () => {
    await storeWithUpdate('reader')
    expect(wrapper.find('.app-update').exists()).toBe(false)
    await wrapper.model.updateApp(wrapper.model.appSession)
    expect(gatewayState.uploadCalls).toHaveLength(0)
  })

  it('installs a verified store release with only the binding and initial records in a single push', async () => {
    const requests = installAccountGateway({ restored: true, buckets: [] })
    const accountFetch = globalThis.fetch
    const { pkg } = await fixtureApp()
    const { permissions, ...fields } = pkg.manifest
    const manifest = { ...fields, dataVersion: 1 }
    const files = { 'manifest.json': JSON.stringify(manifest), 'index.html': pkg.html,
      'initial.json': JSON.stringify(pkg.initial) }
    const root = 'b' + 'a'.repeat(80)
    const entry = { manifest, root, sha256: await packageDigest({ files }), file: root + '.studio.json',
      publisherId: 'studio', tagIds: ['examples'], releaseNotes: 'First release', status: 'published' }
    const downloads = []
    globalThis.fetch = vi.fn(async (url, options) => {
      if (!String(url).includes('/studio-apps/')) return accountFetch(url, options)
      downloads.push([url.pathname, options.credentials])
      return Response.json(url.pathname === '/studio-apps/catalog.json' ? { api: 1, apps: [entry] } : { files })
    })
    wrapper = mount(MaltApp, { attachTo: document.body })
    await flushPromises()
    await buttonByText(wrapper, 'App Store').trigger('click')
    expect(wrapper.find('[placeholder="Bucket name"]').exists()).toBe(false)
    await vi.waitFor(() => expect(wrapper.find('.store-card').exists()).toBe(true))
    await wrapper.get('select[aria-label="Filter by tag"]').setValue('examples')
    await wrapper.get('.store-card').trigger('click')
    await vi.waitFor(() => expect(wrapper.get('.app-review').text()).toContain('example.tally'))
    expect(buttonByText(wrapper, 'Install').element.disabled).toBe(false)
    await wrapper.get('.malt-app__bucket-editor').trigger('submit')
    await vi.waitFor(() => expect(gatewayState.pushCalls).toHaveLength(1))
    expect(requests.find(r => r.url.pathname === '/api/v1/buckets' && r.options.method === 'POST').body)
      .toEqual({ name: 'Tally', layout: 'rooted-v1' })
    expect(downloads.filter(([path]) => path.endsWith('catalog.json')).length).toBeGreaterThanOrEqual(2)
    expect(downloads.every(([, mode]) => mode === 'omit')).toBe(true)
    const uploaded = gatewayState.uploadCalls.flatMap(call => call.files)
    expect(uploaded.map(item => item.path)).toEqual(['app.json', 'data/count.json'])
    expect(JSON.parse(await uploaded[0].file.text())).toEqual({ id: manifest.id, version: manifest.version, root })
    expect(gatewayState.pushCalls[0].mergePolicy).toBe('preserve')
  })

  it('opens a local preview without publishing code and only initializes records after confirmation', async () => {
    installAccountGateway({ restored: true })
    wrapper = mount(MaltApp, { attachTo: document.body })
    await flushPromises()
    await buttonByText(wrapper, 'App Store').trigger('click')
    await vi.waitFor(() => expect(buttonByText(wrapper, 'Local preview').element.disabled).toBe(false))
    const { pkg } = await fixtureApp()
    const input = wrapper.get('input[aria-label="App package"]')
    const { permissions, ...manifest } = pkg.manifest
    const files = { 'index.html': pkg.html, 'manifest.json': JSON.stringify({ ...manifest, dataVersion: 1 }),
      'initial.json': JSON.stringify(pkg.initial) }
    Object.defineProperty(input.element, 'files', { value: [new File([JSON.stringify({files})], 'local.studio.json')] })
    await input.trigger('change')
    await vi.waitFor(() => expect(wrapper.get('.app-review').text()).toContain('example.tally'))
    await wrapper.get('.malt-app__bucket-editor').trigger('submit')
    await vi.waitFor(() => expect(wrapper.find('.studio-app-frame').exists()).toBe(true))
    expect(gatewayState.uploadCalls).toHaveLength(0)
    expect(gatewayState.pushCalls).toHaveLength(0)
    vi.stubGlobal('confirm', vi.fn().mockReturnValueOnce(true))
    await buttonByText(wrapper, 'Enable edits').trigger('click')
    expect(wrapper.model.sessionWritable).toBe(false)
    expect(gatewayState.pushCalls).toHaveLength(0)
    await buttonByText(wrapper, 'Initialize test data').trigger('click')
    await vi.waitFor(() => expect(gatewayState.materializeCalls).toHaveLength(1))
    expect(gatewayState.uploadCalls[0].files.map(f => f.path)).toEqual(['data/count.json'])
    expect(gatewayState.materializeCalls[0].intents.map(i => i.path)).toEqual(['data/count.json'])
    expect(gatewayState.materializeCalls[0].root).toBe('')
    await vi.waitFor(() => expect(gatewayState.pushCalls).toHaveLength(1))
    expect(gatewayState.pushCalls[0].mergePolicy).toBe('preserve')
  })

  it.each(['writer', 'reader'])('launches only approved verified packages and enforces root and role for a %s', async role => {
    const app = await installedApp(role)
    await vi.waitFor(() => expect(wrapper.find('.app-consent').exists()).toBe(true))
    expect(wrapper.find('.studio-app-frame').exists()).toBe(false)
    await buttonByText(wrapper, 'Trust and open').trigger('click')
    const frame = wrapper.get('iframe.studio-app-frame')
    expect(frame.attributes('sandbox')).toBe('allow-scripts')
    expect(frame.attributes('srcdoc')).toContain('Standalone app')
    expect(frame.attributes('srcdoc')).toContain("connect-src 'none'")
    expect(wrapper.find('.malt-app__crumb-actions').exists()).toBe(false)
    expect(gatewayState.verificationStarts.map(r => r.path)).toEqual(
      expect.arrayContaining(['', 'app.json', 'app/package.json', 'data', 'data/count.json']))
    const session = app.appSession
    expect(session.records['count.json']).toBe(7)
    const change = { type: 'commit', id: '1', root: rootCID, changes: [{ path: 'count.json', value: 8 }] }
    await expect(app.commitApp({ ...change, root: 'stale' }, session)).rejects.toThrow()
    await expect(app.commitApp(change, { ...session })).rejects.toThrow()
    expect(gatewayState.uploadCalls).toHaveLength(0)
    if (role === 'reader') {
      await expect(app.commitApp(change, session)).rejects.toThrow()
      expect(gatewayState.uploadCalls).toHaveLength(0)
    } else {
      await app.commitApp(change, session)
      expect(gatewayState.uploadCalls[0].files.map(f => f.path)).toEqual(['data/count.json', 'app/revision.json'])
      await vi.waitFor(() => expect(gatewayState.pushCalls).toHaveLength(1))
      await vi.waitFor(() => expect(app.writeActivityPending).toBe(false))
      expect(app.uploadSuccessToast).toBe('')
      expect(wrapper.text()).not.toMatch(/revision [0-9]+/i)
    }
  })

  it('distinguishes app files from the running app and routes Buckets as a page', async () => {
    await installedApp('reader')
    await vi.waitFor(() => expect(wrapper.find('.app-consent').exists()).toBe(true))
    await buttonByText(wrapper, 'Trust and open').trigger('click')
    const appPath = window.location.pathname
    expect(wrapper.find('.malt-app__crumbbar').exists()).toBe(false)
    expect(wrapper.find('.branches-trigger').exists()).toBe(false)
    expect(wrapper.find('.installed-app').exists()).toBe(false)
    expect(wrapper.find('[title="Refresh app"]').exists()).toBe(false)
    await wrapper.get('.malt-app__topbar [aria-label="View app data"]').trigger('click')
    await flushPromises()
    expect(window.location.search).toBe('?view=files')
    expect(wrapper.find('iframe').exists()).toBe(false)
    await buttonByText(wrapper, 'Open app').trigger('click')
    await vi.waitFor(() => expect(wrapper.find('.studio-app-frame').exists()).toBe(true))
    expect(window.location.pathname).toBe(appPath)
    expect(window.location.search).toBe('')
    await openPicker(wrapper)
    expect(window.location.pathname).toBe('/buckets')
    expect(wrapper.find('.malt-app__status-line').exists()).toBe(false)
    expect(wrapper.find('.studio-app-frame').exists()).toBe(false)
    expect(wrapper.find('[title="Return to files"]').exists()).toBe(false)
  })

  it('follows main on default app visits and opens an explicitly chosen data version read-only', async () => {
    const app = await installedApp()
    await vi.waitFor(() => expect(wrapper.find('.app-consent').exists()).toBe(true))
    await buttonByText(wrapper, 'Trust and open').trigger('click')
    const visit = window.history.state
    expect(visit.followMain).toBe(true)
    const url = window.location.pathname
    await wrapper.get('.app-data').trigger('click')
    await app.openVersion(candidateCID)
    await vi.waitFor(() => expect(app.interactionBusy).toBe(false))
    expect(app.localHead).toBeNull()
    await wrapper.get('.proof-toggle').trigger('click')
    const details = wrapper.get('#verification-panel dl').text()
    expect(details).toContain('Root' + candidateCID)
    expect(details).not.toContain('Main revision')
    expect(wrapper.find('[aria-label="Choose files to upload"]').exists()).toBe(false)
    await buttonByText(wrapper, 'Open app').trigger('click')
    await vi.waitFor(() => expect(app.appSession?.root).toBe(candidateCID))
    expect(app.sessionWritable).toBe(false)
    expect(window.history.state.followMain).toBeUndefined()
    window.history.replaceState(visit, '', url)
    window.dispatchEvent(new PopStateEvent('popstate', { state: visit }))
    await vi.waitFor(() => expect(app.appSession?.root).toBe(rootCID))
    expect(app.sessionWritable).toBe(true)
    expect(gatewayState.pushCalls).toHaveLength(0)
  })

  it('opens Files directly from a reader card, with an explicit path back to the app', async () => {
    const app = await installedApp('reader')
    await vi.waitFor(() => expect(wrapper.find('.app-consent').exists()).toBe(true))
    await openPicker(wrapper)
    gatewayState.contentReads.length = 0
    await wrapper.get('.tile-files').trigger('click')
    await vi.waitFor(() => expect(wrapper.find('.branches-trigger').exists()).toBe(true))
    expect(window.location.search).toBe('?view=files')
    expect(gatewayState.contentReads.map(r => r.path)).not.toContain('app.json')
    expect(wrapper.find('.app-consent').exists()).toBe(false)
    expect(app.appSession).toBeNull()
    await buttonByText(wrapper, 'Open app').trigger('click')
    await vi.waitFor(() => expect(wrapper.find('.app-consent').exists()).toBe(true))
  })

  it('does not open an app if the package cannot be verified', async () => {
    gatewayState.verificationGate = ({ expectedPath }) => {
      if (expectedPath === 'app/package.json') throw new Error('invalid entry')
    }
    await installedApp()
    await vi.waitFor(() => expect(wrapper.text()).toContain('Could not open application. invalid entry'))
    expect(wrapper.find('iframe.studio-app-frame').exists()).toBe(false)
    expect(gatewayState.contentReads.map(r => r.path)).not.toContain('data/count.json')
  })

  it('authenticates through the same-origin managed Gateway and opens an empty Bucket', async () => {
    const writable = bucket('writer-active')
    const requests = installGateway({
      buckets: [writable],
      heads: { [writable.id]: emptyHead(writable.id) }
    })

    wrapper = mount(MaltApp, { attachTo: document.body })
    await flushPromises()

    expect(wrapper.text()).not.toContain('Gateway URL')
    await signIn(wrapper)

    const authenticatedRequests = requests.filter(({ url }) =>
      ['/api/v1/auth/login', '/api/v1/me', '/api/v1/buckets'].includes(url.pathname)
    )
    expect(authenticatedRequests.map(({ url }) => url.pathname)).toEqual([
      '/api/v1/auth/login',
      '/api/v1/me',
      '/api/v1/buckets'
    ])
    for (const { options } of authenticatedRequests) {
      expect(options.cache).toBe('no-store')
      expect(options.redirect).toBe('error')
      expect(options.credentials).toBe('include')
      expect(options.headers.Authorization).toBeUndefined()
    }
    expect(wrapper.text()).toContain('Bernard')
    expect(wrapper.text()).toContain('Your Buckets')

    await openBucket(wrapper, writable.id)

    expect(requests.at(-1).url.pathname).toBe(`/api/v1/buckets/${writable.id}/branches`)
    expect(wrapper.text()).toContain('Drop files to add them to this Bucket')
    expect(gatewayState.directoryReads).toHaveLength(0)
    expect(window.history.state).toEqual({
      bucketID: writable.id,
      root: '',
      path: ''
    })
  })

  it('does not establish a session when account validation fails', async () => {
    globalThis.fetch = vi.fn(async (input) => {
      const url = new URL(String(input))
      if (url.pathname === '/api/v1/profile') {
        return jsonResponse({ message: 'authentication required' }, 401)
      }
      if (url.pathname === '/api/v1/auth/login') {
        return jsonResponse({ message: 'credentials are invalid' }, 401)
      }
      if (url.pathname === '/api/v1/me') {
        return jsonResponse({ message: 'tenant bearer token is required' }, 401)
      }
      if (url.pathname === '/api/v1/buckets') {
        return jsonResponse({ buckets: [] })
      }
      throw new Error(`unexpected Gateway request: ${url}`)
    })

    wrapper = mount(MaltApp, { attachTo: document.body })
    await signIn(wrapper)

    expect(wrapper.find('.malt-app__auth-form').exists()).toBe(true)
    expect(wrapper.text()).toContain('credentials are invalid')
    expect(wrapper.text()).not.toContain('Your Buckets')
    expect(storedValues(window.localStorage).join('\n')).not.toContain(accountPassword)
    expect(storedValues(window.sessionStorage).join('\n')).not.toContain(accountPassword)
  })

  it('loads the selected Bucket head root and binds browser history to that Bucket and root', async () => {
    const writable = bucket('project-files')
    const requests = installGateway({
      buckets: [writable],
      heads: { [writable.id]: populatedHead(writable.id) }
    })

    wrapper = mount(MaltApp, { attachTo: document.body })
    await signIn(wrapper)
    await openBucket(wrapper, writable.id)

    expect(requests.at(-1).url.pathname).toBe(`/api/v1/buckets/${writable.id}/branches`)
    expect(gatewayState.directoryReads).toHaveLength(1)
    expect(gatewayState.directoryReads[0]).toMatchObject({
      baseURL: 'https://gateway.deweb.world/api',
      bucketID: writable.id,
      apiKey: '',
      root: rootCID,
      path: ''
    })
    expect(wrapper.text()).not.toContain('Using main revision 3.')
    expect(window.location.pathname).toBe(`/${writable.id}`)
    expect(window.history.state).toEqual({
      bucketID: writable.id,
      root: rootCID,
      path: ''
    })

    const staleState = {
      bucketID: 'bkt_another-bucket',
      root: 'stale-root',
      path: 'old/path'
    }
    window.history.pushState(staleState, '', '/bkt_another-bucket/old/path')
    window.dispatchEvent(new PopStateEvent('popstate', { state: staleState }))
    await flushPromises()

    expect(window.location.pathname).toBe('/buckets')
    expect(window.history.state).toEqual({
      bucketID: '',
      root: '',
      path: ''
    })
    expect(gatewayState.directoryReads).toHaveLength(1)
  })

  it('opens an accessible Bucket deep link without putting the root in the URL', async () => {
    const writable = bucket('deep-link')
    const requests = installAccountGateway({
      restored: true,
      buckets: [writable],
      heads: { [writable.id]: populatedHead(writable.id) }
    })
    window.history.replaceState(null, '', `/${writable.id}/folder`)
    gatewayState.directoryEntries = ({ path }) =>
      path ? [] : [{ name: 'folder', type: 'dir' }]

    wrapper = mount(MaltApp, { attachTo: document.body })
    await flushPromises()

    expect(
      requests.filter(
        ({ url }) => url.pathname === `/api/v1/buckets/${writable.id}/branches`
      )
    ).toHaveLength(1)
    expect(wrapper.text()).not.toContain('Your Buckets')
    expect(wrapper.model.bucketID).toBe(writable.id)
    expect(wrapper.model.root).toBe(rootCID)
    expect(wrapper.model.currentPath).toBe('folder')
    expect(window.location.pathname).toBe(`/${writable.id}/folder`)
    expect(window.location.pathname).not.toContain(rootCID)
    expect(window.history.state).toEqual({
      bucketID: writable.id,
      root: rootCID,
      path: 'folder'
    })
    expect(gatewayState.contentReads.map(({ path }) => path)).toEqual(['folder'])
    expect(gatewayState.routeReads).toHaveLength(0)
    expect(gatewayState.directoryReads.map(({ path }) => path)).toEqual([''])
  })

  it('enables a proof-verified deep-link directory before hydrating its Explorer ancestors', async () => {
    const writable = bucket('deep-link-prefetch')
    installAccountGateway({
      restored: true,
      buckets: [writable],
      heads: { [writable.id]: populatedHead(writable.id) }
    })
    const deepPath = 'one/two/three/four'
    window.history.replaceState(null, '', `/${writable.id}/${deepPath}`)
    gatewayState.directoryEntries = ({ path }) => ({
      '': [{ name: 'one', type: 'dir' }],
      one: [{ name: 'two', type: 'dir' }],
      'one/two': [{ name: 'three', type: 'dir' }],
      'one/two/three': [{ name: 'four', type: 'dir' }],
      [deepPath]: [{ name: 'index.md', type: 'file' }]
    })[path] || []
    const contentGate = deferred()
    const verificationGate = deferred()
		const verifierLog = vi.spyOn(console, 'info').mockImplementation(() => {})
    gatewayState.contentGate = async ({ path }) => {
      if (path === deepPath) await contentGate.promise
    }
    gatewayState.verificationGate = async ({ expectedPath }) => {
      if (expectedPath === deepPath) await verificationGate.promise
    }

    wrapper = mount(MaltApp, { attachTo: document.body })
    await new Promise((resolve) => setTimeout(resolve, 0))
    await wrapper.settle()

    expect(gatewayState.requestStarts).toEqual([{ kind: 'target', path: deepPath }])
    expect(gatewayState.contentReads.map(({ path }) => path)).toEqual([deepPath])
    expect(gatewayState.routeReads).toHaveLength(0)
    expect(wrapper.model.currentPath).toBe('')

    contentGate.resolve()
    await new Promise((resolve) => setTimeout(resolve, 0))
    await wrapper.settle()

    expect(gatewayState.requestStarts).toEqual([{ kind: 'target', path: deepPath }])
    expect(gatewayState.routeReads).toHaveLength(0)
    expect(wrapper.model.currentPath).toBe(deepPath)
    expect(wrapper.text()).toContain('index.md')
    expect(wrapper.get('.malt-app__path-activity.is-verification').attributes('title'))
      .toContain('Verifying the current path locally')
    expect(buttonByText(wrapper, 'index.md').attributes('disabled')).toBeDefined()
    expect(buttonByText(wrapper, 'Buckets').attributes('disabled')).toBeUndefined()
    expect(wrapper.model.loadedTreeDirectories[deepPath]).toBeUndefined()
    expect(Object.keys(wrapper.model.loadedTreeDirectories)).toEqual([])

    verificationGate.resolve()
    await flushPromises()

    expect(gatewayState.requestStarts).toEqual([
      { kind: 'target', path: deepPath },
      { kind: 'explorer', path: '' },
      { kind: 'explorer', path: 'one' },
      { kind: 'explorer', path: 'one/two' },
      { kind: 'explorer', path: 'one/two/three' }
    ])
    expect(gatewayState.routeReads).toHaveLength(0)
    expect(wrapper.model.currentPath).toBe(deepPath)
    expect(gatewayState.directoryReads.map(({ path }) => path)).toEqual([
      '',
      'one',
      'one/two',
      'one/two/three'
    ])
    expect(buttonByText(wrapper, 'index.md').attributes('disabled')).toBeUndefined()
    expect(Object.keys(wrapper.model.loadedTreeDirectories)).toEqual([
      deepPath,
      '',
      'one',
      'one/two',
      'one/two/three'
    ])
    expect(wrapper.model.treeRows.map(({ entry }) => entry.path)).toEqual([
      'one',
      'one/two',
      'one/two/three',
      deepPath,
      `${deepPath}/index.md`
    ])
    expect(wrapper.model.pathValidation).toBeNull()
		const timingCall = verifierLog.mock.calls.find(
			([message, details]) =>
				message.includes(`[MALT verifier] /${deepPath} verified`) && details?.path === deepPath
		)
		expect(timingCall).toBeDefined()
		expect(timingCall[1]).toMatchObject({
			source: 'route-content-request',
			outcome: 'verified',
			requestMs: expect.any(Number),
			handoffMs: expect.any(Number),
			verifierQueueMs: expect.any(Number),
			proofMs: expect.any(Number),
			payloadMs: expect.any(Number),
			localVerifyMs: expect.any(Number),
			totalMs: expect.any(Number)
		})
		expect(timingCall[1].totalMs).toBeGreaterThanOrEqual(timingCall[1].requestMs)
		verifierLog.mockRestore()
  })

  it('fails a deep-link directory closed when its current proof fails', async () => {
    const writable = bucket('deep-link-invalid')
    installAccountGateway({
      restored: true,
      buckets: [writable],
      heads: { [writable.id]: populatedHead(writable.id) }
    })
    window.history.replaceState(null, '', `/${writable.id}/test/docs`)
    gatewayState.directoryEntries = ({ path }) => ({
      '': [{ name: 'test', type: 'dir' }],
      test: [{ name: 'docs', type: 'dir' }],
      'test/docs': [{ name: 'untrusted.md', type: 'file' }]
    })[path] || []
    gatewayState.verificationGate = async ({ expectedPath }) => {
      if (expectedPath === 'test/docs') throw new Error('current directory proof failed')
    }

    wrapper = mount(MaltApp, { attachTo: document.body })
    await flushPromises()

    expect(wrapper.text()).not.toContain('untrusted.md')
    expect(wrapper.text()).toContain('current directory proof failed')
    expect(gatewayState.routeReads).toHaveLength(0)
    expect(wrapper.model.pathValidation.status).toBe('failed')
    expect(wrapper.model.loadedTreeDirectories['test/docs']).toBeUndefined()
    expect(buttonByText(wrapper, 'New folder').attributes('disabled')).toBeDefined()
    expect(buttonByText(wrapper, 'Buckets').attributes('disabled')).toBeUndefined()
    expect(window.location.pathname).toBe(`/${writable.id}/test/docs`)
  })

  it('accepts a proof-verified target directory without consulting ancestor entry types', async () => {
    const writable = bucket('deep-link-through-file')
    installAccountGateway({
      restored: true,
      buckets: [writable],
      heads: { [writable.id]: populatedHead(writable.id) }
    })
    window.history.replaceState(null, '', `/${writable.id}/test/docs`)
    gatewayState.directoryEntries = ({ path }) => ({
      '': [{ name: 'test', type: 'file' }],
      'test/docs': [{ name: 'escaped.md', type: 'file' }]
    })[path] || []

    wrapper = mount(MaltApp, { attachTo: document.body })
    await flushPromises()

    expect(gatewayState.contentReads.map(({ path }) => path)).toEqual(['test/docs'])
    expect(gatewayState.routeReads).toHaveLength(0)
    expect(wrapper.text()).toContain('escaped.md')
    expect(wrapper.model.pathValidation).toBeNull()
    expect(buttonByText(wrapper, 'New folder').attributes('disabled')).toBeUndefined()
  })

  it('loads a proof-verified target without requiring cached parent membership', async () => {
    const writable = bucket('cached-parent-validation')
    installGateway({
      buckets: [writable],
      heads: { [writable.id]: populatedHead(writable.id) }
    })
    gatewayState.directoryEntries = ({ path }) => ({
      '': [{ name: 'foo', type: 'dir' }],
      foo: [],
      'foo/missing': [{ name: 'escaped.md', type: 'file' }]
    })[path] || []

    wrapper = mount(MaltApp, { attachTo: document.body })
    await signIn(wrapper)
    await openBucket(wrapper, writable.id)

    await buttonByText(wrapper, 'foo').trigger('click')
    await flushPromises()
    expect(wrapper.model.currentPath).toBe('foo')
    expect(wrapper.model.loadedTreeDirectories['']).toBe(true)
    expect(wrapper.model.loadedTreeDirectories.foo).toBe(true)

    const readsBeforeTarget = gatewayState.directoryReads.length
    await wrapper.model.loadRoot('foo/missing')
    await flushPromises()

    expect(gatewayState.directoryReads.slice(readsBeforeTarget).map(({ path }) => path))
      .toEqual(['foo/missing'])
    expect(wrapper.text()).toContain('escaped.md')
    expect(wrapper.text()).not.toContain('is absent from foo')
    expect(wrapper.model.pathValidation).toBeNull()
    expect(wrapper.model.loadedTreeDirectories['foo/missing']).toBe(true)
    expect(wrapper.model.directoryCache['foo/missing'].map(({ name }) => name))
      .toEqual(['escaped.md'])

		const verifierLog = vi.spyOn(console, 'info').mockImplementation(() => {})
    await wrapper.get('.malt-app__breadcrumb button').trigger('click')
    await flushPromises()

    expect(wrapper.model.currentPath).toBe('')
    expect(wrapper.model.directoryCache['foo/missing'].map(({ name }) => name))
      .toEqual(['escaped.md'])
    expect(wrapper.model.treeRows.map(({ entry }) => entry.path)).toEqual(['foo'])
    expect(wrapper.model.pathValidation).toBeNull()
		const timingCall = verifierLog.mock.calls.find(
			([message, details]) =>
				message.includes('[MALT verifier] / verified') && details?.source === 'directory-request'
		)
		expect(timingCall?.[1]).toMatchObject({
			path: '',
			outcome: 'verified',
			requestMs: expect.any(Number),
			localVerifyMs: expect.any(Number),
			totalMs: expect.any(Number)
		})
		verifierLog.mockRestore()
  })

    it('opens a file deep link only after authenticating its parent manifests', async () => {
    const writable = bucket('deep-link-file')
    const filePath = 'protocol/schemas/authentication-result.schema.json'
    const rootGate = deferred()
    const protocolGate = deferred()
    const schemasGate = deferred()
    const verifiedPaths = []
    installAccountGateway({
      restored: true,
      buckets: [writable],
      heads: { [writable.id]: populatedHead(writable.id) }
    })
    gatewayState.directoryEntries = ({ path }) => ({
      '': [
        { name: 'README.md', type: 'file' },
        { name: 'docs', type: 'dir' },
        { name: 'protocol', type: 'dir' }
      ],
      protocol: [
        { name: 'assets', type: 'dir' },
        { name: 'schemas', type: 'dir' }
      ],
      'protocol/schemas': [
        { name: 'authentication-result.schema.json', type: 'file' },
        { name: 'prooflist.schema.json', type: 'file' }
      ]
    })[path] || []
    gatewayState.routeReadGate = async ({ path }) => {
      if (path === '') await rootGate.promise
      if (path === 'protocol') await protocolGate.promise
      if (path === 'protocol/schemas') await schemasGate.promise
    }
    gatewayState.verificationGate = async ({ expectedPath }) => {
      verifiedPaths.push(expectedPath)
    }
    window.history.replaceState(null, '', `/${writable.id}/${filePath}`)

    wrapper = mount(MaltApp, { attachTo: document.body })
    await vi.waitFor(() => {
      expect(gatewayState.requestStarts).toEqual([
        { kind: 'target', path: filePath },
        { kind: 'ancestor', path: '' }
      ])
    })
    expect(wrapper.model.previewView).toBe(false)
    expect(wrapper.model.pathValidation.status).toBe('pending')
    expect(verifiedPaths).toEqual([])

    rootGate.resolve()
    await vi.waitFor(() => {
      expect(gatewayState.routeReads.map(({ path }) => path)).toEqual(['', 'protocol'])
    })
    expect(wrapper.model.previewView).toBe(false)
    expect(verifiedPaths).toEqual([''])

    protocolGate.resolve()
    await vi.waitFor(() => {
      expect(gatewayState.routeReads.map(({ path }) => path)).toEqual([
        '', 'protocol', 'protocol/schemas'
      ])
    })
    expect(wrapper.model.previewView).toBe(false)
    expect(verifiedPaths).toEqual(['', 'protocol'])

    schemasGate.resolve()
    await vi.waitFor(() => {
      expect(wrapper.model.previewView).toBe(true)
      expect(wrapper.model.interactionBusy).toBe(false)
    })
    expect(wrapper.get('.malt-app__preview').text()).toContain('test file')
    expect(wrapper.model.currentPath).toBe('protocol/schemas')
    expect(wrapper.model.pathValidation).toBeNull()
    expect(gatewayState.contentReads.map(({ path }) => path)).toEqual([filePath])
    expect(gatewayState.directoryReads).toHaveLength(0)
    expect(verifiedPaths).toEqual(expect.arrayContaining([
      '', 'protocol', 'protocol/schemas', filePath
    ]))
    expect(wrapper.model.treeRows.map(({ entry }) => entry.path)).toEqual([
      'docs',
      'protocol',
      'protocol/assets',
      'protocol/schemas',
      filePath,
      'protocol/schemas/prooflist.schema.json',
      'README.md'
    ])
    expect(wrapper.model.treeDirectoryErrors).toEqual({})
    expect(window.location.pathname).toBe(`/${writable.id}/${filePath}`)
  })


  it('keeps target verification independent when an Explorer ancestor is still verifying', async () => {
    const writable = bucket('deep-link-explorer-verifier-priority')
    const directoryPath = 'ancestor/child'
    const explorerAncestorGate = deferred()
    installAccountGateway({
      restored: true,
      buckets: [writable],
      heads: { [writable.id]: populatedHead(writable.id) }
    })
    gatewayState.directoryEntries = ({ path }) => ({
      '': [{ name: 'ancestor', type: 'dir' }],
      ancestor: [{ name: 'child', type: 'dir' }],
      'ancestor/child': [{ name: 'result.json', type: 'file' }]
    })[path] || []
    gatewayState.verificationGate = async ({ expectedPath, provider }) => {
      if (expectedPath === 'ancestor' && provider?.channel === 'explorer') {
        await explorerAncestorGate.promise
      }
    }
    window.history.replaceState(null, '', `/${writable.id}/${directoryPath}`)

    wrapper = mount(MaltApp, { attachTo: document.body })
    await vi.waitFor(() => {
      expect(gatewayState.verificationStarts).toContainEqual({
        path: 'ancestor',
        channel: 'explorer'
      })
    })
    const ancestorRow = wrapper
      .findAll('.malt-app__tree-row')
      .find((candidate) => candidate.text().trim() === 'ancestor')
    expect(ancestorRow.attributes('aria-busy')).toBe('true')
    expect(wrapper.model.interactionBusy).toBe(false)

    await ancestorRow.get('.malt-app__tree-link').trigger('click')
    await vi.waitFor(() => {
      expect(gatewayState.verificationStarts).toContainEqual({
        path: 'ancestor',
        channel: 'default'
      })
    })

    expect(wrapper.model.currentPath).toBe('ancestor')
    expect(wrapper.model.pathValidation).toBeNull()
    expect(wrapper.model.interactionBusy).toBe(false)
    expect(wrapper.model.loadedTreeDirectories.ancestor).toBe(true)
    expect(loadBrowserVerifier.mock.calls.map(([options]) => options.channel || 'default'))
      .toContain('explorer')

    explorerAncestorGate.resolve()
    await flushPromises()
    expect(wrapper.model.currentPath).toBe('ancestor')
    expect(wrapper.model.treeDirectoryErrors).toEqual({})
  })

  it('isolates Explorer ancestor failures from verified content and resumes hydration on retry', async () => {
    const writable = bucket('deep-link-explorer-retry')
    const directoryPath = 'protocol/schemas'
    let failProtocol = true
    installAccountGateway({
      restored: true,
      buckets: [writable],
      heads: { [writable.id]: populatedHead(writable.id) }
    })
    gatewayState.directoryEntries = ({ path }) => ({
      '': [
        { name: 'docs', type: 'dir' },
        { name: 'protocol', type: 'dir' }
      ],
      protocol: [{ name: 'schemas', type: 'dir' }],
      'protocol/schemas': [{ name: 'result.json', type: 'file' }]
    })[path] || []
    gatewayState.directoryGate = async ({ path }) => {
      if (path === 'protocol' && failProtocol) {
        throw new Error('protocol Explorer hydration failed')
      }
    }
    window.history.replaceState(null, '', `/${writable.id}/${directoryPath}`)

    wrapper = mount(MaltApp, { attachTo: document.body })
    await vi.waitFor(() => {
      expect(wrapper.model.treeDirectoryErrors.protocol)
        .toContain('protocol Explorer hydration failed')
    })

    expect(wrapper.model.currentPath).toBe(directoryPath)
    expect(wrapper.model.previewView).toBe(false)
    expect(wrapper.model.pathValidation).toBeNull()
    expect(wrapper.model.error).toBe('')
    expect(wrapper.model.interactionBusy).toBe(false)
    expect(wrapper.model.directoryCache[''].map(({ name }) => name)).toEqual([
      'docs',
      'protocol'
    ])
    const failedProtocolRow = wrapper
      .findAll('.malt-app__tree-row')
      .find((candidate) => candidate.text().trim() === 'protocol')
    expect(failedProtocolRow.classes()).toContain('has-load-error')
    expect(failedProtocolRow.attributes('title')).toContain('protocol Explorer hydration failed')
    expect(failedProtocolRow.get('.malt-app__tree-toggle').attributes('aria-label'))
      .toBe('Retry loading protocol')

    failProtocol = false
    await failedProtocolRow.get('.malt-app__tree-toggle').trigger('click')
    await vi.waitFor(() => {
      expect(wrapper.model.loadedTreeDirectories.protocol).toBe(true)
      expect(wrapper.model.treeDirectoryLoading.protocol).toBeUndefined()
    })

    expect(wrapper.model.treeDirectoryErrors).toEqual({})
    expect(wrapper.model.treeRows.map(({ entry }) => entry.path)).toEqual([
      'docs',
      'protocol',
      'protocol/schemas',
      `${directoryPath}/result.json`
    ])
    expect(gatewayState.requestStarts).toEqual([
      { kind: 'target', path: directoryPath },
      { kind: 'explorer', path: '' },
      { kind: 'explorer', path: 'protocol' },
      { kind: 'explorer', path: 'protocol' }
    ])
    expect(gatewayState.contentReads.map(({ path }) => path)).toEqual([directoryPath])
  })

  it('discards late Explorer hydration after navigation changes', async () => {
    const writable = bucket('deep-link-explorer-stale')
    const directoryPath = 'old/path'
    const staleRootGate = deferred()
    let rootRequestCount = 0
    installAccountGateway({
      restored: true,
      buckets: [writable],
      heads: { [writable.id]: populatedHead(writable.id) }
    })
    gatewayState.directoryEntries = ({ path }) => ({
      '': [{ name: 'replacement', type: 'dir' }],
      replacement: [{ name: 'current.txt', type: 'file' }]
    })[path] || []
    gatewayState.directoryGate = async ({ path }) => {
      if (path !== '') return
      rootRequestCount += 1
      if (rootRequestCount === 1) await staleRootGate.promise
    }
    window.history.replaceState(null, '', `/${writable.id}/${directoryPath}`)

    wrapper = mount(MaltApp, { attachTo: document.body })
    await vi.waitFor(() => {
      expect(rootRequestCount).toBe(1)
    })
    expect(wrapper.model.currentPath).toBe(directoryPath)
    expect(wrapper.model.previewView).toBe(false)

    await wrapper.model.loadRoot('', { syncURL: false })

    expect(rootRequestCount).toBe(2)
    expect(wrapper.model.currentPath).toBe('')
    expect(wrapper.model.loadedTreeDirectories['']).toBe(true)
    expect(wrapper.model.treeDirectoryLoading['']).toBeUndefined()
    expect(wrapper.get('.malt-app__sidebar-root').attributes('aria-busy')).toBe('false')

    staleRootGate.resolve()
    await flushPromises()

    expect(wrapper.model.loadedTreeDirectories['']).toBe(true)
    expect(wrapper.model.directoryCache[''].map(({ name }) => name))
      .toEqual(['replacement'])
    expect(wrapper.model.treeDirectoryLoading).toEqual({})
    expect(wrapper.model.treeDirectoryErrors['']).toBeUndefined()
    expect(wrapper.get('.malt-app__sidebar-root').attributes('aria-busy')).toBe('false')
  })

  it('uses authenticated parent manifests to identify a file deep link', async () => {
    const writable = bucket('deep-link-file-manifest')
    installAccountGateway({
      restored: true,
      buckets: [writable],
      heads: { [writable.id]: populatedHead(writable.id) }
    })
    window.history.replaceState(null, '', `/${writable.id}/report.txt`)
    gatewayState.directoryEntries = ({ path }) =>
      path ? [] : [{ name: 'report.txt', type: 'file' }]

    wrapper = mount(MaltApp, { attachTo: document.body })
    await flushPromises()

    expect(gatewayState.contentReads.map(({ path }) => path)).toEqual(['report.txt'])
    expect(gatewayState.routeReads.map(({ path }) => path)).toEqual([''])
    expect(gatewayState.directoryReads).toHaveLength(0)
    expect(wrapper.model.currentPath).toBe('')
    expect(wrapper.model.previewView).toBe(true)
    expect(wrapper.get('.malt-app__preview').text()).toContain('test file')
    expect(wrapper.model.pathValidation).toBeNull()
    expect(window.location.pathname).toBe(`/${writable.id}/report.txt`)
  })

  it('keeps directory navigation stable across Explorer clicks, refresh, and remount', async () => {
    const writable = bucket('stable-navigation')
    const requests = installAccountGateway({
      restored: true,
      buckets: [writable],
      heads: { [writable.id]: populatedHead(writable.id) }
    })
    gatewayState.directoryEntries = ({ path }) => (path ? [] : ['folder'])

    wrapper = mount(MaltApp, { attachTo: document.body })
    await flushPromises()
    await openBucket(wrapper, writable.id)

    const filesButton = buttonByText(wrapper, 'Files')
    expect(filesButton.attributes('aria-current')).toBe('page')
    const readsBeforeRootClick = {
      content: gatewayState.contentReads.length,
      directory: gatewayState.directoryReads.length
    }
    await filesButton.trigger('click')
    await flushPromises()

    expect(gatewayState.contentReads).toHaveLength(readsBeforeRootClick.content)
    expect(gatewayState.directoryReads).toHaveLength(readsBeforeRootClick.directory)
    const folderLink = wrapper
      .findAll('.malt-app__tree-link')
      .find((candidate) => candidate.text().trim() === 'folder')
    expect(folderLink).toBeDefined()
    await folderLink.trigger('click')
    await flushPromises()

    expect(window.location.pathname).toBe(`/${writable.id}/folder`)
    expect(wrapper.model.currentPath).toBe('folder')
    expect(filesButton.attributes('aria-current')).toBeUndefined()

    const readsBeforeCurrentPathClick = {
      content: gatewayState.contentReads.length,
      directory: gatewayState.directoryReads.length
    }
    await folderLink.trigger('click')
    await flushPromises()

    expect(gatewayState.contentReads).toHaveLength(readsBeforeCurrentPathClick.content)
    expect(gatewayState.directoryReads).toHaveLength(readsBeforeCurrentPathClick.directory)
    expect(window.location.pathname).toBe(`/${writable.id}/folder`)

    const directoryReadsBeforeRefresh = gatewayState.directoryReads.length
    const contentReadsBeforeRefresh = gatewayState.contentReads.length
    await buttonByText(wrapper, 'Refresh files').trigger('click')
    await flushPromises()

    expect(
      requests.filter(
        ({ url }) => url.pathname === `/api/v1/buckets/${writable.id}/branches`
      )
    ).toHaveLength(2)
    const refreshDirectoryReads = gatewayState.directoryReads.slice(directoryReadsBeforeRefresh)
    const refreshContentReads = gatewayState.contentReads.slice(contentReadsBeforeRefresh)
    expect(refreshContentReads.map(({ path }) => path)).toEqual(['folder'])
    expect(refreshDirectoryReads.map(({ path }) => path)).toEqual([''])
    expect(refreshDirectoryReads[0]).toMatchObject({
      bucketID: writable.id,
      root: rootCID,
      path: ''
    })
    expect(wrapper.model.currentPath).toBe('folder')
    expect(window.location.pathname).toBe(`/${writable.id}/folder`)

    wrapper.unmount()
    wrapper = undefined
    wrapper = mount(MaltApp, { attachTo: document.body })
    await flushPromises()

    expect(wrapper.model.currentPath).toBe('folder')
    expect(window.location.pathname).toBe(`/${writable.id}/folder`)

    await buttonByText(wrapper, 'Files').trigger('click')
    await flushPromises()

    expect(wrapper.model.currentPath).toBe('')
    expect(window.location.pathname).toBe(`/${writable.id}`)
    expect(buttonByText(wrapper, 'Files').attributes('aria-current')).toBe('page')
  })

  it('preserves a directory collapse while its children are still loading', async () => {
    const writable = bucket('explorer-collapse-during-load')
    const folderGate = deferred()
    installGateway({
      buckets: [writable],
      heads: { [writable.id]: populatedHead(writable.id) }
    })
    gatewayState.directoryEntries = ({ path }) => ({
      '': [{ name: 'folder', type: 'dir' }],
      folder: [{ name: 'child.txt', type: 'file' }]
    })[path] || []
    gatewayState.directoryGate = async ({ path }) => {
      if (path === 'folder') await folderGate.promise
    }

    wrapper = mount(MaltApp, { attachTo: document.body })
    await signIn(wrapper)
    await openBucket(wrapper, writable.id)

    const folderRow = wrapper
      .findAll('.malt-app__tree-row')
      .find((candidate) => candidate.text().trim() === 'folder')
    const folderToggle = folderRow.get('.malt-app__tree-toggle')
    void folderToggle.trigger('click')
    await vi.waitFor(() => {
      expect(gatewayState.directoryReads.map(({ path }) => path)).toContain('folder')
      expect(wrapper.model.treeDirectoryLoading.folder).toBeTruthy()
    })
    expect(wrapper.model.treeExpanded.folder).toBe(true)

    await folderToggle.trigger('click')
    expect(wrapper.model.treeExpanded.folder).toBe(false)

    folderGate.resolve()
    await vi.waitFor(() => {
      expect(wrapper.model.loadedTreeDirectories.folder).toBe(true)
      expect(wrapper.model.treeDirectoryLoading.folder).toBeUndefined()
    })

    expect(wrapper.model.treeExpanded.folder).toBe(false)
    expect(wrapper.model.directoryCache.folder.map(({ path }) => path))
      .toEqual(['folder/child.txt'])
    expect(wrapper.model.treeRows.map(({ entry }) => entry.path))
      .toEqual(['folder'])
  })

  it('does not resolve child metadata while opening or switching Buckets', async () => {
    const first = bucket('bucket-a')
    const second = bucket('bucket-b')
    installGateway({
      buckets: [first, second],
      heads: {
        [first.id]: populatedHead(first.id),
        [second.id]: { ...populatedHead(second.id), root: candidateCID }
      }
    })
    gatewayState.directoryEntries = ['shared']
    wrapper = mount(MaltApp, { attachTo: document.body })
    await signIn(wrapper)
    await openBucket(wrapper, first.id)
    expect(gatewayState.statReads).toHaveLength(0)
    expect(gatewayState.contentReads).toHaveLength(0)

    await openPicker(wrapper)
    await openBucket(wrapper, second.id)
    await flushPromises()
    expect(gatewayState.statReads).toHaveLength(0)
    expect(gatewayState.contentReads).toHaveLength(0)
    expect(wrapper.text()).not.toContain('stale Bucket stat failed')
  })

  it('keeps Explorer unknown-entry stat local and discards it after navigation', async () => {
    const writable = bucket('explorer-unknown-stat')
    const statGate = deferred()
    installGateway({
      buckets: [writable],
      heads: { [writable.id]: populatedHead(writable.id) }
    })
    gatewayState.directoryEntries = ({ path }) => ({
      '': [
        { name: 'mystery', type: '' },
        { name: 'replacement', type: 'dir' }
      ],
      replacement: [{ name: 'current.txt', type: 'file' }]
    })[path] || []
    gatewayState.statGate = async () => statGate.promise

    wrapper = mount(MaltApp, { attachTo: document.body })
    await signIn(wrapper)
    await openBucket(wrapper, writable.id)

    const unknownEntry = wrapper.model.treeRows
      .find(({ entry }) => entry.path === 'mystery').entry
    const pendingStat = wrapper.model.toggleTreeDirectory(unknownEntry)
    await vi.waitFor(() => {
      expect(gatewayState.statReads).toHaveLength(1)
    })

    expect(wrapper.model.interactionBusy).toBe(false)
    expect(wrapper.model.error).toBe('')
    expect(wrapper.model.treeDirectoryLoading.mystery).toBeTruthy()
    const mysteryRow = wrapper
      .findAll('.malt-app__tree-row')
      .find((candidate) => candidate.text().trim() === 'mystery')
    expect(mysteryRow.attributes('aria-busy')).toBe('true')

    await wrapper.model.loadRoot('replacement', { syncURL: false })
    expect(wrapper.model.currentPath).toBe('replacement')
    expect(wrapper.model.treeDirectoryLoading).toEqual({})

    statGate.resolve()
    await pendingStat
    await flushPromises()

    expect(wrapper.model.directoryCache['']
      .find(({ path }) => path === 'mystery').kind).toBe('unknown')
    expect(wrapper.model.treeDirectoryLoading).toEqual({})
    expect(wrapper.model.treeDirectoryErrors).toEqual({})
    expect(wrapper.model.error).toBe('')
  })

  it('opens an unresolved cached child with one authenticated content read and no stat request', async () => {
    const writable = bucket('single-read-navigation')
    installGateway({
      buckets: [writable],
      heads: { [writable.id]: populatedHead(writable.id) }
    })
    gatewayState.directoryEntries = ({ path }) =>
      path ? [] : [{ name: 'folder', type: '' }]

    wrapper = mount(MaltApp, { attachTo: document.body })
    await signIn(wrapper)
    await openBucket(wrapper, writable.id)

    expect(gatewayState.contentReads).toHaveLength(0)
    expect(gatewayState.statReads).toHaveLength(0)

    const folderLink = wrapper
      .findAll('.malt-app__tree-link')
      .find((candidate) => candidate.text().trim() === 'folder')
    expect(folderLink).toBeDefined()
    await folderLink.trigger('click')
    await flushPromises()

    expect(gatewayState.contentReads).toHaveLength(1)
    expect(gatewayState.contentReads[0]).toMatchObject({
      bucketID: writable.id,
      root: rootCID,
      path: 'folder'
    })
    expect(gatewayState.statReads).toHaveLength(0)
    expect(window.location.pathname).toBe(`/${writable.id}/folder`)
  })

  it('enforces Bucket state and role at every upload entry point', async () => {
    const reader = bucket('reader-active', 'reader')
    const readOnlyWriter = bucket('writer-read-only', 'writer', 'read_only')
    const writer = bucket('writer-active')
    const archived = bucket('owner-archived', 'owner', 'archived')
    const buckets = [reader, readOnlyWriter, writer, archived]
    const requests = installGateway({
      buckets,
      heads: Object.fromEntries(buckets.map(({ id }) => [id, emptyHead(id)]))
    })

    wrapper = mount(MaltApp, { attachTo: document.body })
    await signIn(wrapper)

    expect(bucketCard(wrapper, archived.id).attributes('disabled')).toBeDefined()
    await bucketCard(wrapper, archived.id).trigger('click')
    await flushPromises()
    expect(requests.filter(({ url }) => url.pathname.endsWith('/branches'))).toHaveLength(0)

    await openBucket(wrapper, reader.id)
    expect(wrapper.text()).toContain('This Bucket is empty')
    expect(wrapper.find('input[type="file"]').exists()).toBe(false)
    expect(wrapper.text()).not.toContain('Drop files to add them to this Bucket')
    expect(
      wrapper.findAll('button').some((candidate) => candidate.text().trim() === 'New folder')
    ).toBe(false)
    expect(dispatchFileDrag('dragenter').dropEffect).toBe('none')
    expect(wrapper.get('.malt-app__dropzone').attributes('style')).toContain('display: none')

    await openPicker(wrapper)
    await openBucket(wrapper, readOnlyWriter.id)
    expect(dispatchFileDrag('dragenter').dropEffect).toBe('none')
    expect(wrapper.get('.malt-app__dropzone').attributes('style')).toContain('display: none')

    await openPicker(wrapper)
    await openBucket(wrapper, writer.id)
    expect(buttonByText(wrapper, 'New folder').attributes('disabled')).toBeUndefined()
    expect(dispatchFileDrag('dragenter').dropEffect).toBe('copy')
    await wrapper.settle()
    expect(wrapper.get('.malt-app__dropzone').attributes('style') || '').not.toContain(
      'display: none'
    )
    dispatchFileDrag('dragend')

    writer.state = 'archived'
    await openPicker(wrapper)
    await buttonByText(wrapper, 'Refresh list').trigger('click')
    await flushPromises()
    expect(wrapper.text()).toContain('previously selected Bucket is archived')
    expect(wrapper.find('.malt-app__main').exists()).toBe(false)
    expect(bucketCard(wrapper, writer.id).attributes('disabled')).toBeDefined()
  })

  it('locks the captured upload target while an asynchronous directory drop is enumerated', async () => {
    const writable = bucket('writer-active')
    installGateway({
      buckets: [writable],
      heads: { [writable.id]: emptyHead(writable.id) }
    })

    wrapper = mount(MaltApp, { attachTo: document.body })
    await signIn(wrapper)
    await openBucket(wrapper, writable.id)

    let finishEnumeration
    const directory = {
      name: 'slow-folder',
      isDirectory: true,
      isFile: false,
      createReader: () => ({
        readEntries: (resolve) => {
          finishEnumeration = resolve
        }
      })
    }
    dispatchFileDrop({
      types: ['Files'],
      dropEffect: '',
      files: [],
      items: [{ webkitGetAsEntry: () => directory }]
    })
    await wrapper.settle()

    expect(finishEnumeration).toBeTypeOf('function')
		expect(wrapper.text()).toContain('Scanning dropped files…')
    expect(buttonByText(wrapper, 'Buckets').attributes('disabled')).toBeDefined()
    expect(window.history.state.bucketID).toBe(writable.id)

    finishEnumeration([])
    await flushPromises()
    expect(buttonByText(wrapper, 'Buckets').attributes('disabled')).toBeUndefined()
    expect(gatewayState.uploadCalls).toHaveLength(0)
  })

  it('keeps a saved conflict off the next upload and allows main to advance', async () => {
    const writable = bucket('writer-active')
    installGateway({ buckets: [writable], heads: { [writable.id]: populatedHead(writable.id) } })
    wrapper = mount(MaltApp, { attachTo: document.body })
    await signIn(wrapper)
    await openBucket(wrapper, writable.id)
    await flushPromises()
    for (const [status, path] of [['branched', 'first.txt'], ['fast_forward', 'next.txt']]) {
      gatewayState.pushStatus = status
      dispatchFileDrop({ types: ['Files'], items: [], files: [new File(['hello'], path)] })
      await flushPromises()
    }
    expect(gatewayState.pushCalls).toHaveLength(2)
    expect(gatewayState.materializeCalls[1].intents.map(intent => intent.path)).toEqual(['next.txt'])
    expect(storedValues(window.localStorage).join(' ')).not.toContain('conflicts/bernard/web-test')
  })

  it('keeps candidate navigation locked through delayed current-directory reads and preserves branched uploads', async () => {
    const writable = bucket('writer-active')
    installGateway({
      buckets: [writable],
      heads: { [writable.id]: populatedHead(writable.id) }
    })
    gatewayState.directoryEntries = ({ path }) => (path ? [] : ['folder'])

    wrapper = mount(MaltApp, { attachTo: document.body })
    await signIn(wrapper)
    await openBucket(wrapper, writable.id)
    await flushPromises()

    const folderLink = wrapper
      .findAll('.malt-app__tree-link')
      .find((candidate) => candidate.text().trim() === 'folder')
    expect(folderLink).toBeDefined()
    await folderLink.trigger('click')
    await flushPromises()
    expect(window.location.pathname).toBe(`/${writable.id}/folder`)

    gatewayState.pushStatus = 'branched'
    dispatchFileDrop({
      types: ['Files'],
      dropEffect: '',
      items: [],
      files: [new File(['hello'], 'note.txt', { type: 'text/plain' })]
    })
    await flushPromises()

    expect(gatewayState.uploadCalls).toHaveLength(1)
    expect(gatewayState.materializeCalls[0]).toMatchObject({
      bucketID: writable.id,
      root: rootCID
    })
    expect(gatewayState.uploadCalls[0].files[0].path).toBe('folder/note.txt')
    expect(gatewayState.pushCalls).toHaveLength(1)
    expect(wrapper.text()).toContain('preserved the queued transaction')
    expect(wrapper.text()).toContain('conflicts/bernard/web-test')
    expect(storedValues(window.localStorage).join('\n')).not.toContain('conflicts/bernard/web-test')
		await vi.waitFor(() => {
			expect(writerState.runtimes[0].closeAuthentication).toHaveBeenCalledWith('kzg')
		})

    const currentDirectoryGate = deferred()
    let currentDirectoryReadBlocked = false
    gatewayState.directoryGate = async (request) => {
      if (
        !currentDirectoryReadBlocked &&
        request.root === candidateCID &&
        request.path === 'folder'
      ) {
        currentDirectoryReadBlocked = true
        await currentDirectoryGate.promise
      }
    }

    await buttonByText(wrapper, 'Open conflict candidate').trigger('click')
    await flushPromises()
    expect(currentDirectoryReadBlocked).toBe(true)
    expect(
      gatewayState.directoryReads.some(
        (request) => request.root === candidateCID && request.path === 'folder'
      )
    ).toBe(true)
    expect(buttonByText(wrapper, 'Buckets').attributes('disabled')).toBeUndefined()

    currentDirectoryGate.resolve()
    await flushPromises()
    expect(buttonByText(wrapper, 'Buckets').attributes('disabled')).toBeUndefined()
    expect(window.location.pathname).toBe(`/${writable.id}/folder`)
    expect(window.history.state).toEqual({
      bucketID: writable.id,
      root: candidateCID,
      path: 'folder'
    })
  })

  it('never renders the managed API-key login or persists account credentials', async () => {
    const writable = bucket('private-files')
    installGateway({
      buckets: [writable],
      heads: { [writable.id]: populatedHead(writable.id) }
    })

    wrapper = mount(MaltApp, { attachTo: document.body })
    await signIn(wrapper)
    await openBucket(wrapper, writable.id)

    expect(storedValues(window.localStorage).join('\n')).not.toContain(accountPassword)
    expect(storedValues(window.sessionStorage).join('\n')).not.toContain(accountPassword)
    expect(JSON.stringify(window.history.state)).not.toContain(accountPassword)
    expect(wrapper.find('input[type="password"]').exists()).toBe(false)

    await wrapper.get('button[aria-label="Account menu"]').trigger('click')
    expect(wrapper.get('.malt-app__account-popover').text()).toContain('Profile')
    expect(wrapper.get('.malt-app__account-popover').text()).not.toContain('Administration')
    const signOutButton = wrapper
      .findAll('.malt-app__account-popover button')
      .find((candidate) => candidate.text().trim() === 'Sign out')
    expect(signOutButton).toBeDefined()
    await signOutButton.trigger('click')

    expect(wrapper.find('input[type="password"]').exists()).toBe(true)
    expect(wrapper.text()).not.toContain('Use API key')
    expect(window.localStorage.length).toBe(0)
    expect(window.sessionStorage.length).toBe(0)
  })
})
