import { CID } from 'multiformats/cid'
import { maltManifestCodecV2, preloadUnixFSWriterSession } from './malt-client.mjs'
import { authenticationDirectoryEntries } from './unixfs-writer.mjs'
import { unixFSLayoutRootedV1 } from './unixfs-layout.mjs'

// The caller owns a dedicated writer. Never reuse or retire the editor's
// authentication handles when inspecting a historical commit.
async function directoryPair(access, before, after, writer) {
  const session = {}
  async function load(root) {
    if (!root) return new Map()
    const timeout = AbortSignal.timeout(30_000)
    const signal = access.signal ? AbortSignal.any([access.signal, timeout]) : timeout
    await preloadUnixFSWriterSession({
      ...access, root, signal, writer, writerSession: session, lazy: true
    })
    return authenticationDirectoryEntries(session.objects.get(session.root).candidate)
  }
  try {
    // Retaining the verified base handle lets the Gateway send ?base=...
    // and WASM apply the delta and check the result against the signed root.
    const previous = await load(before)
    const current = await load(after)
    return [previous, current]
  } finally {
    if (session.backend) await writer.closeAuthentication(session.backend)
  }
}

function isDirectory(ref, rooted) {
  return ref && (rooted ? ref.kind === 'prefix' : CID.parse(ref.cid).code === maltManifestCodecV2)
}

export async function branchChanges(access, before, after, writer, report = () => {}) {
  if (before === after) return []
  const rooted = access.layout === unixFSLayoutRootedV1
  const pending = [{ before, after, prefix: '' }]
  const rows = []
  let directories = 0
  while (pending.length) {
    access.signal?.throwIfAborted()
    const pair = pending.pop()
    if (++directories > 4096) throw new Error('Too many changed directories in this version.')
    report({ key: 'Verifying directory {index} · {count} changes found', values: { index: directories, count: rows.length } })
    const [previous, current] = await directoryPair(access, pair.before, pair.after, writer)
    access.signal?.throwIfAborted()
    for (const name of new Set([...previous.keys(), ...current.keys()])) {
      if (name === '@payload') continue
      const parts = name.split('/')
      if ((rooted && parts.length !== 1) || parts.some(p => !p || p === '.' || p === '..' || p.startsWith('@') || p.includes('\0'))) {
        throw new Error('Invalid directory label in version')
      }
      const old = previous.get(name)
      const next = current.get(name)
      if (old?.cid === next?.cid) continue
      const path = pair.prefix + name
      if (isDirectory(old, rooted) && isDirectory(next, rooted)) {
        // Flat paths already belong to the root map. For rooted Buckets,
        // descend only into changed pairs. Added/deleted subtrees stay folded.
        if (rooted) pending.push({ before: old.cid, after: next.cid, prefix: path + '/' })
        continue
      }
      if (rows.length >= 10000) throw new Error('This version exceeds 10,000 changed entries.')
      const directory = isDirectory(old, rooted) || isDirectory(next, rooted)
      rows.push({ path: directory ? path + '/' : path, from: old?.cid, to: next?.cid,
        status: !old ? 'Added' : !next ? 'Deleted' : 'Modified' })
    }
  }
  return rows.sort((a, b) => a.path < b.path ? -1 : a.path > b.path ? 1 : 0)
}
