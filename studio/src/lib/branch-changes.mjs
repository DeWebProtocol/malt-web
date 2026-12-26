import { readDirectory, statPath } from './malt-client.mjs'
import { verifyAuthenticatedContent, verifyAuthenticatedStat } from './authenticated-unixfs.mjs'

// Manifest names alone cannot identify edits: a file may retain its name
// and type while its target changes. Verify the two immutable trees locally.
export async function branchChanges(access, before, after, provider) {
  if (before === after) return []
  let remaining = 10000
  async function snapshot(root) {
    const entries = new Map()
    if (!root) return entries
    const pending = ['']
    const proof = { provider, expectedRoot: root, layout: access.layout, signal: access.signal }
    while (pending.length) {
      access.signal?.throwIfAborted()
      const path = pending.pop()
      const payload = await readDirectory({ ...access, root, path })
      await verifyAuthenticatedContent({ ...proof, expectedPath: path, payload })
      for (const entry of payload.entries) {
        if (--remaining < 0) throw new Error('Comparison exceeds 10,000 entries across both snapshots.')
        const child = path ? path + '/' + entry.name : entry.name
        if (entry.type === 'dir') {
          entries.set(child, 'dir')
          pending.push(child)
        } else {
          const stat = await statPath({ ...access, root, path: child })
          await verifyAuthenticatedStat({ ...proof, expectedPath: child, stat })
          entries.set(child, stat.key)
        }
      }
    }
    return entries
  }
  const left = await snapshot(before)
  const right = await snapshot(after)
  const changes = []
  for (const path of [...new Set([...left.keys(), ...right.keys()])].sort()) {
    const from = left.get(path)
    const to = right.get(path)
    if (from !== to) changes.push({ path, from, to, status: !from ? 'Added' : !to ? 'Deleted' : 'Modified' })
  }
  return changes
}
