import { digest } from './approval-key.mjs'
import { dataChanges } from './bucket.mjs'

export function requireCurrent(valid) {
  if (!valid) throw new Error('STALE_APPROVAL')
}

// The request number is a handle to a private in-memory challenge, not an
// authorization. Only the trusted device can build and approve its contents.
export function parseCompletion(text, base) {
  if (typeof text !== 'string' || text.length > 2048) throw new Error('INVALID_INTENT')
  const source = text.trim()
  let value
  try { value = JSON.parse(source) } catch { throw new Error('INVALID_INTENT') }
  // Our CLI emits one compact object. Reject duplicate keys, coercions and
  // escaped lookalikes before any field can become an instruction.
  const fields = 'action,app,bucket_id,expected,project,request,root,task'
  if (!value || Object.keys(value).sort().join(',') !== fields || source !== JSON.stringify(value) ||
      value.request !== base.request || value.bucket_id !== base.bucket ||
      value.app !== 'studio.todo' || value.action !== 'complete' || value.expected !== false ||
      value.root !== base.root || ![value.project,value.task].every(id =>
        typeof id === 'string' && /^[a-z0-9-]{1,64}$/.test(id))) throw new Error('INVALID_INTENT')
  return Object.freeze(value)
}

export function compareBase(main, base) {
  requireCurrent(main?.bucket_id === base.bucket && main.name === 'main' &&
    main.commit_id === base.commit && main.revision === base.revision && main.root === base.root)
}

export function writableIdentity(bucket, user) {
  requireCurrent(bucket?.state === 'active' && !bucket.encryption &&
    ['owner','admin','writer'].includes(bucket.role) && user?.id && user.principal_id)
  return {
    account: user.id, tenant: user.tenant_id, user: user.principal_id,
    bucket: bucket.id, resource: bucket.tenant_id, role: bucket.role,
    principal: bucket.shared ? bucket.principal_id : user.principal_id,
    layout: bucket.layout, shared: !!bucket.shared
  }
}

export async function makeReview(app, base, intent, now = new Date()) {
  requireCurrent(+now >= base.issued && +now < base.expires)
  const {completionPlan} = await import('../../../studio-apps/todo/src/completion.mjs')
  const plan = completionPlan(app.records, intent, now)
  const {files, deletions} = dataChanges(app, {
    type:'commit', id:intent.request, root:base.root, changes:plan.changes
  })
  requireCurrent(!deletions.length && files.length === plan.changes.length &&
    files.reduce((size,f) => size + f.file.size,0) <= 1024 * 1024)
  const edits = plan.changes.map(({path,value}) => ({path,before:app.records[path] ?? null,after:value}))
  const zone = Intl.DateTimeFormat().resolvedOptions().timeZone
  const fingerprint = await digest({ purpose:'MALT Studio TODO completion', base, intent, zone,
    offset:now.getTimezoneOffset(), day:plan.day, title:plan.title, edits })
  return { title:plan.title, day:plan.day, zone, offset:now.getTimezoneOffset(), edits, files, fingerprint }
}

export function verifyReviewTime(review, now = new Date()) {
  const today = [now.getFullYear(),now.getMonth()+1,now.getDate()].map(n=>String(n).padStart(2,'0')).join('-')
  requireCurrent(today === review.day && now.getTimezoneOffset() === review.offset &&
    Intl.DateTimeFormat().resolvedOptions().timeZone === review.zone)
}
