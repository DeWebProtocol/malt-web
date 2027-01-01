import { inlineRawBytes } from '../lib/inline-raw.mjs'
import { validateLock } from '../../../studio-apps/format.mjs'
import { bucketCanOpen, fetchBranchCommit, fetchBucketOpening, fetchBucketRefs, readContentBlob } from '../lib/malt-client.mjs'
import { verifyAuthenticatedContent } from '../lib/authenticated-unixfs.mjs'
import { verifyGraph } from './graph.mjs'
import { createReleaseWriter } from './release-root.mjs'
import { findRelease, getCatalog } from './packages.mjs'

export function appIdentity({ pkg, manifest = pkg.manifest, publisherId, iconSha256 }) {
  return { id: manifest.id, name: manifest.name, publisherId, iconSha256 }
}

export function instanceLabel(bucket, app) {
  return bucket.name === app.name ? 'Default' : bucket.name
}

export function instancesFor(buckets, apps, identity) {
  if (!identity) return []
  return buckets.filter(bucket => {
    const app = apps.get(bucket.id)
    return bucketCanOpen(bucket) && app?.id === identity.id && app.publisherId === identity.publisherId
  })
}

// Only inspect the main binding. Never load code, records or launch approvals
// into the collection. Opening a card still verifies the entire application.
async function readBinding(bucket, access, withVerifier) {
  const path = 'app.json'
  const layout = bucket.layout
  if (bucket.open_snapshot) {
    const { main, graph } = await fetchBucketOpening({
      ...access, root: '', select: [{ path, depth: 0 }], require: path, blocks: true
    })
    if (!main.root || graph?.matched === false) return
    const request = { root: main.root, layout, path }
    const verified = await verifyGraph(graph, request, createReleaseWriter, access.signal)
    const binding = verified.resolve(request)
    if (binding?.targetKind !== 'raw') return
    const bytes = inlineRawBytes(binding.payload) ?? verified.blocks.get(binding.payload)
    if (!bytes) throw new Error('Missing app binding block')
    return bytes
  }
  const { branches: [main] } = await fetchBucketRefs(access)
  if (!main.root || !main.commit_id) return
  await fetchBranchCommit(access, main)
  const payload = await readContentBlob({ ...access, root: main.root, layout, path })
  if (payload.bytes.length > 1024 || payload.targetKind === 'prefix') return
  await withVerifier(access.signal, provider => verifyAuthenticatedContent({
    payload, expectedRoot: main.root, expectedPath: path, layout, provider, signal: access.signal
  }))
  return payload.bytes
}

export async function discoverApps(buckets, access, withVerifier, publish) {
  const pending = buckets.filter(bucket => bucketCanOpen(bucket) && !bucket.layout_editable).values()
  let catalog
  let complete = true
  async function scan() {
    for (const bucket of pending) {
      if (access.signal.aborted) return
      const signal = AbortSignal.any([access.signal, AbortSignal.timeout(12000)])
      try {
        const bytes = await readBinding(bucket, { ...access, bucketID: bucket.id, signal }, withVerifier)
        signal.throwIfAborted()
        let app
        if (bytes && bytes.length <= 1024) {
          let lock
          try {
            lock = validateLock(JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes)))
          } catch {
            // An ordinary file called app.json does not imply a store installation.
          }
          if (lock) {
            catalog ??= getCatalog(access.signal)
            app = appIdentity(findRelease(await catalog, lock))
          }
        }
        if (!signal.aborted) publish(bucket, app)
      } catch (error) {
        // A missing path is normal on Gateways without opening snapshots.
        // Failure never grants trust or changes an already verified display hint.
        if (error?.result?.absent_step == null) complete = false
      }
    }
  }
  await Promise.all([scan(), scan()])
  return complete
}
