import { describe, expect, it, vi } from 'vitest'
import {
  assertCurrentConsoleRelease,
  consoleEntryURL,
  consoleReleaseChangedCode
} from '../src/lib/console-release.mjs'

function documentWithEntry(path) {
  return new DOMParser().parseFromString(
    `<script type="module" src="/@vite/client"></script><script type="module" src="${path}"></script>`,
    'text/html'
  )
}

function indexResponse(path) {
  return new Response(`<script type="module" src="${path}"></script>`, {
    status: 200,
    headers: { 'Content-Type': 'text/html' }
  })
}

describe('Console release coherence', () => {
  it('selects the application entry rather than the Vite development client', () => {
    expect(
      consoleEntryURL(documentWithEntry('/src/main.js'), 'https://gateway.deweb.world/index.html')
    ).toBe('https://gateway.deweb.world/src/main.js')
  })

  it('keeps deferred resources on the currently loaded release', async () => {
    const reload = vi.fn()
    const fetchImpl = vi.fn(async () => indexResponse('/assets/index-current.js'))

    await expect(
      assertCurrentConsoleRelease({
        buildVersion: 'current-commit',
        indexURL: '/index.html',
        sourceDocument: documentWithEntry('/assets/index-current.js'),
        locationURL: 'https://gateway.deweb.world/app',
        fetchImpl,
        reload,
        timeoutMs: 0
      })
    ).resolves.toBeUndefined()

    expect(fetchImpl).toHaveBeenCalledWith('/index.html', {
      cache: 'no-store',
      credentials: 'same-origin',
      headers: { Accept: 'text/html' }
    })
    expect(reload).not.toHaveBeenCalled()
  })

  it('reloads before a deferred resource can mix Console releases', async () => {
    const reload = vi.fn()
    const fetchImpl = vi.fn(async () => indexResponse('/assets/index-new.js'))

    await expect(
      assertCurrentConsoleRelease({
        buildVersion: 'old-commit',
        indexURL: '/index.html',
        sourceDocument: documentWithEntry('/assets/index-old.js'),
        locationURL: 'https://gateway.deweb.world/app',
        fetchImpl,
        reload,
        timeoutMs: 0
      })
    ).rejects.toMatchObject({
      code: consoleReleaseChangedCode
    })

    expect(reload).toHaveBeenCalledOnce()
  })

  it('times out when the active index body stalls after its headers arrive', async () => {
    const fetchImpl = vi.fn(async (_url, options) => ({
      ok: true,
      status: 200,
      url: 'https://gateway.deweb.world/index.html',
      text: () =>
        new Promise((_resolve, reject) => {
          options.signal.addEventListener(
            'abort',
            () => reject(new DOMException('request aborted', 'AbortError')),
            { once: true }
          )
        })
    }))

    await expect(
      assertCurrentConsoleRelease({
        buildVersion: 'current-commit',
        indexURL: '/index.html',
        sourceDocument: documentWithEntry('/assets/index-current.js'),
        locationURL: 'https://gateway.deweb.world/app',
        fetchImpl,
        timeoutMs: 5
      })
    ).rejects.toThrow('current Console release request timed out after 5 ms')
  })
})
