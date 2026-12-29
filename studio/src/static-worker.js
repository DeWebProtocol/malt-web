// The build supplies the trusted static origin in cdn. Handle only Studio's
// integrity-marked entry files. Never forward the original request to the CDN.
self.addEventListener('install', event => event.waitUntil(self.skipWaiting()))
self.addEventListener('activate', event => event.waitUntil(self.clients.claim()))

self.addEventListener('fetch', event => {
  const request = event.request
  if (request.method !== 'GET' || !request.integrity || !['script', 'style'].includes(request.destination)) return
  const url = new URL(request.url)
  if (url.origin !== self.location.origin || url.search || !/^\/assets\/index-[\w-]{8}\.(js|css)$/.test(url.pathname)) return
  event.respondWith(deliver(request, url.pathname))
})

async function deliver(request, path) {
  const abort = new AbortController()
  const timer = setTimeout(() => abort.abort(), path.endsWith('.js') ? 3000 : 1500)
  try {
    const response = await fetch(cdn + path, {
      credentials: 'omit', redirect: 'error', integrity: request.integrity, signal: abort.signal
    })
    const type = response.headers.get('content-type')?.split(';')[0].trim()
    const valid = path.endsWith('.css') ? type === 'text/css' : ['application/javascript', 'text/javascript'].includes(type)
    if (response.status !== 200 || !valid) throw new Error('Invalid static entry')
    // A new response keeps the original module URL for imports and new Worker().
    return new Response(await response.blob(), { headers: { 'Content-Type': type, 'X-Content-Type-Options': 'nosniff' } })
  } catch {
    return fetch(request)
  } finally {
    clearTimeout(timer)
  }
}
