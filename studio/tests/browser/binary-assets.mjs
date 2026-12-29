import assert from 'node:assert/strict'
import { mkdtemp, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { basename, join } from 'node:path'
import { test } from 'node:test'
import { maltWasmAssetsDirectory, resolveWasmAssetVersions } from '@dewebprotocol/malt/vite'
import { maltCoreRelease } from '@dewebprotocol/malt/release'
import { chromium } from 'playwright-core'
import { build } from 'vite'

const origin = 'https://studio.example'
const cdn = 'https://static.example'
const versions = resolveWasmAssetVersions()

test('Studio binary delivery in Chrome', { timeout: 90000 }, async t => {
  const dir = await mkdtemp(join(tmpdir(), 'studio-binaries-'))
  t.after(() => rm(dir, { recursive: true, force: true }))
  await build({
    configFile: false, logLevel: 'error', publicDir: false,
    build: { outDir: dir, emptyOutDir: false, rolldownOptions: {
      input: 'tests/browser/binary-probe.js', output: { entryFileNames: 'probe.js' }
    } }
  })
  const executablePath = process.env.CHROMIUM_PATH
  const browser = await chromium.launch(executablePath ? { executablePath } : { channel: 'chrome' })
  t.after(() => browser.close())

  for (const mode of ['healthy', 'quota', 'corrupt table', 'network failure', 'timeout', 'slow table']) {
    await t.test(mode, async t => {
      const context = await browser.newContext()
      t.after(() => context.close())
      const requests = { [origin]: [], [cdn]: [] }
      await context.route('**/*', async route => {
        const url = new URL(route.request().url())
        const path = url.pathname
        if (!Object.hasOwn(requests, url.origin)) return route.abort()
        if (path === '/') return route.fulfill({ contentType: 'text/html',
          body: `<body><script>window.probe=${JSON.stringify({ ...versions, cdn })}</script>` +
            '<script type="module" src="/probe.js"></script></body>' })
        const [, kind, version, name] = path.split('/')
        const shared = kind === 'writer' && version === maltCoreRelease.wasmSha256 && name === 'malt-writer.wasm'
        const sdk = shared || (version && version === versions[kind] && name === basename(path))
        if (url.origin === origin && /\.m?js$/.test(path)) {
          return route.fulfill({ contentType: 'text/javascript',
            body: await readFile(sdk ? join(maltWasmAssetsDirectory(), kind, name) : join(dir, path)) })
        }
        if (!sdk || !/\.(wasm|bin)$/.test(name)) return route.abort()
        requests[url.origin].push(path)
        const headers = { 'Access-Control-Allow-Origin': origin }
        const table = name.endsWith('.bin')
        const contentType = table ? 'application/octet-stream' : 'application/wasm'
        if (url.origin === cdn) {
          if (mode === 'quota') return route.fulfill({ status: 429, headers })
          if (mode === 'network failure') return route.abort()
          if (mode === 'timeout' && shared) return
          if (mode === 'slow table' && table) return
          if (mode === 'corrupt table' && table) return route.fulfill({ contentType, headers, body: 'wrong' })
        }
        return route.fulfill({ contentType, headers,
          body: await readFile(join(maltWasmAssetsDirectory(), kind, name)) })
      })
      const page = await context.newPage()
      await page.goto(origin)
      await page.waitForFunction(() => document.body.innerText.length > 0, null, { timeout: 20000 })
      assert.equal(await page.locator('body').innerText(), 'ready')
      assert.equal(new Set(requests[cdn]).size, 2)
      assert.equal(requests[cdn].length, 2)
      assert.ok(requests[cdn].includes('/writer/' + maltCoreRelease.wasmSha256 + '/malt-writer.wasm'))
      const expected = requests[cdn].filter(path => {
        if (mode === 'corrupt table' || mode === 'slow table') return path.endsWith('.bin')
        if (mode === 'timeout') return path.endsWith('.wasm')
        return mode !== 'healthy'
      })
      assert.deepEqual(new Set(requests[origin]), new Set(expected))
    })
  }
})
