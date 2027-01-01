import { inlineRawBytes } from './inline-raw.mjs'
import { CID } from 'multiformats/cid'
import { maltDerivationSHA256, maltRootLayoutFromCID, maltRootPrefix, maltRootPositional } from './malt-root.mjs'
import { normalizeUnixFSLayout, unixFSLayoutFlatV1, unixFSLayoutRootedV1 } from './unixfs-layout.mjs'
import { authenticationBatchProfile, authenticationReceiptShape } from './authentication-batch.mjs'

export const writerSessionSnapshotProfile = 'malt.console.authentication-snapshot/1'
const text = new TextEncoder()
// A leading U+FEFF is part of the authenticated label.
const decoder = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true })
const maxObjects = 4096
const maxEntries = 65536
const maxBytes = 64 * 1024 * 1024
const maxRetainedHandles = 16
const maxDepth = 128
const jsonBytes = (value) => text.encode(JSON.stringify(value))
const cidText = (value) => CID.parse(typeof value === 'string' ? value : value?.['/']).toString()
const sameCID = (left, right) => { try { return cidText(left) === cidText(right) } catch { return false } }
const parseWriterJSON = (value) => JSON.parse(typeof value === 'string' ? value : decoder.decode(value))
const now = () => globalThis.performance?.now?.() ?? Date.now()
const elapsed = (start) => Math.max(0, now() - start)
const base64 = (bytes) => {
  let value = ''
  for (let start = 0; start < bytes.length; start += 8192) value += String.fromCharCode(...bytes.subarray(start, start + 8192))
  return btoa(value)
}
const unbase64 = (value) => Uint8Array.from(atob(value), (c) => c.charCodeAt(0))
const selector = (name) => base64(text.encode(name))
const targetKind = (value) => {
  const descriptor = maltRootLayoutFromCID(CID.parse(cidText(value)))
  return descriptor?.layout === maltRootPrefix ? 'prefix' : descriptor?.layout === maltRootPositional ? 'positional' : 'cas'
}
const literalRef = (cid) => Object.freeze({ type: 'literal', cid: cidText(cid), kind: targetKind(cid) })

export async function verifyWriterReceipt(writer, backend, result, receipt) {
  const checked = await writer.validateAuthenticationReceipt(backend, jsonBytes(result), jsonBytes(receipt))
  authenticationReceiptShape(result, receipt)
  if (!sameCID(checked, result.root)) throw new Error('writer validated an unexpected receipt Root')
}

export function writerBackendForRoot(root) {
  if (!String(root || '').trim()) return 'kzg'
  const descriptor = maltRootLayoutFromCID(CID.parse(root))
  return descriptor?.profile === 1 ? 'kzg' : descriptor?.profile === 2 ? 'ipa' : ''
}

export function authenticationDirectoryEntries(candidate) {
  if (candidate?.profile !== 'malt.authentication/6' || candidate.state?.descriptor?.layout !== maltRootPrefix || candidate.state.descriptor.derivation_profile !== maltDerivationSHA256 || !Array.isArray(candidate.state.entries)) throw new Error('candidate is not a typed directory ArcSet')
  const entries = new Map()
  for (const entry of candidate.state.entries) {
    const key = typeof entry.label === 'string' ? decoder.decode(unbase64(entry.label)) : ''
    if (!key || entries.has(key)) throw new Error('invalid or duplicate directory input')
    const target = literalRef(entry.target)
    if (target.kind === 'cas' && inlineRawBytes(target.cid) && key.startsWith('@')) {
      throw new Error('Inline raw value is not a directory payload')
    }
    entries.set(key, target)
  }
  return entries
}

