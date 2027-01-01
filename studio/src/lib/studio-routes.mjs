import { buildAppStatePath, parseAppStatePath } from './malt-client.mjs'

const pages = ['signin', 'register', 'app-store', 'profile', 'administration', 'buckets']
const prefix = base => base.replace(/\/+$/, '')

export function readStudioRoute(base, location) {
  const { pathname, search } = location
  const page = pages.find(name => pathname.replace(/\/+$/, '') === prefix(base) + '/' + name)
  if (page) return { page, bucketID: '', path: '' }
  const target = parseAppStatePath(base, pathname)
  if (!target?.bucketID) return { page: 'buckets', bucketID: '', path: '' }
  return { page: 'workspace', ...target, files: new URLSearchParams(search).get('view') === 'files' }
}

export function studioPath(base, route) {
  if (route.bucketID) {
    const path = buildAppStatePath(base, route.bucketID, route.path)
    return path + (route.files ? '?view=files' : '')
  }
  return prefix(base) + '/' + (pages.includes(route.page) ? route.page : 'buckets')
}

// A protected deep link can survive the sign-in screen. Only reconstruct
// known same-origin destinations, never use a caller's redirect URL.
export function signInTarget(base, state) {
  if (typeof state?.destination !== 'string') return null
  const target = state.destination
  if (!target.startsWith('/') || target.startsWith('//') || target.includes('\\')) return null
  const route = readStudioRoute(base, new URL(target, window.location.origin))
  return route.bucketID || ['app-store', 'profile', 'administration'].includes(route.page) ? route : null
}
