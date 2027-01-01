import { inlineRawBytes } from './inline-raw.mjs'
import { CID } from 'multiformats/cid'
import { sha256 } from 'multiformats/hashes/sha2'
import * as sdk from '@dewebprotocol/malt'
import { normalizeUnixFSLayout, unixFSLayoutFlatV1 } from './unixfs-layout.mjs'
import { maltRootLayoutFromCID, maltRootPrefix, maltRootPositional } from './malt-root.mjs'

const profile = 'malt.authentication/5'
const text = new TextEncoder()
const cidText = (v) => CID.parse(typeof v === 'string' ? v : v?.['/']).toString()
const same = (a, b) => CID.parse(cidText(a)).equals(CID.parse(cidText(b)))
const label = (name) => (btoa(String.fromCharCode(...text.encode(name))))
function steps(path) {
  if (!path) return []
  const parts = String(path).split('/')
  if (parts.some((p) => !p || p === '.' || p === '..' || p.startsWith('@') || p.includes('\0'))) throw new Error('invalid UnixFS path')
  return parts.map(label)
}
function request(root, path, payload = false, layout = unixFSLayoutFlatV1) {
  const selected = cidText(root), descriptor = maltRootLayoutFromCID(CID.parse(selected))
  if (!descriptor || descriptor.version !== 0) throw new Error('unsupported authentication Root')
  const segments = steps(path)
  const querySteps = normalizeUnixFSLayout(layout) === unixFSLayoutFlatV1 && segments.length ? [label(String(path))] : segments
  return { profile, root: selected, steps: [...querySteps, ...(payload ? ['QHBheWxvYWQ='] : [])], operation: 'resolve' }
}
class UnixFSAbsenceEvidence extends Error {
  constructor(request, result) {
    super('UnixFS lookup requires local proof verification')
    this.request = request
    this.result = result
  }
}

// Use the Console's leased verifier only when a lookup ends at a missing step.
// The request was built from the caller's root, layout and path before the query.
export async function withVerifiedUnixFSAbsence(operation, withVerifier, signal) {
  try {
    return await operation(signal)
  } catch (error) {
    if (!(error instanceof UnixFSAbsenceEvidence)) throw error
    const { request, result } = error
    await withVerifier(signal, provider => verify(request, result, { provider, signal }))
    signal?.throwIfAborted()
    const step = Number(result.absent_step)
    const payloadMissing = request.steps[step] === 'QHBheWxvYWQ='
    if (payloadMissing) {
      const parent = step === 0 ? request.root : result.traversal.results[step - 1].target
      if (maltRootLayoutFromCID(CID.parse(cidText(parent)))?.layout !== maltRootPrefix) {
        throw new Error('UnixFS payload projection requires an authenticated Map')
      }
    }
    throw new Error(payloadMissing ? 'UnixFS payload binding is absent (verified locally)' : 'UnixFS path is absent (verified locally)')
  }
}

async function queryLocation(query, selected) {
  const result = await query(selected)
  if (result.absent_step != null) throw new UnixFSAbsenceEvidence(selected, result)
  return result
}

