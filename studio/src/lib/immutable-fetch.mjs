const maxRetries = 4
const maxRetryDelayMs = 30_000

export function checkAbort(signal) {
  if (signal?.aborted) throw signal.reason ?? new DOMException('Request cancelled', 'AbortError')
}

function waitForRetry(delay, signal) {
  checkAbort(signal)
  return new Promise((resolve, reject) => {
    const abort = () => {
      clearTimeout(timer)
      signal?.removeEventListener('abort', abort)
      reject(signal.reason ?? new DOMException('Request cancelled', 'AbortError'))
    }
    const timer = setTimeout(() => {
      signal?.removeEventListener('abort', abort)
      resolve()
    }, delay)
    signal?.addEventListener('abort', abort, { once: true })
    if (signal?.aborted) abort()
  })
}

function retryAfterMilliseconds(response) {
  const value = response.headers.get('Retry-After')?.trim()
  if (!value) return 0
  if (/^\d+$/.test(value)) return Number(value) * 1000
  const date = Date.parse(value)
  return Number.isFinite(date) ? Math.max(0, date - Date.now()) : 0
}

// For immutable snapshot GETs and buffered CAS uploads only. Retry the exact
// request on rate limits. Publication and other failures stay with callers.
export async function fetchImmutableWithRetry(url, options) {
  for (let retry = 0; ; retry += 1) {
    checkAbort(options.signal)
    const response = await fetch(url, options)
    if (response.status !== 429 || retry === maxRetries) return response
    const delay = Math.max(
      1000 * 2 ** retry + Math.floor(Math.random() * 250),
      retryAfterMilliseconds(response)
    )
    // A longer server delay is surfaced to the caller, never retried early.
    if (delay > maxRetryDelayMs) return response
    try { await response.body?.cancel() } catch { /* The rejected body is no longer needed. */ }
    await waitForRetry(delay, options.signal)
  }
}
