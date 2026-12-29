import { instanceLabel } from '../apps/instances.js'
import {
  bucketUsageBytes,
  bucketUsagePercent,
  canManageBucket,
  canDeleteBucket,
  formatDate,
  formatStorage
} from '../lib/bucket-display.mjs'
import { cell, derived, bindings } from '../state/store.js'
export function createBucketCollectionModel(props, effects) {
  const query = cell('')
  const order = cell('default')
  const list = cell(false)
  const appFor = bucket => props.appBuckets?.get(bucket.id)
  const visible = derived(() => {
    const find = query.value.trim().toLowerCase()
    const counts = new Map()
    const items = props.buckets.map(bucket => {
      const app = appFor(bucket)
      const key = app && JSON.stringify([app.publisherId, app.id])
      if (key) counts.set(key, (counts.get(key) || 0) + 1)
      return { bucket, app, key, title: app?.name || bucket.name }
    }).filter(({ bucket, title }) => !find ||
      [title, bucket.name, bucket.id].some(text => text.toLowerCase().includes(find)))
    for (const item of items) {
      if (counts.get(item.key) > 1) {
        item.instance = instanceLabel(item.bucket, item.app)
      }
    }
    if (order.value === 'name') items.sort((a, b) => a.title.localeCompare(b.title, undefined, { numeric: true })
      || a.bucket.name.localeCompare(b.bucket.name, undefined, { numeric: true }))
    if (order.value === 'usage') items.sort((a, b) => bucketUsageBytes(b.bucket) - bucketUsageBytes(a.bucket))
    if (order.value === 'recent') items.sort((a, b) => Date.parse(b.bucket.updated_at) - Date.parse(a.bucket.updated_at))
    return items
  })
  return bindings(
    { query, order, list, visible },
    { formatDate, bucketUsagePercent, formatStorage, bucketUsageBytes, canManageBucket, canDeleteBucket }
  )
}
