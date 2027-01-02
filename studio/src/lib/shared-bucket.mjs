// A cross-account session is tied to the synthetic resource subject, not
// the guest's account key. The Gateway rotates the subject on role changes.
export function sharedIdentity(bucket) {
  if (bucket.shared !== true) return {}
  if (bucket.encryption || !['reader','writer'].includes(bucket.role) ||
      typeof bucket.principal_id !== 'string' || !/^(?:member_|maltshare_)[a-zA-Z0-9_.-]{1,160}$/.test(bucket.principal_id))
    throw new Error('Invalid shared Bucket identity.')
  return {shared:true, principal_id:bucket.principal_id}
}

export function signingScope(personal, bucket) {
  if (!bucket?.shared) return personal
  const {principal_id} = sharedIdentity(bucket)
  if (!bucket.tenant_id || !principal_id) throw new Error('Missing resource identity.')
  return {...personal,tenantId:bucket.tenant_id,principalId:principal_id}
}

// Preserve existing private cache keys. A fresh membership must not inherit
// a previous subject's write queue, pending push, graph or launch approvals.
export function bucketProfile(personal, bucket) {
  if (!bucket?.shared) return personal
  const {principal_id} = sharedIdentity(bucket)
  return JSON.stringify([personal, bucket.tenant_id, principal_id, bucket.role])
}

export function sameMembership(expected, current) {
  return Boolean(expected?.shared && current?.shared === true && !current.encryption &&
    expected.id === current.id && expected.tenant_id === current.tenant_id &&
    expected.principal_id === current.principal_id && expected.role === current.role &&
    expected.state === current.state && expected.layout === current.layout)
}