async function evictHandles(writer, session, keep) {
  const retained = [...session.objects.values()].filter((object) => object.handle)
  while (retained.length > maxRetainedHandles) {
    const index = retained.findIndex((object) => object.candidate.root !== keep && object.candidate.root !== session.root)
    if (index < 0) break
    const [object] = retained.splice(index, 1)
    await writer.discardAuthentication(session.backend, text.encode(object.handle))
    object.handle = ''
  }
}
async function retainCandidate(writer, session, candidate, expectedRoot) {
  if (!sameCID(candidate?.root, expectedRoot)) throw new Error('gateway substituted the selected candidate Root')
  const root = cidText(expectedRoot)
  const cached = session.objects.get(root)
  if (cached?.handle) return cached
  const imported = parseWriterJSON(await writer.importAuthentication(session.backend, jsonBytes(candidate)))
  if (!imported.handle || !sameCID(imported.root, root)) throw new Error('writer imported an unexpected Root')
  const object = { candidate: structuredClone(candidate), handle: imported.handle }
  session.objects.delete(root)
  session.objects.set(root, object)
  await evictHandles(writer, session, root)
  return object
}
// Only import serialized candidates from snapshots. A network update supplies
// untrusted entries or a delta. Keep the handle that computed the expected Root
// instead of re-importing its export as a second, untrusted snapshot.
async function fetchObject(writer, session, selected, fetchCandidate, base) {
  const input = base?.handle ? await fetchCandidate(selected, base.candidate.root) : await fetchCandidate(selected)
  if (!input) throw new Error('gateway omitted a referenced directory Root')
  if (input.profile) return retainCandidate(writer, session, input, selected)
  const backend = session.backend
  const result = parseWriterJSON(input.delta
    ? await writer.applyAuthentication(backend, text.encode(base.handle), jsonBytes(input.delta))
    : await writer.createAuthentication(backend, jsonBytes(input.state)))
  if (!result.handle) throw new Error('writer omitted the directory handle')
  try {
    if (!sameCID(result.root, selected)) throw new Error('directory inputs changed selected Root')
    const candidate = parseWriterJSON(await writer.exportAuthentication(backend, text.encode(result.handle)))
    if (!sameCID(candidate.root, selected)) throw new Error('writer exported an unexpected Root')
    const object = { candidate, handle: result.handle }
    session.objects.set(selected, object)
    await evictHandles(writer, session, selected)
    return object
  } catch (error) {
    session.objects.delete(selected)
    await writer.discardAuthentication(backend, text.encode(result.handle)).catch(() => {})
    throw error
  }
}

async function candidateObject(writer, session, root, fetchCandidate) {
  const selected = cidText(root)
  const cached = session.objects.get(selected)
  return cached
    ? retainCandidate(writer, session, cached.candidate, selected)
    : fetchObject(writer, session, selected, fetchCandidate)
}

const candidateSizes = new WeakMap()
function countCandidate(candidate, totals) {
  if (!candidateSizes.has(candidate)) candidateSizes.set(candidate, jsonBytes(candidate).length)
  totals.bytes += candidateSizes.get(candidate)
  totals.entries += candidate.state.entries.length
  if (totals.bytes > maxBytes || totals.entries > maxEntries) throw new Error('directory candidate state exceeds limit')
}

// Only called for a child CID already bound by the loaded parent.
// Keep the previously verified state on any failure.
export async function loadUnixFSWriterDirectory({ writer, writerSession: session, root, child, fetchCandidate, signal }) {
  if (session.busy) throw new Error('writer transaction is active')
  if (!session.lazy || !sameCID(root, session.root)) throw new Error('writer session changed during directory traversal')
  const selected = cidText(child)
  if (session.objects.has(selected)) return session.objects.get(selected).candidate
  if (session.objects.size >= maxObjects) throw new Error('directory candidate count exceeds limit')
  session.busy = true
  session.epoch++
  const pending = { backend: session.backend, objects: new Map() }
  try {
    const object = await fetchObject(writer, pending, selected, fetchCandidate)
    signal?.throwIfAborted()
    const totals = { bytes: 0, entries: 0 }
    for (const existing of session.objects.values()) countCandidate(existing.candidate, totals)
    countCandidate(object.candidate, totals)
    authenticationDirectoryEntries(object.candidate)
    session.objects.set(selected, object)
    await evictHandles(writer, session, selected)
    return object.candidate
  } catch (error) {
    session.objects.delete(selected)
    await releaseHandles(writer, pending)
    throw error
  } finally {
    session.busy = false
  }
}

