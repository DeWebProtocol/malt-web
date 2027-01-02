import { inlineRawBytes } from '../lib/inline-raw.mjs'
import { CID } from 'multiformats/cid'
import { sha256 } from 'multiformats/hashes/sha2'
import { authenticationDirectoryEntries, writerBackendForRoot } from '../lib/unixfs-writer.mjs'
import { resolveWriterBinding } from '../lib/writer-lookup.mjs'

// The host chooses the projection. The sandbox never receives directory
// candidates, arbitrary Bucket files or a capability to extend the selection.
export const appSelection = Object.freeze([
  { path: 'app.json', depth: 0 },
  { path: 'data', depth: 4 }
])

const text = new TextEncoder()
const decode = new TextDecoder('utf-8', { fatal: true })

export async function verifyGraph(graph, { root, layout }, createReader, signal) {
  if (graph?.root !== root || graph.layout !== layout || !Object.hasOwn(graph.sets, root) ||
      Object.keys(graph.sets).length > 32 || Object.keys(graph.blocks).length > 576) {
    throw new Error('Unexpected Bucket snapshot')
  }
  const reader = await createReader()
  const objects = new Map(), targets = new Set(), blocks = new Map()
  try {
    const pending = [root]
    while (pending.length) {
      signal?.throwIfAborted()
      const cid = pending.pop()
      if (objects.has(cid)) continue
      const input = text.encode(JSON.stringify(graph.sets[cid]))
      const result = await reader.prepareAuthentication(writerBackendForRoot(cid), input)
      const candidate = JSON.parse(typeof result === 'string' ? result : decode.decode(result))
      if (candidate.root !== cid) throw new Error('Snapshot directory differs from selected Root')
      objects.set(cid, { candidate })
      for (const target of authenticationDirectoryEntries(candidate).values()) {
        if (target.kind === 'prefix' && Object.hasOwn(graph.sets, target.cid)) pending.push(target.cid)
        if (target.kind === 'cas' && !inlineRawBytes(target.cid)) targets.add(target.cid)
      }
    }
    if (objects.size !== Object.keys(graph.sets).length) throw new Error('Unlinked snapshot directory')
    for (const [id, data] of Object.entries(graph.blocks)) {
      signal?.throwIfAborted()
      if (!targets.has(id) || typeof data !== 'string') throw new Error('Unlinked snapshot block')
      const bytes = Uint8Array.from(atob(data), char => char.charCodeAt(0))
      if (CID.createV1(CID.parse(id).code, await sha256.digest(bytes)).toString() !== id) {
        throw new Error('Snapshot block differs from selected CID')
      }
      blocks.set(id, bytes)
    }
  } finally {
    reader.terminate()
  }
  const session = { root, layout, objects }
  return { blocks, objects, resolve: request => resolveWriterBinding(session, request) }
}

// Rebuild the ArcSets from the untrusted transport, including on IndexedDB
// restore. Keep only the last verified graph in this workspace instance.
export function createAppGraph({ storage, fetchGraph, createReader }) {
  let current, retained
  const scopeKey = identity => JSON.stringify({ ...identity, root: '' })

  function persist(identity, graph) {
    if (!storage.available) return
    const secret = storage.createSecret()
    void storage.write(identity, { secret, snapshot: JSON.stringify(graph) })
      .catch(() => {}).finally(() => secret.fill(0))
  }

  async function open(identity, request) {
    if (retained?.key === JSON.stringify(identity)) return retained.graph
    const { signal } = request
    const cached = storage.available && await storage.read(identity).catch(() => null)
    if (cached) {
      cached.secret.fill(0)
      try {
        return await verifyGraph(JSON.parse(cached.snapshot), request, createReader, signal)
      } catch {
        signal?.throwIfAborted()
        await storage.remove(identity).catch(() => {})
      }
    }
    const graph = await fetchGraph({ ...request, select: appSelection, require: 'app.json', blocks: true })
    if (graph.matched === false) return null
    const verified = await verifyGraph(graph, request, createReader, signal)
    signal?.throwIfAborted()
    persist(identity, graph)
    return verified
  }
  return {
    async load(identity, request) {
      const key = JSON.stringify(identity)
      if (current?.key !== key) {
        const pending = open(identity, request)
        current = { key, pending }
        pending.catch(() => { if (current?.pending === pending) current = null })
      }
      const loading = current
      const graph = await loading.pending
      request.signal?.throwIfAborted()
      if (current !== loading) throw new DOMException('Snapshot changed', 'AbortError')
      current.graph = graph
      if (graph) retained = { key, scope: scopeKey(identity), root: identity.root, graph }
      return graph
    },
    get(identity) {
      if (current?.key === JSON.stringify(identity)) return current.graph
    },
    hint(identity) {
      return retained?.scope === scopeKey(identity) ? retained.root : ''
    },
    // Session objects have already been imported by the Writer and its
    // receipt verified. Use only the projection linked to the accepted Head.
    accept(identity, session, uploaded) {
      const { root, layout } = identity
      if (session.root !== root || session.layout !== layout || !this.hint(identity)) return
      const objects = new Map(), blocks = new Map()
      const pending = [[root, '']]
      let size = 0
      while (pending.length) {
        const [cid, path] = pending.pop()
        if (objects.has(cid)) continue
        const candidate = session.objects.get(cid)?.candidate ?? retained.graph.objects.get(cid)?.candidate
        if (candidate?.root !== cid || objects.size >= 32) return
        objects.set(cid, { candidate })
        for (const [name, target] of authenticationDirectoryEntries(candidate)) {
          const child = path ? path + '/' + name : name
          if (name !== '@payload' && child !== 'app.json' && child !== 'data' &&
              !(child.startsWith('data/') && child.split('/').length <= 5)) continue
          if (target.kind === 'prefix') {
            pending.push([target.cid, child])
          } else if (target.kind === 'cas' && !blocks.has(target.cid) && !inlineRawBytes(target.cid)) {
            const bytes = uploaded(target.cid) ?? retained.graph.blocks.get(target.cid)
            if (!bytes) continue // Optional hints. Payload reads still rehash each block.
            size += bytes.byteLength
            if (size > 5 * 1024 * 1024 || blocks.size >= 576) return
            blocks.set(target.cid, bytes)
          }
        }
      }
      const selected = { root, layout, objects }
      const graph = { objects, blocks, resolve: request => resolveWriterBinding(selected, request) }
      const key = JSON.stringify(identity)
      retained = { key, scope: scopeKey(identity), root, graph }
      current = { key, graph, pending: Promise.resolve(graph) }
      if (!storage.available) return
      // Keep serialization off the acknowledgement path and skip superseded saves.
      setTimeout(() => {
        if (retained?.graph !== graph) return
        const sets = Object.fromEntries([...objects].map(([id, value]) => [id, value.candidate.state]))
        const encoded = {}
        for (const [id, bytes] of blocks) {
          let binary = ''
          for (let i = 0; i < bytes.length; i += 16384) binary += String.fromCharCode(...bytes.subarray(i, i + 16384))
          encoded[id] = btoa(binary)
        }
        persist(identity, { root, layout, sets, blocks: encoded })
      }, 0)
    },
    leave() { current = null },
    clear() { current = retained = null }
  }
}
