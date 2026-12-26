import { describe, expect, it, vi } from 'vitest'
import { authenticationWriter, candidateShape, encode, rawCID, typedRoot } from './helpers/authentication.mjs'
import { authenticationDirectoryEntries, loadUnixFSWriterSession, materializeUnixFSWithWriter, restoreUnixFSWriterSession, snapshotUnixFSWriterSession } from '../src/lib/unixfs-writer.mjs'
import { encodeDirectoryManifest } from '../src/lib/malt-client.mjs'

const dir = (children = [], root = '') => ({ kind: 'dir', root, children: new Map(children) })
const file = (cid) => ({ kind: 'file', cid })
const layouts = ['flat-v1', 'rooted-v1']
const comparePaths = (a, b) => Buffer.compare(Buffer.from(a), Buffer.from(b))
async function setup(layout) {
  const writer = authenticationWriter(), remote = new Map(), session = {}, blocks = new Map(), staged = new Map(), batches = []
  const stageManifest = vi.fn(async (entries) => { const bytes = encodeDirectoryManifest(entries), cid = await rawCID(bytes, 0x310002); staged.set(cid, bytes); return cid })
  const persistManifests = vi.fn(async () => { for (const [cid, bytes] of staged) blocks.set(cid, bytes); staged.clear() })
  const args = { layout, writer, writerSession: session, stageManifest, persistManifests, comparePaths, candidateURL: (root) => `/authentication/candidates/${root}`,
    fetchCandidate: vi.fn(async (root) => { const candidate = remote.get(root); if (!candidate) throw new Error('candidate missing'); return candidate }),
    submitBatch: vi.fn(async (batch) => { batches.push(structuredClone(batch)); for (const c of batch.candidates) remote.set(c.root, structuredClone(c)); return { receipt: await writer.receipt(batch), status: 201, endpoint: '/authentication/batches' } }) }
  return { args, writer, remote, session, blocks, batches }
}

