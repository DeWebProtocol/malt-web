import { expect, it, vi } from 'vitest'
import { authenticationWriter, encode, decode, label, rawCID, candidateShape } from './helpers/authentication.mjs'
import { createAppGraph, verifyGraph } from '../src/apps/graph.mjs'

const reader = () => ({ ...authenticationWriter(), terminate: vi.fn() })
async function fixture() {
  const bytes = encode({ task: 1 })
  const cid = await rawCID(bytes)
  const sets = {}
  async function directory(name, target) {
    const state = candidateShape('', [
      { label: label(name), target }, { label: label('@payload'), target: cid }
    ]).state
    const { root } = decode(await reader().prepareAuthentication('kzg', encode(state)))
    sets[root] = state
    return root
  }
  const child = await directory('task.json', cid)
  const root = await directory('data', child)
  const request = { root, layout: 'rooted-v1' }
  return { child, cid, request, graph: { ...request, sets, blocks: { [cid]: Buffer.from(bytes).toString('base64') } } }
}

it('resolves linked directories and checks each ArcSet and CAS block against the selected root', async () => {
  const { child, cid, request, graph } = await fixture()
  const result = await verifyGraph(graph, request, reader)
  expect(result.resolve({ ...request, path: 'data/task.json' }).payload).toBe(cid)
  expect(result.resolve({ ...request, path: 'data/missing' })).toBeUndefined()
  await expect(verifyGraph(graph, { ...request, root: child }, reader)).rejects.toThrow(/snapshot/)
  await expect(verifyGraph({ ...graph, blocks: { [cid]: 'AA==' } }, request, reader)).rejects.toThrow(/CID/)
  graph.sets[child].entries.pop()
  await expect(verifyGraph(graph, request, reader)).rejects.toThrow(/Root/)
})

it('shares one request, revalidates persisted snapshots and evicts corrupt data', async () => {
  const { request, graph } = await fixture()
  const fetchGraph = vi.fn(async () => graph)
  let snapshot
  const storage = { available: true, createSecret: () => new Uint8Array(32),
    read: async () => snapshot && { snapshot, secret: new Uint8Array(32) },
    write: async (_, data) => { snapshot = data.snapshot }, remove: vi.fn(async () => {}) }
  const createReader = vi.fn(reader)
  const cache = createAppGraph({ storage, fetchGraph, createReader })
  const load = () => cache.load(request, request)
  const [a, b] = await Promise.all([load(), load()])
  expect(a).toBe(b)
  cache.clear()
  await load()
  expect(fetchGraph).toHaveBeenCalledTimes(1)
  expect(createReader).toHaveBeenCalledTimes(2)
  snapshot = '{}'
  cache.clear()
  await load()
  expect(storage.remove).toHaveBeenCalledOnce()
  expect(fetchGraph).toHaveBeenCalledTimes(2)
})

it('keeps a scoped verified projection after publication and rechecks persisted inputs on a cold start', async () => {
  const { request, graph, cid } = await fixture()
  const identity = { ...request, profile: 'alice', bucketID: 'demo' }
  const fetchGraph = vi.fn(async () => graph)
  let saved
  const storage = { available: true, createSecret: () => new Uint8Array(32), read: async () => saved,
    write: async (_, data) => { saved = data }, remove: vi.fn(async () => {}) }
  const cache = createAppGraph({ storage, fetchGraph, createReader: reader })
  const old = await cache.load(identity, request)
  const state = structuredClone(graph.sets[request.root])
  state.entries.push({ label: label('app.json'), target: cid })
  const candidate = decode(await reader().prepareAuthentication('kzg', encode(state)))
  const next = { ...identity, root: candidate.root }
  cache.accept(next, { ...next, objects: new Map([[candidate.root, { candidate }]]) }, () => undefined)
  cache.leave()
  expect(cache.hint(identity)).toBe(candidate.root)
  expect(cache.hint({ ...identity, profile: 'bob' })).toBe('')
  const accepted = await cache.load(next, next)
  expect(accepted.resolve({ ...next, path: 'data/task.json' }).payload).toBe(cid)
  expect(accepted.blocks.get(cid)).toEqual(old.blocks.get(cid))
  await vi.waitFor(() => expect(JSON.parse(saved.snapshot).root).toBe(candidate.root))
  cache.clear()
  expect(cache.hint(next)).toBe('')
  expect((await cache.load(next, next)).resolve({ ...next, path: 'app.json' }).payload).toBe(cid)
  expect(fetchGraph).toHaveBeenCalledOnce()
})