async function loadCandidates({ writer, session, root, fetchCandidate, candidates, previous, signal }) {
  const supplied = candidates ? new Map(candidates.map((candidate) => [cidText(candidate.root), candidate])) : null
  if (supplied && supplied.size !== candidates.length) throw new Error('duplicate snapshot Roots')
  const pending = [[cidText(root), previous?.root]], seen = new Set()
  const totals = { entries: 0, bytes: 0 }
  while (pending.length) {
    signal?.throwIfAborted()
    const [selected, priorRoot] = pending.pop()
    if (seen.has(selected)) continue
    seen.add(selected)
    if (seen.size > maxObjects) throw new Error('directory candidate count exceeds limit')
    const cached = previous?.objects.get(selected)
    const base = previous?.objects.get(priorRoot)
    if (cached) {
      // Borrow immutable candidates, but transfer their handles only once all
      // changed directories have been verified. Failure leaves the old map live.
      session.objects.set(selected, { candidate: cached.candidate, handle: '' })
    } else if (supplied) {
      const candidate = supplied.get(selected)
      if (!candidate) throw new Error('snapshot omitted a referenced directory Root')
      await retainCandidate(writer, session, candidate, selected)
    } else {
      await fetchObject(writer, session, selected, fetchCandidate, base)
    }
    const { candidate } = session.objects.get(selected)
    countCandidate(candidate, totals)
    const oldEntries = !cached && base ? authenticationDirectoryEntries(base.candidate) : null
    for (const [name, entry] of authenticationDirectoryEntries(candidate)) {
      if (entry.kind !== 'prefix') continue
      const prior = oldEntries?.get(name)?.cid
      // A Rooted parent authenticates the child Root. Follow just the loaded
      // portion of the old tree, plus any children present in a local snapshot.
      if (!session.lazy || supplied?.has(entry.cid) || previous?.objects.has(entry.cid) || previous?.objects.has(prior)) {
        pending.push([entry.cid, prior])
      }
    }
  }
  return { objects: seen.size, ...totals }
}

async function releaseHandles(writer, session, keep) {
  for (const [root, object] of session.objects) {
    if (object.handle && keep?.get(root)?.handle !== object.handle) {
      // A failed cleanup must not close the whole Worker and invalidate
      // the other session. Any remaining handles are released on retirement.
      await writer.discardAuthentication(session.backend, text.encode(object.handle)).catch(() => {})
    }
  }
}