describe('typed UnixFS writer planning', () => {
  it('uses Flat when omitted and rejects unsupported layouts before writing', async () => {
    const { args, session, remote } = await setup()
    const node = dir([['docs', dir([['file', file(await rawCID(new Uint8Array([1])))]])]])
    await expect(materializeUnixFSWithWriter({ ...args, node, layout: 'hybrid-v1' })).rejects.toThrow('unsupported UnixFS layout')
    expect(args.submitBatch).not.toHaveBeenCalled()
    const result = await materializeUnixFSWithWriter({ ...args, node })
    expect(session.layout).toBe('flat-v1')
    expect(authenticationDirectoryEntries(remote.get(result.cid)).has('docs/file')).toBe(true)
  })
  it.each(layouts)('preserves %s directory topology with one exact batch', async (layout) => {
    const { args, remote, batches, session, writer } = await setup(layout), raw = await rawCID(new TextEncoder().encode('body'))
    const result = await materializeUnixFSWithWriter({ ...args, node: dir([['docs', dir([['file', file(raw)]])]]) })
    expect(batches).toHaveLength(1)
    expect(result.transactionID).toBe(batches[0].transaction_id)
    expect(batches[0].candidates.at(-1).root).toBe(result.cid)
    const entries = authenticationDirectoryEntries(remote.get(result.cid))
    expect(remote.get(result.cid).state.descriptor.derivation_profile).toBe(2)
    if (layout === 'flat-v1') {
      expect(entries.get('docs').kind).toBe('cas'); expect(entries.get('docs/file').cid).toBe(raw)
      expect(batches[0].candidates).toHaveLength(2)
    } else {
      const child = entries.get('docs').cid
      expect(authenticationDirectoryEntries(remote.get(child)).get('file').cid).toBe(raw)
      expect(entries.has('docs/file')).toBe(false)
      expect(batches[0].candidates.findIndex((c) => c.root === child)).toBeLessThan(batches[0].candidates.length - 1)
    }
    expect(session.root).toBe(result.cid); expect(writer.validateAuthenticationReceipt).toHaveBeenCalledTimes(1)
  })
  it.each(layouts)('updates %s while retaining an untouched subtree', async (layout) => {
    const { args, remote, session, writer } = await setup(layout), raw = await rawCID(new TextEncoder().encode('one'))
    const original = await materializeUnixFSWithWriter({ ...args, node: dir([['keep', dir([['file', file(raw)]])], ['edit', file(raw)]]) })
    const oldEntries = authenticationDirectoryEntries(remote.get(original.cid)), replacement = await rawCID(new TextEncoder().encode('two'))
    const node = dir([['keep', { kind: 'dir-ref', cid: oldEntries.get('keep').cid }], ['edit', dir([['nested', file(replacement)]])]], original.cid)
    args.stageManifest.mockClear()
    const result = await materializeUnixFSWithWriter({ ...args, oldRoot: original.cid, node })
    const next = authenticationDirectoryEntries(remote.get(result.cid))
    expect(next.get('keep').cid).toBe(oldEntries.get('keep').cid)
    if (layout !== 'rooted-v1') expect(next.get('keep/file').cid).toBe(raw)
    expect(args.stageManifest).toHaveBeenCalledTimes(2)
    expect(session.objects.has(original.cid)).toBe(false); expect(writer.handles.size).toBeLessThanOrEqual(16)
  })
  it.each(layouts)('deletes flattened descendants and shares empty directories in %s', async (layout) => {
    const { args, remote } = await setup(layout), raw = await rawCID(new Uint8Array([1]))
    const original = await materializeUnixFSWithWriter({ ...args, node: dir([['drop', dir([['nested', file(raw)]])], ['keep', file(raw)]]) })
    const result = await materializeUnixFSWithWriter({ ...args, oldRoot: original.cid, node: dir([['a', dir()], ['b', dir()], ['keep', file(raw)]], original.cid) })
    const entries = authenticationDirectoryEntries(remote.get(result.cid))
    expect([...entries.keys()].some((key) => key === 'drop' || key.startsWith('drop/'))).toBe(false)
    expect(entries.get('a').cid).toBe(entries.get('b').cid)
    const batch = args.submitBatch.mock.calls.at(-1)[0]
    expect(new Set(batch.candidates.map((c) => c.root)).size).toBe(batch.candidates.length)
  })
  it('reuses persisted Rooted sibling states without replacing their lineage', async () => {
    const { args, remote, session } = await setup('rooted-v1')
    const x = await rawCID(new Uint8Array([1])), y = await rawCID(new Uint8Array([2]))
    const original = await materializeUnixFSWithWriter({ ...args, node: dir([
      ['a', dir([['file', file(x)]])], ['b', dir([['file', file(y)]])]
    ]) })
    const entries = authenticationDirectoryEntries(remote.get(original.cid))
    const a = entries.get('a').cid, b = entries.get('b').cid
    const oldA = structuredClone(remote.get(a)), oldB = structuredClone(remote.get(b))
    const swapped = dir([['a', dir([['file', file(y)]], a)], ['b', dir([['file', file(x)]], b)]], original.cid)
    args.submitBatch.mockRejectedValueOnce(new Error('submission failed'))
    await expect(materializeUnixFSWithWriter({ ...args, oldRoot: original.cid, node: swapped })).rejects.toThrow('submission failed')
    expect(session.objects.get(a).candidate).toEqual(oldA)
    expect(session.objects.get(b).candidate).toEqual(oldB)
    const result = await materializeUnixFSWithWriter({ ...args, oldRoot: original.cid, node: swapped })
    const batch = args.submitBatch.mock.calls.at(-1)[0]
    expect(batch.candidates.map(c => c.root)).toEqual([result.cid])
    const next = authenticationDirectoryEntries(remote.get(result.cid))
    expect(next.get('a').cid).toBe(b); expect(next.get('b').cid).toBe(a)
    expect(session.objects.get(a).candidate).toEqual(oldA)
    expect(session.objects.get(b).candidate).toEqual(oldB)
    // A further update can converge both directories onto the same existing Root.
    const converged = await materializeUnixFSWithWriter({ ...args, oldRoot: result.cid, node: dir([
      ['a', dir([['file', file(y)]], b)], ['b', dir([['file', file(y)]], a)]
    ], result.cid) })
    expect(args.submitBatch.mock.calls.at(-1)[0].candidates.map(c => c.root)).toEqual([converged.cid])
    const shared = authenticationDirectoryEntries(remote.get(converged.cid))
    expect(shared.get('a').cid).toBe(b); expect(shared.get('b').cid).toBe(b)
    expect(remote.get(b)).toEqual(oldB)
  })
  it('keeps an existing final Root in the exact Rooted receipt', async () => {
    const { args, remote } = await setup('rooted-v1'), x = await rawCID(new Uint8Array([1]))
    const original = await materializeUnixFSWithWriter({ ...args, node: dir([['a', dir([['file', file(x)]])]]) })
    const child = authenticationDirectoryEntries(remote.get(original.cid)).get('a').cid
    const persisted = structuredClone(remote.get(child))
    const result = await materializeUnixFSWithWriter({ ...args, oldRoot: original.cid, node: dir([['file', file(x)]], original.cid) })
    expect(result.cid).toBe(child)
    expect(args.submitBatch.mock.calls.at(-1)[0].candidates).toEqual([persisted])
    expect(result.receipt.root).toBe(child)
  })
  it('keeps no-op updates free of batches and does not advance the selected Root', async () => {
    const { args, session } = await setup(), raw = await rawCID(new Uint8Array([1]))
    const first = await materializeUnixFSWithWriter({ ...args, node: dir([['file', file(raw)]]) })
    args.submitBatch.mockClear()
    args.persistManifests.mockClear()
    const next = await materializeUnixFSWithWriter({ ...args, oldRoot: first.cid, node: dir([['file', file(raw)]], first.cid) })
    expect(next.cid).toBe(first.cid); expect(session.root).toBe(first.cid); expect(args.submitBatch).not.toHaveBeenCalled()
    expect(args.persistManifests).not.toHaveBeenCalled()
  })
  it('rejects missing, substituted, invalid and differently interpreted candidates', async () => {
    const { args, remote, writer } = await setup('rooted-v1')
    const first = await materializeUnixFSWithWriter({ ...args, node: dir() })
    await expect(loadUnixFSWriterSession({ ...args, root: first.cid, writerSession: {}, fetchCandidate: async () => candidateShape(typedRoot()) })).rejects.toThrow('substituted')
    expect(writer.closeAuthentication).toHaveBeenCalled()
    await expect(loadUnixFSWriterSession({ ...args, root: first.cid, writerSession: {}, fetchCandidate: async () => null })).rejects.toThrow('omitted')
    const changed = structuredClone(remote.get(first.cid)); changed.state.entries[0].target = { '/': typedRoot() }
    await expect(loadUnixFSWriterSession({ ...args, root: first.cid, writerSession: {}, fetchCandidate: async () => changed })).rejects.toThrow('verification')
    await expect(materializeUnixFSWithWriter({ ...args, layout: 'flat-v1', oldRoot: first.cid, node: dir([['file', file('bafkqaaa')]], first.cid) })).rejects.toThrow('layout differs')
  })
})

