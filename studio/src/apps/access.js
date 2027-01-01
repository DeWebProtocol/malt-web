// Package permissions are an upper bound. Approval, a matching verified
// Bucket head and the local preview switch can only narrow that bound.
export function canLaunch(session) {
  if (session?.approved !== true) return false
  if (session.source === 'embedded') return session.pkg.manifest.permissions?.includes('data.read') === true
  return session.source === 'store' || session.source === 'local'
}

export function supportsWrites(session) {
  if (!session) return false
  if (session.source === 'embedded') return session.pkg.manifest.permissions?.includes('data.write') === true
  return session.source === 'store' || session.source === 'local'
}

export function needsInitialization(session) {
  return session?.source === 'local' && !session.root && Object.keys(session.pkg.initial).length > 0
}

export function canEdit(session, atWritableHead, localEditing) {
  return Boolean(
    atWritableHead &&
    canLaunch(session) &&
    supportsWrites(session) &&
    (session.source !== 'local' || (localEditing && !needsInitialization(session)))
  )
}

// The selected head can advance before its records finish verification.
// Never pair a new revision with the previous session's Root. Same-Root
// commits still rotate the base, including while another operation is busy.
export function frameState(host, previous) {
  const { selectedRoot, headRoot, session } = host
  if ((selectedRoot === undefined || selectedRoot === session.root) &&
      (headRoot == null || headRoot === session.root)) return host
  const revision = previous && previous.session.root === session.root ? previous.revision : undefined
  return { ...host, revision, busy: true }
}

export function appSnapshot({ session, name, busy, writable, status, revision }) {
  const records = session.source === 'local' && !session.root ? session.pkg.initial : session.records
  return {
    approved: canLaunch(session),
    name,
    revision,
    status,
    busy,
    records,
    root: session.root || 'empty',
    writable: writable && supportsWrites(session),
    session
  }
}
