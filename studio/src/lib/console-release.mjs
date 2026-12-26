export const consoleReleaseChangedCode = 'MALT_CONSOLE_RELEASE_CHANGED'

export async function assertCurrentConsoleRelease({
  buildVersion,
  indexURL,
  sourceDocument = globalThis.document,
  locationURL = globalThis.location?.href,
  fetchImpl = globalThis.fetch,
  reload = () => globalThis.location?.reload(),
  timeoutMs = 8_000
}) {
  const version = String(buildVersion || '').trim()
  if (!version || !sourceDocument || !locationURL || typeof fetchImpl !== 'function') {
    return
  }
  const currentEntryURL = consoleEntryURL(sourceDocument, locationURL)
  if (!currentEntryURL) {
    throw new Error('current Console entry module is unavailable')
  }
  const controller =
    timeoutMs > 0 && typeof globalThis.AbortController === 'function'
      ? new globalThis.AbortController()
      : null
  const timeout = controller
    ? globalThis.setTimeout(() => controller.abort(), timeoutMs)
    : null
  const requestOptions = {
    cache: 'no-store',
    credentials: 'same-origin',
    headers: { Accept: 'text/html' },
    ...(controller ? { signal: controller.signal } : {})
  }
  let response
  let source
  try {
    response = await fetchImpl(indexURL, requestOptions)
    if (!response.ok) {
      throw new Error(`current Console release request failed (${response.status})`)
    }
    source = await response.text()
  } catch (err) {
    if (controller?.signal.aborted) {
      throw new Error(`current Console release request timed out after ${timeoutMs} ms`)
    }
    throw err
  } finally {
    if (timeout != null) {
      globalThis.clearTimeout(timeout)
    }
  }
  const Parser = sourceDocument.defaultView?.DOMParser || globalThis.DOMParser
  if (typeof Parser !== 'function') {
    throw new Error('DOMParser is unavailable for Console release validation')
  }
  const html = new Parser().parseFromString(source, 'text/html')
  const activeEntryURL = consoleEntryURL(
    html,
    response.url || new URL(indexURL, locationURL).toString()
  )
  if (!activeEntryURL) {
    throw new Error('active Console entry module is unavailable')
  }
  if (activeEntryURL === currentEntryURL) {
    return
  }
  const changed = new Error(
    `Console release ${version} was replaced; reloading the active release`
  )
  changed.code = consoleReleaseChangedCode
  reload()
  throw changed
}

export function consoleEntryURL(sourceDocument, baseURL) {
  const scripts = Array.from(sourceDocument.querySelectorAll('script[type="module"][src]'))
  const entry = scripts.find((script) => !String(script.getAttribute('src')).includes('/@vite/client'))
  const source = entry?.getAttribute('src')
  return source ? new URL(source, baseURL).toString() : ''
}