describe('writer durability and retained sessions', () => {
  it('keeps the prior session root after manifest persistence fails and permits a fresh attempt', async () => {
    const { args, session, writer } = await setup('rooted-v1')
    const first = await materializeUnixFSWithWriter({ ...args, node: dir() })
    writer.validateAuthenticationBatch.mockClear()
    args.submitBatch.mockClear()
    args.persistManifests.mockRejectedValueOnce(new Error('CAS unavailable'))
    const options = { ...args, oldRoot: first.cid, node: dir([['nested', dir()]], first.cid) }
    await expect(materializeUnixFSWithWriter(options)).rejects.toThrow('CAS unavailable')
    expect(writer.validateAuthenticationBatch).not.toHaveBeenCalled()
    expect(args.submitBatch).not.toHaveBeenCalled()
    expect(session.root).toBe(first.cid)
    expect(session.busy).toBe(false)
    const retried = await materializeUnixFSWithWriter(options)
    expect(session.root).toBe(retried.cid)
    expect(retried.cid).not.toBe(first.cid)
    expect(args.submitBatch).toHaveBeenCalledOnce()
  })

  it('persists manifests, submits the validated delta directly and checks the exact batch receipt', async () => {
    const { args, writer, session } = await setup('rooted-v1')
    const result = await materializeUnixFSWithWriter({ ...args, node: dir([['nested', dir()]]) })
    expect(args.persistManifests).toHaveBeenCalledBefore(writer.validateAuthenticationBatch)
    expect(writer.validateAuthenticationBatch).toHaveBeenCalledBefore(args.submitBatch)
    expect(args.submitBatch).toHaveBeenCalledBefore(writer.validateAuthenticationReceipt)
    const [batch, changes, digest] = args.submitBatch.mock.calls[0]
    expect(batch.candidates.length).toBeGreaterThan(1)
    expect(changes).toHaveLength(batch.candidates.length)
    expect(digest).toBe(result.receipt.digest)
    expect(writer.validateAuthenticationBatch).toHaveBeenCalledWith('kzg', encode(batch))
    expect(writer.validateAuthenticationReceipt).toHaveBeenCalledWith('kzg', encode(batch), encode(result.receipt))
    expect(session.root).toBe(result.cid)
  })
  it('does not submit an invalid batch', async () => {
    const { args, writer, session } = await setup()
    writer.validateAuthenticationBatch.mockRejectedValueOnce(new Error('invalid batch'))
    await expect(materializeUnixFSWithWriter({ ...args, node: dir() })).rejects.toThrow('invalid batch')
    expect(args.submitBatch).not.toHaveBeenCalled()
    expect(session.bootstrap).toBe(true)
    expect(session.busy).toBe(false)
  })
  it.each(['root', 'transaction_id', 'digest'])('rejects a wrong receipt %s without advancing the session', async (field) => {
    const { args, session, writer } = await setup(), first = await materializeUnixFSWithWriter({ ...args, node: dir() })
    await expect(materializeUnixFSWithWriter({ ...args, oldRoot: first.cid, node: dir([['f', file('bafkqaaa')]], first.cid),
      submitBatch: async (batch) => ({ receipt: { ...await writer.receipt(batch), [field]: first.receipt[field] } }) })).rejects.toThrow('receipt')
    expect(session.root).toBe(first.cid)
    expect(session.busy).toBe(false)
  })
  it('restores a snapshot bound to the exact Root and revalidates imported candidates', async () => {
    const { args, writer, session } = await setup('rooted-v1'), secret = new Uint8Array(32).fill(9)
    const first = await materializeUnixFSWithWriter({ ...args, node: dir([['nested', dir()]]) })
    const snapshot = await snapshotUnixFSWriterSession({ writerSession: session, secret })
    const restored = await restoreUnixFSWriterSession({ ...args, root: first.cid, writerSession: {}, snapshot, secret })
    expect(restored.root).toBe(first.cid); expect(restored.timing.cacheHit).toBe(true); expect(args.fetchCandidate).not.toHaveBeenCalled()
    await expect(restoreUnixFSWriterSession({ ...args, root: typedRoot(), writerSession: {}, snapshot, secret })).rejects.toThrow('selected Root')
    await expect(restoreUnixFSWriterSession({ ...args, root: first.cid, writerSession: {}, snapshot, secret: new Uint8Array(32) })).rejects.toThrow('authentication failed')
    const tampered = JSON.parse(snapshot); tampered.snapshot.candidates[0].state.entries = []
    await expect(restoreUnixFSWriterSession({ ...args, root: first.cid, writerSession: {}, snapshot: JSON.stringify(tampered), secret })).rejects.toThrow('authentication failed')
    expect(writer.importAuthentication).toHaveBeenCalled()
  })
  it('clears failed handle cleanup and reloads the exact durable candidate', async () => {
    const { args, session, writer } = await setup(), first = await materializeUnixFSWithWriter({ ...args, node: dir() })
    writer.discardAuthentication.mockRejectedValueOnce(new Error('discard failed'))
    const result = await materializeUnixFSWithWriter({ ...args, oldRoot: first.cid, node: dir([['f', file('bafkqaaa')]], first.cid) })
    expect(result.receipt.root).toBe(result.cid)
    expect(writer.closeAuthentication).toHaveBeenCalled()
    expect(writer.handles.size).toBe(0)
    expect(session.root).toBe(''); expect(session.objects.size).toBe(0); expect(session.busy).toBe(false)
    const next = await materializeUnixFSWithWriter({ ...args, oldRoot: result.cid, node: dir([['f', file('bafkqaaa')]], result.cid) })
    expect(next.cid).toBe(result.cid)
    expect(args.fetchCandidate).toHaveBeenCalledWith(result.cid)
  })
  it('rejects overlapping session use', async () => {
    const { args, session } = await setup(), first = await materializeUnixFSWithWriter({ ...args, node: dir() })
    session.busy = true
    await expect(loadUnixFSWriterSession({ ...args, root: first.cid })).rejects.toThrow('active')
    await expect(snapshotUnixFSWriterSession({ writerSession: session, secret: new Uint8Array(32) })).rejects.toThrow('active')
    await expect(materializeUnixFSWithWriter({ ...args, oldRoot: first.cid, node: dir([], first.cid) })).rejects.toThrow('active')
  })
})
