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
  const visible = derived(() => {
    const find = query.value.trim().toLowerCase()
    const items = props.buckets.filter(
      (b) => !find || [b.name, b.id].some((text) => text.toLowerCase().includes(find))
    )
    if (order.value === 'name') items.sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }))
    if (order.value === 'usage') items.sort((a, b) => bucketUsageBytes(b) - bucketUsageBytes(a))
    if (order.value === 'recent') items.sort((a, b) => Date.parse(b.updated_at) - Date.parse(a.updated_at))
    return items
  })
  return bindings(
    { query, order, list, visible },
    { formatDate, bucketUsagePercent, formatStorage, bucketUsageBytes, canManageBucket, canDeleteBucket }
  )
}
