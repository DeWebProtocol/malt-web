export const planLabels = new Map([
  ['free_1gb', 'Free · 1 GB'],
  ['pro_10gb', 'Pro · 10 GB'],
  ['pro_plus_100gb', 'Pro+ · 100 GB'],
  ['ultra_1tb', 'Ultra · 1 TB']
])

export function formatTier(tier) {
  return planLabels.get(tier) || String(tier || '—')
}

export function canManageBucket(value) {
  return value?.state === 'active' && (value?.role === 'owner' || value?.role === 'admin')
}

export function canDeleteBucket(value) {
  return value?.state !== 'archived' && value?.role === 'owner'
}

export function bucketUsageBytes(value) {
  return Number(value?.used_bytes || 0) + Number(value?.reserved_bytes || 0)
}

export function bucketUsagePercent(value) {
  const quota = Number(value?.quota_bytes || 0)
  if (!quota) return 0
  return Math.min(100, Math.max(0, bucketUsageBytes(value) / quota * 100))
}

export function formatStorage(value) {
  if (value == null || value === '') return '—'
  const size = Number(value)
  if (!Number.isFinite(size) || size < 0) return '—'
  if (size < 1024) return `${size} B`
  const units = ['KiB', 'MiB', 'GiB', 'TiB', 'PiB']
  let selected = size
  let unit = -1
  do {
    selected /= 1024
    unit += 1
  } while (selected >= 1024 && unit < units.length - 1)
  return `${selected >= 10 ? selected.toFixed(0) : selected.toFixed(1)} ${units[unit]}`
}

export function formatDate(value) {
  const selected = new Date(String(value || ''))
  if (Number.isNaN(selected.getTime())) return '—'
  return new Intl.DateTimeFormat(undefined, {
    year: 'numeric',
    month: 'short',
    day: 'numeric'
  }).format(selected)
}
