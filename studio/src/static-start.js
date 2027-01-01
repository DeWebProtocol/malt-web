// The build supplies the entry paths and integrity hashes in assets.
async function enableStaticDelivery() {
  const workers = navigator.serviceWorker
  if (!workers || workers.controller) return
  const script = new URL('/studio-static.js', location.origin).href
  const existing = await workers.getRegistration('/')
  if ([existing?.active, existing?.waiting, existing?.installing].some(w => w && w.scriptURL !== script)) return
  await workers.register(script, { updateViaCache: 'none' })
  if (!workers.controller) {
    await new Promise(resolve => workers.addEventListener('controllerchange', resolve, { once: true }))
  }
}

// The document always starts from Studio, including when registration is blocked.
await Promise.race([
  enableStaticDelivery().catch(() => {}),
  new Promise(resolve => setTimeout(resolve, 500))
])
for (const [path, integrity] of Object.entries(assets)) {
  const style = path.endsWith('.css')
  const element = document.createElement(style ? 'link' : 'script')
  element.crossOrigin = 'anonymous'
  element.integrity = integrity
  if (style) {
    element.rel = 'stylesheet'
    element.href = path
  } else {
    element.type = 'module'
    element.src = path
  }
  document.head.append(element)
}
