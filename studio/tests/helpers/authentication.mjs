import { CID } from 'multiformats/cid'
import { sha256 } from 'multiformats/hashes/sha2'
import { identity } from 'multiformats/hashes/identity'
import { vi } from 'vitest'

export const encode = (v) => new TextEncoder().encode(JSON.stringify(v))
export const decode = (v) => JSON.parse(typeof v === 'string' ? v : new TextDecoder().decode(v))
export const link = (v) => typeof v === 'string' ? v : v['/']
export const label = (name) => (Buffer.from(name).toString('base64'))
export const payloadSelector = 'QHBheWxvYWQ='
export const rawCID = async (bytes, codec = 0x55) => CID.createV1(codec, await sha256.digest(bytes)).toString()
export function typedRoot(derivationProfile = 2, profile = 1, fill = 0, layout = 1) {
  const size = profile === 1 ? 48 : 32
  return CID.createV1(0x300000 | layout << 8 | derivationProfile, identity.digest(Uint8Array.from([profile, size, ...Array(size).fill(fill)]))).toString()
}
export function candidateShape(root, entries = [], derivationProfile = 2, profile = 1) {
  return { profile: 'malt.authentication/6', root, state: { descriptor: { version: 0, layout: 1, derivation_profile: derivationProfile, vc_profile: profile }, entries }, nodes: [] }
}
export const batchShape = (base, root, transactionID = 'test-transaction', candidates = [candidateShape(root)]) => ({
  profile: 'malt.authentication-batch/3', transaction_id: transactionID, base, root, candidates
})
export const receiptShape = (batch) => ({ profile: 'malt.authentication-receipt/3', transaction_id: batch.transaction_id,
  base: batch.base, root: batch.root, digest: 'test-digest', durable_boundary: 'test-kv-atomic/0' })

// A deterministic SDK double for product orchestration tests. Crypto and wire
// conformance are exercised against Core and the source-built WASM separately.
export function authenticationWriter() {
  const handles = new Map(), candidates = new Map()
  let nextHandle = 0
  const stateRoot = async (state) => {
    const digest = (await sha256.digest(encode(state))).digest
    const p = state.descriptor.vc_profile, size = p === 1 ? 48 : 32
    const commitment = Uint8Array.from({ length: size }, (_, i) => digest[i % digest.length])
    return CID.createV1(0x300000 | state.descriptor.layout << 8 | state.descriptor.derivation_profile,
      identity.digest(Uint8Array.from([p, size, ...commitment]))).toString()
  }
  const normalize = (state) => ({ ...structuredClone(state), entries: state.entries.map((e) => ({ label: e.label, target: { '/': link(e.target) } }))
    .sort((a, b) => JSON.stringify(a.label).localeCompare(JSON.stringify(b.label))) })
  const prepare = async (state, previous) => {
    state = normalize(state)
    return { profile: 'malt.authentication/6', root: await stateRoot(state), state, nodes: [], ...(previous ? { previous } : {}) }
  }
  const retain = (candidate) => {
    const handle = String(++nextHandle)
    handles.set(handle, structuredClone(candidate)); candidates.set(candidate.root, structuredClone(candidate))
    return JSON.stringify({ handle, root: candidate.root })
  }
  const batchDigest = async (batch) => Buffer.from((await sha256.digest(encode(batch))).digest).toString('hex')
  const writer = {
    handles, candidates,
    prepareAuthentication: vi.fn(async (_backend, bytes) => JSON.stringify(await prepare(decode(bytes)))),
    createAuthentication: vi.fn(async (_backend, bytes) => retain(await prepare(decode(bytes)))),
    importAuthentication: vi.fn(async (_backend, bytes) => {
      const candidate = decode(bytes)
      if (candidate.root !== await stateRoot(normalize(candidate.state))) throw new Error('candidate verification failed')
      return retain(candidate)
    }),
    applyAuthentication: vi.fn(async (_backend, rawHandle, bytes) => {
      const base = handles.get(new TextDecoder().decode(rawHandle))
      if (!base) throw new Error('unknown handle')
      const state = structuredClone(base.state), entries = new Map(state.entries.map((e) => [JSON.stringify(e.label), e]))
      for (const c of decode(bytes).changes) {
        const key = JSON.stringify(c.label), before = entries.get(key)
        if (before && link(before.target) !== c.before || !before && c.before) throw new Error('before mismatch')
        if (c.after) entries.set(key, { label: c.label, target: { '/': c.after } })
        else entries.delete(key)
      }
      state.entries = [...entries.values()]
      return retain(await prepare(state, base.root))
    }),
    exportAuthentication: vi.fn(async (_backend, rawHandle) => {
      const candidate = handles.get(new TextDecoder().decode(rawHandle))
      if (!candidate) throw new Error('unknown handle')
      return JSON.stringify(candidate)
    }),
    discardAuthentication: vi.fn(async (_backend, rawHandle) => { handles.delete(new TextDecoder().decode(rawHandle)) }),
    closeAuthentication: vi.fn(async () => { handles.clear() }),
    validateAuthenticationBatch: vi.fn(async (_backend, bytes) => {
      const batch = decode(bytes)
      for (const candidate of batch.candidates) if (candidate.root !== await stateRoot(normalize(candidate.state))) throw new Error('batch candidate changed')
      return batchDigest(batch)
    }),
    validateAuthenticationReceipt: vi.fn(async (_backend, bytes, receiptBytes) => {
      const batch = decode(bytes), receipt = decode(receiptBytes)
      if (receipt.profile !== 'malt.authentication-receipt/3' || receipt.transaction_id !== batch.transaction_id || receipt.root !== batch.root ||
          receipt.base !== batch.base || receipt.digest !== await batchDigest(batch) || !receipt.durable_boundary) throw new Error('receipt changed exact batch')
      return batch.root
    }),
    receipt: async (batch) => ({ ...receiptShape(batch), digest: await batchDigest(batch) })
  }
  return writer
}

export function updateBase(c) {
  return { r0: '', r1: c.root, delta: { profile: 'malt.authentication-delta/2',
    changes: c.state.entries.map(e => ({ label: e.label, after: link(e.target) })) } }
}