async function loadSession({ root, writer, writerSession = {}, fetchCandidate, candidateURL, layout = unixFSLayoutFlatV1, onPhase, signal, lazy = writerSession.lazy }) {
  if (!writer || typeof fetchCandidate !== 'function' || typeof candidateURL !== 'function') throw new Error('authentication writer dependencies are incomplete')
  signal?.throwIfAborted()
  layout = normalizeUnixFSLayout(layout)
  if (writerSession.objects instanceof Map && writerSession.layout !== layout) throw new Error('writer session layout differs from the selected application layout')
  const selected = root ? cidText(root) : ''
  const backend = writerBackendForRoot(selected)
  if (!backend) throw new Error('unsupported Root VC profile')
  if (writerSession.updateEndpoint && writerSession.updateEndpoint !== candidateURL(writerSession.root)) throw new Error('writer session belongs to another Bucket endpoint')
  if (writerSession.objects instanceof Map && writerSession.backend === backend && (selected ? sameCID(writerSession.root, selected) : writerSession.bootstrap)) return writerSession
  const previous = selected && writerSession.root && !writerSession.bootstrap && writerSession.backend === backend
    ? { ...writerSession } : null
  if (!previous && writerSession.backend) await writer.closeAuthentication(writerSession.backend)
  const session = { backend, layout, objects: new Map(), root: selected, bootstrap: !selected, lazy: layout === unixFSLayoutRootedV1 && !!lazy }
  const started = now()
  try {
    if (!selected) {
      onPhase?.({ phase: 'bootstrapping-root-state', backend })
      const state = { descriptor: { version: 0, layout: maltRootPrefix, derivation_profile: maltDerivationSHA256, vc_profile: 1 }, entries: [] }
      const handle = parseWriterJSON(await writer.createAuthentication(backend, jsonBytes(state)))
      const candidate = parseWriterJSON(await writer.exportAuthentication(backend, text.encode(handle.handle)))
      if (!sameCID(handle.root, candidate.root)) throw new Error('bootstrap changed Root')
      session.objects.set(cidText(handle.root), { handle: handle.handle, candidate })
      session.root = cidText(handle.root)
    } else {
      onPhase?.({ phase: 'fetching-root-state', backend, root: selected })
      const size = await loadCandidates({ writer, session, root: selected, fetchCandidate, previous, signal })
      onPhase?.({ phase: 'root-state-ready', backend, root: selected, ...size })
    }
    session.updateEndpoint = selected ? candidateURL(selected) : ''
    session.timing = Object.freeze({ totalMs: elapsed(started) })
    signal?.throwIfAborted()
  } catch (error) {
    if (previous) await releaseHandles(writer, session)
    else {
      await writer.closeAuthentication(backend).catch(() => {})
      Object.assign(writerSession, { root: '', objects: new Map(), updateEndpoint: '', bootstrap: false })
    }
    throw error
  }
  if (previous) {
    let retained = [...session.objects.values()].filter(object => object.handle).length
    for (const [key, object] of session.objects) {
      if (retained >= maxRetainedHandles) break
      const old = previous.objects.get(key)
      if (old?.handle && !object.handle) {
        object.handle = old.handle
        retained++
      }
    }
  }
  Object.assign(writerSession, session)
  if (previous) await releaseHandles(writer, previous, session.objects)
  return writerSession
}

export async function loadUnixFSWriterSession(options) {
  const session = options.writerSession || {}
  if (session.busy) throw new Error('writer transaction is active')
  session.busy = true
  session.epoch = (session.epoch || 0) + 1
  try { return await loadSession({ ...options, writerSession: session }) }
  finally { session.busy = false }
}

async function pruneSession(writer, session, root) {
  const pending = [cidText(root)], reachable = new Set()
  while (pending.length) {
    const selected = pending.pop()
    if (reachable.has(selected)) continue
    reachable.add(selected)
    const object = session.objects.get(selected)
    if (!object && session.lazy && selected !== root) continue
    if (!object) throw new Error('writer omitted a reachable directory candidate')
    for (const entry of authenticationDirectoryEntries(object.candidate).values()) {
      if (entry.kind === 'prefix') pending.push(entry.cid)
    }
  }
  for (const [key, object] of session.objects) if (!reachable.has(key)) {
    if (object.handle) await writer.discardAuthentication(session.backend, text.encode(object.handle))
    session.objects.delete(key)
  }
}

