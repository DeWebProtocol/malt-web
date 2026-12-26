
// The selectors must travel in the immutable GET identity, never in a body.
export function isSnapshotRequest(input, profile = 'malt.authentication/5') {
  const url = new URL(String(input))
  return url.pathname.startsWith('/api/resolve/') && url.searchParams.get('profile') === profile
}
export function snapshotRequest(input) {
  const url = new URL(String(input))
  const [root, ...segments] = url.pathname.slice('/api/resolve/'.length).split('/').map(decodeURIComponent)
  const names = url.searchParams.get('labels') === 'path' && segments.length ? [segments.join('/')] : segments
  return {
    profile: url.searchParams.get('profile'), root,
    steps: [...names.map((name) => (Buffer.from(name).toString('base64'))),
      ...(url.searchParams.get('payload') === '1' ? ['QHBheWxvYWQ='] : [])],
    operation: url.searchParams.get('operation'),
    ...(url.searchParams.has('start') ? { start: url.searchParams.get('start') } : {}),
    ...(url.searchParams.has('end') ? { end: url.searchParams.get('end') } : {})
  }
}