it('discovers store instances from just the verified binding, ignoring corrupt and inaccessible Buckets', async () => {
  const { discoverApps } = await import('../src/apps/instances.js')
  const client = await import('../src/lib/malt-client.mjs')
  const release = await import('../src/apps/release-root.mjs')
  const packages = await import('../src/apps/packages.mjs')
  const manifest = { id: 'example.tally', name: 'Tally', version: '0.0.1' }
  const root = 'b' + 'c'.repeat(80)
  const bytes = encode({ id: manifest.id, version: manifest.version, root })
  const cid = await rawCID(bytes)
  const state = candidateShape('', [{ label: label('app.json'), target: cid }]).state
  const main = decode(await reader().prepareAuthentication('kzg', encode(state)))
  const layout = 'rooted-v1'
  const graph = { root: main.root, layout, sets: { [main.root]: state }, blocks: { [cid]: Buffer.from(bytes).toString('base64') } }
  const open = vi.spyOn(client, 'fetchBucketOpening').mockImplementation(async ({ bucketID }) => ({
    main, graph: bucketID === 'bad' ? { ...graph, blocks: { [cid]: 'AA==' } } : graph
  }))
  const create = vi.spyOn(release, 'createReleaseWriter').mockImplementation(reader)
  const iconSha256 = 'a'.repeat(64)
  const catalog = vi.spyOn(packages, 'getCatalog').mockResolvedValue([
    { manifest: { ...manifest, version: '0.0.2' }, root: 'newer', publisherId: 'studio', iconSha256: 'b'.repeat(64) },
    { manifest, root, publisherId: 'studio', iconSha256 }
  ])
  const publish = vi.fn()
  try {
    const buckets = [{ id: 'good' }, { id: 'bad' }, { id: 'encrypted', encryption: 'e2ee' },
      { id: 'archived', state: 'archived' }, { id: 'empty', layout_editable: true }]
      .map(bucket => ({ layout, open_snapshot: true, ...bucket }))
    const complete = await discoverApps(buckets, { signal: new AbortController().signal }, null, publish)
    expect(complete).toBe(false)
    expect(open).toHaveBeenCalledTimes(2)
    expect(open.mock.calls[0][0].select).toEqual([{ path: 'app.json', depth: 0 }])
    expect(publish).toHaveBeenCalledOnce()
    expect(publish).toHaveBeenCalledWith(buckets[0], { id: manifest.id, name: 'Tally', publisherId: 'studio', iconSha256 })
  } finally {
    open.mockRestore()
    create.mockRestore()
    catalog.mockRestore()
  }
})

it('requires a verified main commit even when the opening response omits cached data', async () => {
  const { fetchBucketOpening } = await import('../src/lib/malt-client.mjs')
  const { request } = await fixture()
  const main = { bucket_id: 'demo', name: 'main', kind: 'main', state: 'open', revision: 1,
    root: request.root, commit_id: 'unverified' }
  const refs = { default_branch: 'main', revision: 2, branches: [main] }
  const fetch = vi.fn(async () => Response.json({ refs, graph: null, signing: { author: 'user', merge_key: 'test' } }))
  vi.stubGlobal('fetch', fetch)
  try {
    await expect(fetchBucketOpening({ baseURL: 'https://example.org', bucketID: 'demo', ...request })).rejects.toThrow(/commit/i)
    expect(JSON.parse(fetch.mock.calls[0][1].body)).toMatchObject({ open: true, root: request.root })
  } finally {
    vi.unstubAllGlobals()
  }
})

it('serves the workspace root and a nested app read without waiting for an editable Writer', async () => {
  const { request, graph, cid } = await fixture()
  const { createWriter } = await import('../src/workspace/writer.js')
  const release = await import('../src/apps/release-root.mjs')
  const { createVerifiedContentCache } = await import('../src/lib/verified-content-cache.mjs')
  const { readContent, createBucketScope } = await import('../src/lib/malt-client.mjs')
  const scope = createBucketScope({ bucketID: 'demo', profile: 'user', baseURL: 'https://example.org' })
  const head = { root: request.root, bucket_id: scope.bucketID, revision: 1 }
  const cells = Object.fromEntries(Object.entries({
    signedIn: true, canWriteBucket: true, selectedBucket: { layout: request.layout, graph_snapshot: true },
    identity: { tenant_id: 'org', principal_id: 'user' }, root: request.root, activeProfile: scope.profile,
    bucketHeadScope: scope, bucketHead: head, localHead: head, ipaWriterPreference: '', apiKey: '',
    writeOperationPending: false, showFiles: false
  }).map(([k, value]) => [k, { value }]))
  const fetch = vi.fn(async () => Response.json(graph))
  const create = vi.spyOn(release, 'createReleaseWriter').mockImplementation(reader)
  vi.stubGlobal('fetch', fetch)
  try {
    const contentCache = createVerifiedContentCache({ resolveBinding: q => runtime.readWriterBinding(q) })
    const runtime = createWriter({ ...cells, writerSnapshotCache: { available: false }, verifiedContentCache: contentCache },
      { currentBucketScope: () => scope }, {}, { observe() {} })
    const options = { ...scope, ...request, contentCache }
    expect((await runtime.readWriterBinding(options)).payload).toBe(cid)
    const file = await readContent({ ...options, path: 'data/task.json' })
    expect(decode(file.bytes)).toEqual({ task: 1 })
    expect(fetch).toHaveBeenCalledOnce()
    expect(JSON.parse(fetch.mock.calls[0][1].body)).toMatchObject({ root: head.root, require: 'app.json', blocks: true })
  } finally {
    create.mockRestore()
    vi.unstubAllGlobals()
  }
})