export async function authenticationLocation({ root, path, query, layout = unixFSLayoutFlatV1 }) {
  const nodeRequest = request(root, path, false, layout)
  const nodeResult = await queryLocation(query, nodeRequest)
  const key = cidText(nodeResult.resolved)
  const targetLayout = maltRootLayoutFromCID(CID.parse(key))
  const targetKind = targetLayout?.layout === maltRootPrefix ? 'prefix' : targetLayout?.layout === maltRootPositional ? 'positional' : 'raw'
  const payloadRequest = targetKind === 'prefix' ? request(root, path, true, layout) : null
  const payloadResult = payloadRequest ? await queryLocation(query, payloadRequest) : null
  const payload = payloadResult ? cidText(payloadResult.resolved) : key
  const payloadKind = maltRootLayoutFromCID(CID.parse(payload))?.layout === maltRootPositional ? 'positional' : 'raw'
  return { key, payload, targetKind, payloadKind, storageKind: targetKind, request: nodeRequest, result: nodeResult,
    payloadRequest, payloadResult, authentication: { node: { request: nodeRequest, result: nodeResult }, ...(payloadRequest ? { payload: { request: payloadRequest, result: payloadResult } } : {}) } }
}
function integer(v) { const n = Number(v); if (!Number.isSafeInteger(n) || n < 0) throw new Error('unsafe authenticated length'); return n }
function parseRange(value) {
  if (!value) return null
  const m = /^bytes=(\d+)-(\d+)$/.exec(value)
  if (!m) throw new Error('authenticated ranges require explicit inclusive byte bounds')
  const start = integer(m[1]), end = integer(m[2]) + 1
  if (!Number.isSafeInteger(end) || end < start) throw new Error('invalid range')
  return { start, end }
}
async function checkedBlock(get, target, metadata) {
  const cid = CID.parse(cidText(target))
  if (cid.multihash.code === 0) {
    // Existing chunk metadata is an independent, canonical JSON document.
    if (metadata && cid.code === 0x55) return cid.multihash.digest.slice()
    throw new Error('Inline raw bytes require a direct Map file')
  }
  const bytes = await get(cid.toString())
  if (!(bytes instanceof Uint8Array) || !CID.createV1(cid.code, await sha256.digest(bytes)).equals(cid)) throw new Error('payload CID mismatch')
  return bytes
}
export async function readAuthenticatedContent({ root, path, range, query, get, local, layout = unixFSLayoutFlatV1 }) {
  const location = local
    ? { ...local, authentication: { source: 'Writer ArcSet', root, path, target: local.key, payload: local.payload } }
    : await authenticationLocation({ root, path, query, layout })
  const requested = parseRange(range), evidenceBlocks = new Map()
  const pendingBlocks = new Map()
  const blocks = (target) => {
    const key = cidText(target)
    if (!pendingBlocks.has(key)) pendingBlocks.set(key, checkedBlock(get, target, false).then((value) => { evidenceBlocks.set(key, value); return value }))
    return pendingBlocks.get(key)
  }
  let bytes, total, start = requested?.start ?? 0, end
  if (location.payloadKind === 'positional') {
    const metaQuery = { profile, root: location.payload, steps: [], operation: 'range', start: '0', end: '0' }
    const metaResult = await query(metaQuery)
    location.authentication.metadata = { request: metaQuery, result: metaResult }
    const metadata = metaResult.range?.metadata
    if (CID.parse(cidText(metadata?.payload_cid)).code !== 0x55) throw new Error('chunk metadata requires raw JSON content')
    const metadataBytes = await checkedBlock(get, metadata.payload_cid, true)
    const geometry = decodeChunkMetadata(metadataBytes, metadata.count)
    evidenceBlocks.set(cidText(metadata.payload_cid), metadataBytes)
    total = geometry.total; const width = geometry.width
    end = requested?.end ?? total
    if (end < start || end > total || end - start > 64 * 1024 * 1024) throw new Error('invalid or excessive authenticated range')
    const first = end === start ? 0 : Math.floor(start / width), count = end === start ? 0 : Math.floor((end - 1) / width) - first + 1
    if (count > 65536) throw new Error('excessive range segment count')
    const q = { profile, root: location.payload, steps: [], operation: 'range', start: String(first), end: String(first + count) }
    const result = await query(q)
    location.authentication.range = { request: q, result }
    if (result.range?.metadata?.count !== metadata.count || !same(result.range?.metadata?.payload_cid, metadata.payload_cid)) throw new Error('range metadata changed')
    const segments = result.range?.segments
    if (!Array.isArray(segments) || count !== segments.length) throw new Error('incorrect range segment count')
    bytes = new Uint8Array(end - start)
    let next = 0
    await Promise.all(Array.from({ length: Math.min(8, count) }, async () => {
      while (next < count) {
        const i = next++, part = await blocks(segments[i].target), offset = (first + i) * width
        if (part.length !== Math.min(width, total - offset)) throw new Error('payload length differs from authenticated metadata')
        const lo = Math.max(start, offset), hi = Math.min(end, offset + part.length)
        bytes.set(part.subarray(lo - offset, hi - offset), lo - start)
      }
    }))
  } else {
    const inline = inlineRawBytes(location.payload)
    if (inline && (!path || location.targetKind !== 'raw' || location.key !== location.payload)) {
      throw new Error('Inline raw bytes require a direct Map file')
    }
    const full = inline ?? await blocks(location.payload)
    total = full.length
    end = requested?.end ?? total
    if (start > end || end > total) throw new Error('range exceeds payload')
    bytes = full.slice(start, end)
  }
  return { ...location, bytes, body: new TextDecoder().decode(bytes), evidenceBlocks, requestedRange: range || '',
    contentType: 'application/octet-stream', contentRange: requested ? `bytes ${start}-${end - 1}/${total}` : '', status: requested ? 206 : 200 }
}
async function verify(request, result, options) {
  const checked = await sdk.verifyAuthenticationLocally({ ...options, request, result })
  options.signal?.throwIfAborted()
  if (!checked.valid) throw new Error(checked.error || 'typed authentication proof failed')
  return checked
}
export async function verifyAuthenticatedStat({ stat, expectedRoot, expectedPath, ...options }) {
  const q = request(expectedRoot, expectedPath, false, options.layout)
  const valid = await verify(q, stat.authentication?.node?.result, options)
  if (!same(stat.authentication.node.result.resolved, stat.key)) throw new Error('typed path target changed')
  const requiresPayload = maltRootLayoutFromCID(CID.parse(stat.key))?.layout === maltRootPrefix
  if (requiresPayload !== Boolean(stat.authentication.payload)) throw new Error('typed path has an incorrect payload projection')
  if (requiresPayload) {
    await verify(request(expectedRoot, expectedPath, true, options.layout), stat.authentication.payload.result, options)
    if (!same(stat.authentication.payload.result.resolved, stat.payload)) throw new Error('typed payload target changed')
  } else if (!same(stat.payload, stat.key)) throw new Error('unbound typed payload')
  if (inlineRawBytes(stat.payload)) {
    const parent = q.steps.length === 1 ? q.root : stat.authentication.node.result.traversal?.results?.at(-2)?.target
    if (requiresPayload || !q.steps.length || !parent ||
        maltRootLayoutFromCID(CID.parse(cidText(parent)))?.layout !== maltRootPrefix) {
      throw new Error('Inline raw bytes require a direct Map file')
    }
  }
  return valid
}
export async function verifyAuthenticatedContent({ payload, expectedRoot, expectedPath, onPayloadVerification, ...options }) {
  // Only the in-memory cache supplies this binding, independently of the
  // payload. Neither a server flag nor a serialized UI badge conveys trust.
  const { local } = options
  if (local) {
    if (local.root !== expectedRoot || local.path !== (expectedPath || '') || local.layout !== options.layout ||
        local.key !== payload.key || local.payload !== payload.payload || local.targetKind !== payload.targetKind ||
        local.payloadKind !== payload.payloadKind || !['raw', 'positional'].includes(local.payloadKind)) {
      throw new Error('Writer binding does not match the selected path or payload')
    }
  } else {
    await verifyAuthenticatedStat({ stat: payload, expectedRoot, expectedPath, ...options })
  }
  const measured = maltRootLayoutFromCID(CID.parse(payload.payload))?.layout === maltRootPositional
  if (measured !== Boolean(payload.authentication.range)) throw new Error('typed content has incorrect range evidence')
  if (measured && !payload.authentication.metadata) throw new Error('missing file metadata evidence')
  onPayloadVerification?.()
  // Reconstruct from verified CIDs/metadata again; never trust a display buffer.
  const reconstructed = await readAuthenticatedContent({ root: expectedRoot, path: expectedPath, layout: options.layout, range: payload.requestedRange, local,
    query: async (q) => {
      if (q.operation === 'range') {
        const result = q.start === '0' && q.end === '0' ? payload.authentication.metadata.result : payload.authentication.range.result
        await verify(q, result, options)
        return result
      }
      return q.steps.at(-1) === 'QHBheWxvYWQ=' ? payload.authentication.payload.result : payload.authentication.node.result
    },
    get: async (cid) => { const bytes = payload.evidenceBlocks?.get(cid); if (!bytes) throw new Error('missing payload evidence'); return bytes } })
  if (payload.contentRange !== reconstructed.contentRange) throw new Error('display range differs from verified payload')
  const body = payload.bytes ?? new Uint8Array(await payload.blob.arrayBuffer())
  if (body.length !== reconstructed.bytes.length || body.some((v, i) => v !== reconstructed.bytes[i])) throw new Error('display bytes differ from verified payload')
  return { valid: true, payloadBound: true, profile }
}

function decodeChunkMetadata(bytes, count) {
  const json = new TextDecoder('utf-8', { fatal: true }).decode(bytes), value = JSON.parse(json)
  if (value?.profile !== 'malt.unixfs.chunks/1') throw new Error('unsupported chunk metadata')
  for (const v of [value.chunk_size, value.total_size, count]) if (typeof v !== 'string' || !/^(0|[1-9][0-9]*)$/.test(v)) throw new Error('invalid file length')
  const width = integer(value.chunk_size), total = integer(value.total_size), n = integer(count)
  if (!width || (total ? Math.floor((total - 1) / width) + 1 : 0) !== n) throw new Error('file metadata does not match count')
  if (JSON.stringify({ profile: value.profile, chunk_size: value.chunk_size, total_size: value.total_size }) !== json) throw new Error('noncanonical chunk metadata')
  return { width, total }
}