async function snapshotKey(secret, usage) {
  if (!(secret instanceof Uint8Array) || secret.byteLength !== 32) throw new Error('writer snapshot secret must be 32 bytes')
  return crypto.subtle.importKey('raw', secret, { name: 'HMAC', hash: 'SHA-256' }, false, [usage])
}
async function snapshotSession({ writerSession, secret }) {
  const session = writerSession
  if (!(session?.objects instanceof Map) || !session.objects.has(session.root)) throw new Error('writer session is not ready to snapshot')
  const selected = session.root, objects = session.objects, epoch = session.epoch
  const snapshot = { profile: writerSessionSnapshotProfile, backend: session.backend, layout: session.layout, root: selected,
    candidates: [...objects.values()].map((object) => structuredClone(object.candidate)) }
  const bytes = jsonBytes(snapshot)
  if (bytes.length > maxBytes) throw new Error('writer snapshot exceeds size limit')
  const signature = await crypto.subtle.sign('HMAC', await snapshotKey(secret, 'sign'), bytes)
  if (session.busy || session.epoch !== epoch || session.root !== selected || session.objects !== objects) throw new Error('writer session changed during snapshot')
  return JSON.stringify({ snapshot, signature: base64(new Uint8Array(signature)) })
}
async function restoreSession({ root, layout = unixFSLayoutFlatV1, writer, writerSession = {}, snapshot, secret, candidateURL, cacheReadMs = 0, onPhase, lazy = false }) {
  const bytes = text.encode(String(snapshot || ''))
  if (!bytes.length || bytes.length > maxBytes) throw new Error('invalid writer snapshot size')
  const envelope = JSON.parse(decoder.decode(bytes)), value = envelope.snapshot
  if (value?.layout !== normalizeUnixFSLayout(layout)) throw new Error('snapshot layout differs from the selected application layout')
  if (value?.profile !== writerSessionSnapshotProfile || !sameCID(value.root, root) || value.backend !== writerBackendForRoot(root) || !Array.isArray(value.candidates)) throw new Error('snapshot changed selected Root or backend')
  if (!await crypto.subtle.verify('HMAC', await snapshotKey(secret, 'verify'), unbase64(envelope.signature), jsonBytes(value))) throw new Error('writer snapshot authentication failed')
  if (writerSession.backend) await writer.closeAuthentication(writerSession.backend)
  const session = { backend: value.backend, layout: value.layout, root: cidText(root), objects: new Map(), bootstrap: false, lazy: value.layout === unixFSLayoutRootedV1 && !!lazy }
  const started = now()
  try {
    const size = await loadCandidates({ writer, session, root, candidates: value.candidates })
    session.updateEndpoint = candidateURL(root)
    session.timing = Object.freeze({ cacheHit: true, cacheReadMs, totalMs: elapsed(started) + cacheReadMs })
    onPhase?.({ phase: 'root-state-ready', backend: value.backend, root, source: 'authenticated-snapshot', ...size, timing: session.timing })
    return Object.assign(writerSession, session)
  } catch (error) {
    await writer.closeAuthentication(value.backend).catch(() => {})
    Object.assign(writerSession, { objects: new Map(), root: '', updateEndpoint: '', bootstrap: false })
    throw error
  }
}

export async function snapshotUnixFSWriterSession(options) {
  const session = options.writerSession
  if (!session || session.busy) throw new Error('writer transaction is active')
  return snapshotSession(options)
}
export async function restoreUnixFSWriterSession(options) {
  const session = options.writerSession || {}
  if (session.busy) throw new Error('writer transaction is active')
  session.busy = true
  session.epoch = (session.epoch || 0) + 1
  try { return await restoreSession({ ...options, writerSession: session }) }
  finally { session.busy = false }
}

async function compileDirectory(root, desired, state) {
  const base = root ? await candidateObject(state.writer, state.session, root, state.fetchCandidate) : null
  const before = base ? authenticationDirectoryEntries(base.candidate) : new Map()
  const changes = []
  for (const name of [...new Set([...before.keys(), ...desired.keys()])].sort(state.comparePaths)) {
    const old = before.get(name)?.cid, next = desired.get(name)?.cid
    if (old === next) continue
    changes.push({ label: selector(name), ...(old ? { before: old } : {}), ...(next ? { after: next } : {}) })
  }
  state.arcCount += desired.size
  if (state.arcCount > maxEntries) throw new Error('planned directory state exceeds entry limit')
  if (base && changes.length === 0) return literalRef(root)
  const descriptor = { version: 0, layout: maltRootPrefix, derivation_profile: maltDerivationSHA256, vc_profile: state.backend === 'ipa' ? 2 : 1 }
  if (base && Object.entries(descriptor).some(([key, value]) => base.candidate.state.descriptor[key] !== value)) throw new Error('directory layout differs from selected layout')
  const handle = parseWriterJSON(base
    ? await state.writer.applyAuthentication(state.backend, text.encode(base.handle), jsonBytes({ profile: 'malt.authentication-delta/2', changes }))
    : await state.writer.createAuthentication(state.backend, jsonBytes({ descriptor, entries: [...desired].map(([name, target]) => ({ label: selector(name), target: { '/': target.cid } })) })))
  const candidate = parseWriterJSON(await state.writer.exportAuthentication(state.backend, text.encode(handle.handle)))
  if (!sameCID(handle.root, candidate.root)) throw new Error('writer exported an unexpected candidate Root')
  const key = cidText(candidate.root)
  if (state.bases.has(key) || state.candidates.has(key)) {
    // Keep the original verified candidate and its lineage. Re-emitting two
    // swapped persisted Roots would introduce opposite previous edges; replacing
    // the cached candidate would also poison a retry after failed submission.
    await state.writer.discardAuthentication(state.backend, text.encode(handle.handle))
    return literalRef(key)
  }
  state.bytes += jsonBytes(candidate).length
  if (state.candidates.size >= maxObjects || state.bytes > maxBytes) throw new Error('planned directory state exceeds limit')
  state.candidates.set(key, candidate)
  state.changes.set(key, changes)
  state.session.objects.set(key, { candidate, handle: handle.handle })
  await evictHandles(state.writer, state.session, key)
  return literalRef(key)
}

