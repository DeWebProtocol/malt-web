const planNames = new Map([
  ['free', 'Free'],
  ['standard', 'Standard'],
  ['pro', 'Pro'],
  ['ultra', 'Ultra']
])

export function formatTier(tier, bytes) {
  const name = planNames.get(tier) || String(tier || '—')
  if (!Number.isSafeInteger(bytes) || bytes <= 0) return name
  for (const [unit, size] of [['TB', 1024 ** 4], ['GB', 1024 ** 3], ['MB', 1024 ** 2]]) {
    if (bytes % size === 0) return `${name} · ${bytes / size} ${unit}`
  }
  return `${name} · ${formatStorage(bytes)}`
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

export function formatDate(value, language) {
  const selected = new Date(String(value || ''))
  if (Number.isNaN(selected.getTime())) return '—'
  return new Intl.DateTimeFormat(language, {
    year: 'numeric',
    month: 'short',
    day: 'numeric'
  }).format(selected)
}
