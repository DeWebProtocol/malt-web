import { describe, it, expect, vi } from 'vitest'
import { CID } from 'multiformats/cid'
import { verifyAuthenticationLocally } from '@dewebprotocol/malt'
import { readAuthenticatedContent, verifyAuthenticatedContent, verifyAuthenticatedStat, withVerifiedUnixFSAbsence } from '../src/lib/authenticated-unixfs.mjs'
import { typedRoot, rawCID, payloadSelector, label } from './helpers/authentication.mjs'
vi.mock('@dewebprotocol/malt', () => ({ verifyAuthenticationLocally: vi.fn(async ({ request, result }) => ({ valid: result?.selected === JSON.stringify(request) })) }))
const proof = (q, resolved, fields = {}) => ({ profile: q.profile, resolved, selected: JSON.stringify(q), ...fields })
const encode = (text) => new TextEncoder().encode(text)

describe('typed UnixFS proof and byte binding', () => {
  it.each(['flat-v1', 'rooted-v1'])('binds the selected application layout %s for nested paths', async (layout) => {
    const bytes = encode('verified body'), target = await rawCID(bytes), root = typedRoot(2)
    const queries = []
    const payload = await readAuthenticatedContent({ root, layout, path: '目录/file', query: async (q) => { queries.push(q); return proof(q, target) }, get: async () => bytes })
    expect(queries[0].steps).toEqual(layout !== 'rooted-v1' ? [label('目录/file')] : [label('目录'), label('file')])
    await expect(verifyAuthenticatedContent({ payload, layout, expectedRoot: root, expectedPath: '目录/file' })).resolves.toMatchObject({ valid: true, payloadBound: true })
    await expect(verifyAuthenticatedContent({ payload, layout, expectedRoot: root, expectedPath: 'other' })).rejects.toThrow('proof')
    await expect(verifyAuthenticatedContent({ payload, layout, expectedRoot: typedRoot(2, 1, 9), expectedPath: '目录/file' })).rejects.toThrow('proof')
    payload.bytes[0] ^= 1
    await expect(verifyAuthenticatedContent({ payload, layout, expectedRoot: root, expectedPath: '目录/file' })).rejects.toThrow('display bytes')
  })
  it('adds an explicit payload selector only after resolving a Prefix Root', async () => {
    const bytes = encode('{"entries":[]}'), target = await rawCID(bytes, 0x310002), root = typedRoot(2), child = typedRoot(2, 1, 3)
    const queries = []
    const payload = await readAuthenticatedContent({ root, path: 'dir', query: async (q) => {
      queries.push(q); return proof(q, q.steps.at(-1) === payloadSelector ? target : child)
    }, get: async () => bytes })
    expect(queries.map((q) => q.steps)).toEqual([[label('dir')], [label('dir'), payloadSelector]])
    await expect(verifyAuthenticatedStat({ stat: payload, expectedRoot: root, expectedPath: 'dir' })).resolves.toMatchObject({ valid: true })
    const missing = structuredClone(payload); delete missing.authentication.payload
    await expect(verifyAuthenticatedStat({ stat: missing, expectedRoot: root, expectedPath: 'dir' })).rejects.toThrow('payload projection')
    const changed = structuredClone(payload); changed.payload = child
    await expect(verifyAuthenticatedStat({ stat: changed, expectedRoot: root, expectedPath: 'dir' })).rejects.toThrow('payload target')
  })
  it('flat directory labels point directly to manifests', async () => {
    const root = typedRoot(2), bytes = encode('{"entries":[]}'), cid = await rawCID(bytes, 0x310002), query = vi.fn(async (q) => proof(q, cid))
    const payload = await readAuthenticatedContent({ root, path: 'a/b', query, get: async () => bytes })
    expect(query).toHaveBeenCalledTimes(1)
    expect(payload.payload).toBe(cid)
    expect(payload.authentication.payload).toBeUndefined()
    await expect(verifyAuthenticatedContent({ payload, expectedRoot: root, expectedPath: 'a/b' })).resolves.toMatchObject({ valid: true })
  })
  it('binds measured ranges and deduplicates repeated immutable chunks', async () => {
    const root = typedRoot(2), positional = typedRoot(1, 2, 2, 2), bytes = encode('abcd'), chunk = await rawCID(bytes)
    const descriptor = encode(JSON.stringify({profile: 'malt.unixfs.chunks/1', chunk_size: '4', total_size: '8'})), metadataCID = await rawCID(descriptor)
    const get = vi.fn(async (cid) => cid === metadataCID ? descriptor : bytes)
    const query = async (q) => proof(q, positional, q.operation === 'range' ? { range: {
      metadata: { count: '2', payload_cid: {'/': metadataCID} }, segments: q.end === '0' ? [] : [{ target: chunk }, { target: chunk }]
    } } : {})
    const payload = await readAuthenticatedContent({ root, path: 'file', range: 'bytes=2-6', query, get })
    expect(new TextDecoder().decode(payload.bytes)).toBe('cdabc')
    expect(payload.contentRange).toBe('bytes 2-6/8')
    expect(get).toHaveBeenCalledTimes(2)
    const local = { root, layout: 'rooted-v1', path: 'file', key: positional, payload: positional,
      targetKind: 'positional', payloadKind: 'positional', storageKind: 'positional' }
    const ranges = vi.fn(query)
    const fromMap = await readAuthenticatedContent({ root, path: 'file', range: 'bytes=2-6', query: ranges, get, local })
    expect(ranges.mock.calls.map(([q]) => q.operation)).toEqual(['range', 'range'])
    const checkLocal = () => verifyAuthenticatedContent({ payload: fromMap, expectedRoot: root, expectedPath: 'file', layout: local.layout, local })
    await expect(checkLocal()).resolves.toMatchObject({ valid: true, payloadBound: true })
    fromMap.authentication.range.result.selected = 'different range'
    await expect(checkLocal()).rejects.toThrow('proof')
    await expect(verifyAuthenticatedContent({ payload, expectedRoot: root, expectedPath: 'file' })).resolves.toMatchObject({ valid: true })
    const swapped = structuredClone(payload); swapped.authentication.range.result.selected = 'other range'
    await expect(verifyAuthenticatedContent({ payload: swapped, expectedRoot: root, expectedPath: 'file' })).rejects.toThrow('proof')
    const changed = structuredClone(payload); changed.requestedRange = 'bytes=0-3'
    await expect(verifyAuthenticatedContent({ payload: changed, expectedRoot: root, expectedPath: 'file' })).rejects.toThrow('proof')
    const wrongRange = structuredClone(payload); wrongRange.contentRange = 'bytes 0-4/8'
    await expect(verifyAuthenticatedContent({ payload: wrongRange, expectedRoot: root, expectedPath: 'file' })).rejects.toThrow('display range')
    const missing = structuredClone(payload); missing.evidenceBlocks.clear()
    await expect(verifyAuthenticatedContent({ payload: missing, expectedRoot: root, expectedPath: 'file' })).rejects.toThrow('missing payload evidence')
  })
  it('rejects omitted or oversized segments, metadata errors and CID substitutions', async () => {
    const root = typedRoot(), positional = typedRoot(1, 1, 1, 2), bytes = encode('abc'), chunk = await rawCID(bytes)
    const descriptor = encode(JSON.stringify({profile: 'malt.unixfs.chunks/1', chunk_size: '4', total_size: '8'})), metadataCID = await rawCID(descriptor)
    const range = { metadata: { count: '2', payload_cid: {'/': metadataCID} }, segments: [{ target: chunk }, { target: chunk }] }
    const read = (value, get = async () => bytes) => readAuthenticatedContent({ root, path: 'file', query: async (q) => proof(q, positional, q.operation === 'range' ? { range: q.end === '0' ? {...value,segments:[]} : value } : {}), get: async cid => cid === metadataCID ? descriptor : get(cid) })
    await expect(read(range)).rejects.toThrow('length differs')
    await expect(read({ ...range, segments: [] })).rejects.toThrow('segment count')
    await expect(read({ ...range, metadata: { ...range.metadata, count: '9007199254740992' } })).rejects.toThrow('unsafe')
    await expect(read({ ...range, metadata: { ...range.metadata, count: '1' } })).rejects.toThrow('count')
    const nonRawMetadata = await rawCID(descriptor, 0x310002)
    await expect(read({ ...range, metadata: { ...range.metadata, payload_cid: { '/': nonRawMetadata } } })).rejects.toThrow('raw JSON')
    await expect(read(range, async () => encode('xxxx'))).rejects.toThrow('CID mismatch')
  })
  it('slices raw ranges after a complete CID check and rejects absent or invalid paths', async () => {
    const root = typedRoot(), bytes = encode('0123456789'), cid = await rawCID(bytes), query = async (q) => proof(q, cid)
    const payload = await readAuthenticatedContent({ root, path: 'file', range: 'bytes=3-5', query, get: async () => bytes })
    expect(payload.body).toBe('345')
    await expect(verifyAuthenticatedContent({ payload, expectedRoot: root, expectedPath: 'file' })).resolves.toMatchObject({ valid: true })
    for (const path of ['a//b', '../b', 'a/@payload', 'a/\0']) await expect(readAuthenticatedContent({ root, path, query })).rejects.toThrow('invalid UnixFS path')
    const unknownProfile = CID.createV1(0x3001ff, CID.parse(root).multihash).toString()
    await expect(readAuthenticatedContent({ root: unknownProfile, path: '', query })).rejects.toThrow('unsupported authentication Root')
  })
  it('checks node and payload absence against the selected request before reporting it', async () => {
    const root = typedRoot(), child = typedRoot(2, 1, 9), get = vi.fn()
    const run = (query, withVerifier = (_, check) => check({})) => withVerifiedUnixFSAbsence(
      () => readAuthenticatedContent({ root, path: 'dir/file', layout: 'rooted-v1', query, get }), withVerifier)
    const missing = (q, step, parent = child) => proof(q, '', { absent_step: String(step),
      traversal: { results: Array.from({ length: step }, () => ({ present: true, target: { '/': parent } })) } })
    await expect(run(q => missing(q, 0))).rejects.toThrow('path is absent (verified locally)')
    await expect(run(q => q.steps.at(-1) === payloadSelector ? missing(q, 2) : proof(q, child))).rejects.toThrow('payload binding is absent (verified locally)')
    const list = typedRoot(1, 1, 0, 2)
    await expect(run(q => q.steps.at(-1) === payloadSelector ? missing(q, 2, list) : proof(q, child))).rejects.toThrow('requires an authenticated Map')
    await expect(run(q => missing({ ...q, root: child }, 0))).rejects.toThrow('typed authentication proof failed')
    await expect(run(q => missing(q, 0), () => { throw new Error('verifier unavailable') })).rejects.toThrow('verifier unavailable')
    expect(get).not.toHaveBeenCalled()
  })
  it('preserves cancellation during local absence verification', async () => {
    const controller = new AbortController()
    vi.mocked(verifyAuthenticationLocally).mockImplementationOnce(async () => {
      controller.abort()
      return { valid: false, error: 'verification interrupted' }
    })
    const read = () => readAuthenticatedContent({ root: typedRoot(), path: 'missing',
      query: q => proof(q, '', { absent_step: '0' }) })
    await expect(withVerifiedUnixFSAbsence(read, (_, check) => check({}), controller.signal))
      .rejects.toMatchObject({ name: 'AbortError' })
  })
})