async function planRootedDirectory(node, state, depth = 0) {
  if (depth > maxDepth || ++state.directories > maxObjects) throw new Error('directory traversal exceeds limit')
  if (node?.kind !== 'dir') throw new Error('planner expected a directory')
  const root = node.root ? cidText(node.root) : ''
  const names = [...node.children.keys()].sort(state.comparePaths), desired = new Map()
  for (const name of names) {
    const child = node.children.get(name)
    let reference
    if (child?.kind === 'dir') {
      reference = await planRootedDirectory(child, state, depth + 1)
    } else if (child?.kind === 'dir-ref' || child?.kind === 'file') {
      reference = literalRef(child.cid)
    } else throw new Error('invalid UnixFS child')
    desired.set(name, reference)
  }
  const manifest = await state.stageManifest(names.map((name) => ({ name, type: node.children.get(name).kind === 'file' ? 'file' : 'dir' })))
  desired.set('@payload', literalRef(manifest))
  return compileDirectory(root, desired, state)
}
async function planFlatDirectory(node, directoryPath, state, oldEntries, desired, depth = 0) {
  if (depth > maxDepth || ++state.directories > maxObjects) throw new Error('directory traversal exceeds limit')
  if (node?.kind !== 'dir') throw new Error('flat planner expected a directory')
  const names = [...node.children.keys()].sort(state.comparePaths), prefix = directoryPath ? `${directoryPath}/` : ''
  for (const oldPath of oldEntries.keys()) {
    if (oldPath === '@payload' || (directoryPath && oldPath === directoryPath) || (prefix && !oldPath.startsWith(prefix))) continue
    const relative = prefix ? oldPath.slice(prefix.length) : oldPath
    const [name, ...tail] = relative.split('/'), child = node.children.get(name)
    if (!child || (tail.length && !['dir', 'dir-ref'].includes(child.kind))) desired.delete(oldPath)
  }
  for (const name of names) {
    const child = node.children.get(name), path = directoryPath ? `${directoryPath}/${name}` : name
    let reference
    if (child?.kind === 'dir') reference = await planFlatDirectory(child, path, state, oldEntries, desired, depth + 1)
    else if (child?.kind === 'file' || child?.kind === 'dir-ref') reference = literalRef(child.cid)
    else throw new Error('invalid flat UnixFS child')
    if (child.kind === 'dir-ref' && reference.kind !== 'cas') throw new Error('flat directory must point to its manifest')
    desired.set(path, reference)
  }
  const manifest = literalRef(await state.stageManifest(names.map((name) => ({ name, type: node.children.get(name).kind === 'file' ? 'file' : 'dir' }))))
  desired.set(directoryPath || '@payload', manifest)
  return manifest
}

