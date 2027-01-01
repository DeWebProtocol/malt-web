import { authenticationDirectoryEntries } from './unixfs-writer.mjs'
import { unixFSLayoutFlatV1, unixFSLayoutRootedV1 } from './unixfs-layout.mjs'

// Only call on the live, locally verified Writer. Cache the index by immutable
// candidate identity, never by a Root or label supplied over the network.
const indexes = new WeakMap()
function lookup(session, root, name) {
  const candidate = session.objects.get(root)?.candidate
  if (!candidate || candidate.root !== root) return
  let index = indexes.get(candidate)
  if (!index) {
    index = authenticationDirectoryEntries(candidate)
    indexes.set(candidate, index)
  }
  return index.get(name)
}

export function resolveWriterBinding(session, { root, layout, path = '' }, missing) {
  if (!root || session?.root !== root || session.layout !== layout || session.busy || !session.objects) return
  const parts = path ? path.split('/') : []
  if (parts.length > 128 || parts.some(p => !p || p === '.' || p === '..' || p.startsWith('@') || p.includes('\0'))) return
  if (layout !== unixFSLayoutFlatV1 && layout !== unixFSLayoutRootedV1) return
  let target = { cid: root, kind: 'prefix' }
  for (const name of layout === unixFSLayoutFlatV1 && path ? [path] : parts) {
    if (target.kind !== 'prefix') return
    if (!session.objects.has(target.cid)) return missing?.(target.cid)
    target = lookup(session, target.cid, name)
    if (!target) return
  }
  const directory = target.kind === 'prefix'
  if (directory && !session.objects.has(target.cid)) return missing?.(target.cid)
  const payload = directory ? lookup(session, target.cid, '@payload') : target
  if (payload?.kind !== 'cas' && payload?.kind !== 'positional') return
  const payloadKind = payload.kind === 'cas' ? 'raw' : 'positional'
  const targetKind = directory ? 'prefix' : payloadKind
  return Object.freeze({
    root, layout, path, key: target.cid, payload: payload.cid,
    targetKind, payloadKind, storageKind: targetKind
  })
}
