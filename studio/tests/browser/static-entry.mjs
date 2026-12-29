import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { mkdtemp, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { extname, join } from 'node:path'
import { test } from 'node:test'
import { chromium } from 'playwright-core'
import { build } from 'vite'

async function serve(t, handle) {
  const server = createServer(handle)
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve))
  t.after(() => { server.close(); server.closeAllConnections() })
  return 'http://127.0.0.1:' + server.address().port
}

test('production Studio entry loads once with or without the CDN', { timeout: 90000 }, async t => {
  const dir = await mkdtemp(join(tmpdir(), 'studio-entry-'))
  t.after(() => rm(dir, { recursive: true, force: true }))
  process.env.VITE_MALT_STATIC_ORIGIN = 'https://static.example'
  process.env.VITE_MALT_CONSOLE_VERSION = 'a'.repeat(40)
  await build({ logLevel: 'error', build: { outDir: dir, reportCompressedSize: false } })
  let mode
  const requests = []
  const types = { '.js': 'text/javascript', '.css': 'text/css', '.html': 'text/html', '.svg': 'image/svg+xml' }
  const cdn = await serve(t, (req, res) => reply(req, res, true))
  const studio = await serve(t, (req, res) => reply(req, res, false))
  async function reply(req, res, remote) {
    const path = req.url === '/' ? '/index.html' : req.url
    const ext = extname(path)
    if (remote || path.startsWith('/assets/index-')) requests.push((remote ? 'cdn' : 'studio') + ext)
    if (!types[ext] || path.includes('..')) return res.writeHead(404).end()
    if (remote && mode === 'timeout') return
    if (remote && mode === 'slow script' && ext === '.js') {
      await new Promise(resolve => setTimeout(resolve, 1800))
    }
    try {
      let body = await readFile(join(dir, path))
      if (path === '/studio-static.js') body = body.toString().replace('https://static.example', cdn)
      if (remote && mode === 'corrupt' && ext === '.js') body = 'throw Error("invalid entry")'
      res.writeHead(remote && mode === 'quota' ? 429 : 200, {
        'content-type': types[ext], 'access-control-allow-origin': studio
      }).end(body)
    } catch { res.writeHead(404).end() }
  }

  const executablePath = process.env.CHROMIUM_PATH
  const browser = await chromium.launch(executablePath ? { executablePath } : { channel: 'chrome' })
  t.after(() => browser.close())
  for (mode of ['healthy', 'slow script', 'quota', 'corrupt', 'timeout', 'unavailable']) {
    await t.test(mode, async t => {
      requests.length = 0
      const context = await browser.newContext()
      t.after(() => context.close())
      if (mode === 'unavailable') await context.addInitScript(() => {
        Object.defineProperty(navigator, 'serviceWorker', {
          get() { throw new DOMException('Service worker blocked', 'SecurityError') }
        })
      })
      const page = await context.newPage()
      const errors = []
      page.on('pageerror', error => errors.push(error.message))
      await page.goto(studio)
      await page.waitForFunction(() => document.querySelector('#app')?.childElementCount &&
        [...document.styleSheets].some(sheet => sheet.href?.endsWith('.css')), null, { timeout: 8000 })
      assert.deepEqual(errors, [])
      assert.equal(await page.locator('script[src^="/assets/index-"]').count(), 1)
      const expected = mode === 'unavailable' ? [] : ['cdn.js', 'cdn.css']
      if (!['healthy', 'slow script'].includes(mode)) expected.push('studio.js')
      if (!['healthy', 'slow script', 'corrupt'].includes(mode)) expected.push('studio.css')
      assert.deepEqual(requests.sort(), expected.sort())
    })
  }
})