export async function materializeUnixFSWithWriter({ oldRoot, node, layout = unixFSLayoutFlatV1, writer, writerSession, fetchCandidate, submitBatch, stageManifest, persistManifests, candidateURL, comparePaths, onPhase }) {
  if (!node || !writer || [fetchCandidate, submitBatch, stageManifest, persistManifests, candidateURL, comparePaths].some((value) => typeof value !== 'function')) throw new Error('authentication writer dependencies are incomplete')
  const session = writerSession || {}, ownsSession = !writerSession, started = now()
  if (session.busy) throw new Error('writer transaction is already active')
  session.busy = true
  session.epoch = (session.epoch || 0) + 1
  try {
    await loadSession({ root: oldRoot, writer, writerSession: session, fetchCandidate, candidateURL, layout, onPhase })
    const state = { writer, session, backend: session.backend, layout: normalizeUnixFSLayout(layout), fetchCandidate, stageManifest, comparePaths, candidates: new Map(), changes: new Map(), arcCount: 0, bytes: 0, directories: 0 }
    // Only candidates loaded before planning are known to be persisted. The
    // bootstrap candidate and new shared children still belong in this batch.
    state.bases = new Set(session.bootstrap ? [] : session.objects.keys())
    const baseRoot = session.root
    if (!oldRoot) { node.root = baseRoot; state.candidates.set(baseRoot, session.objects.get(baseRoot).candidate) }
    onPhase?.({ phase: 'planning-root', backend: state.backend })
    let planned
    if (state.layout === unixFSLayoutFlatV1) {
      const base = authenticationDirectoryEntries((await candidateObject(writer, session, baseRoot, fetchCandidate)).candidate)
      const desired = new Map(base)
      await planFlatDirectory(node, '', state, base, desired)
      planned = await compileDirectory(baseRoot, desired, state)
    } else planned = await planRootedDirectory(node, state)
    const candidate = planned.cid
    if (oldRoot && sameCID(candidate, oldRoot)) return { cid: candidate, arcCount: state.arcCount, status: 200, endpoint: session.updateEndpoint }
    // Even a reused final Root needs its original candidate last so the exact
    // batch receipt names the selected Root without rewriting its lineage.
    if (state.bases.has(candidate)) {
      // Re-selecting a stored Root need not replay an unrelated historical edit.
      const existing = { ...session.objects.get(candidate).candidate }
      delete existing.previous
      state.candidates.set(candidate, existing)
    }
    const changes = [...state.candidates.values()].map((c) => state.changes.get(c.root) ??
      c.state.entries.map((entry) => ({ label: entry.label, after: cidText(entry.target) })))
    const transactionID = crypto.randomUUID()
    const result = { profile: authenticationBatchProfile, transaction_id: transactionID, base: baseRoot, root: candidate, candidates: [...state.candidates.values()] }
    if (result.candidates.at(-1)?.root !== candidate) throw new Error('batch omitted final Root')
    // Persist every referenced manifest before submitting the directory delta.
    await persistManifests()
    onPhase?.({ phase: 'submitting-root', backend: state.backend, candidate })
    const digest = await writer.validateAuthenticationBatch(state.backend, jsonBytes(result))
    const submitted = await submitBatch(result, changes, digest)
    await verifyWriterReceipt(writer, state.backend, result, submitted.receipt)
    Object.assign(session, { root: candidate, bootstrap: false, updateEndpoint: candidateURL(candidate) })
    return { cid: candidate, arcCount: state.arcCount, endpoint: submitted.endpoint, status: submitted.status, receipt: submitted.receipt, transactionID, timing: Object.freeze({ totalMs: elapsed(started) }) }
  } finally {
    try {
      if (session.root) await pruneSession(writer, session, session.root)
    } catch {
      // A failed discard leaves handle ownership uncertain. Clear the host
      // session and force an exact candidate reload before another update.
      try { await writer.closeAuthentication(session.backend) }
      finally { Object.assign(session, { root: '', bootstrap: false, objects: new Map(), updateEndpoint: '' }) }
    } finally {
      session.busy = false
      if (ownsSession && session.backend) await writer.closeAuthentication(session.backend)
    }
  }
}
