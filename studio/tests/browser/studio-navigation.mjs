import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { test } from 'node:test'
import { chromium } from 'playwright-core'
import { build } from 'vite'

async function bundle(entry) {
  const result = await build({
    configFile: false, logLevel: 'error',
    define: { 'process.env.NODE_ENV': '"production"' },
    build: { write: false, lib: { entry: 'tests/browser/' + entry, formats: ['es'] } }
  })
  const { output } = Array.isArray(result) ? result[0] : result
  return output.find(file => file.isEntry).code
}

test('Studio navigation in Chrome', { timeout: 90000 }, async t => {
  const executablePath = process.env.CHROMIUM_PATH
  const browser = await chromium.launch(executablePath ? { executablePath } : { channel: 'chrome' })
  t.after(() => browser.close())
  const host = await bundle('host.js')
  const app = await bundle('router-app.js')
  const index = await readFile('index.html', 'utf8')
  const origin = 'https://studio.example'

  // Use the real Console document policy, AppHost and SDK. Intercept all
  // traffic locally, including any unexpected attempt to load an external URL.
  async function launch(t, mode) {
    const context = await browser.newContext()
    t.after(() => context.close())
    const requests = []
    const errors = []
    const fixture = `<body data-mode="${mode}">
      <span id="name"></span><input><button id="save">Mark draft</button>
      <button id="records">Edit records</button><span id="roundtrip"></span>
      <div id="router"></div><a href="#details">Details</a>
      <div id="nested"><a href="#settings">Settings</a></div>
      <button id="external">Leave</button><button id="help">Help</button><output></output>
      <script type="module">${app.replace(/<\/script/gi, '<\\/script')}</script>`
    await context.route('**/*', route => {
      const url = route.request().url()
      if (url === origin + '/') return route.fulfill({ contentType: 'text/html', body: index })
      if (url === origin + '/src/main.js') return route.fulfill({
        contentType: 'text/javascript',
        body: 'window.layoutTest = ' + (mode === 'layout') + '; window.fixture = ' + JSON.stringify(fixture) + ';\n' + host
      })
      if (url === origin + '/src/assets/favicon.svg') return route.fulfill({ status: 204 })
      requests.push(url)
      return route.fulfill({ contentType: 'text/html', body: 'Test destination' })
    })
    const page = await context.newPage()
    page.setDefaultTimeout(8000)
    page.on('pageerror', error => {
      t.diagnostic(error.stack)
      errors.push(error.message)
    })
    await page.goto(origin)
    const ui = page.frameLocator('iframe')
    await ui.getByText('Connected').waitFor()
    await ui.locator('input').fill('unsaved')
    const frame = page.frames()[1]
    async function checkDraft() {
      assert.equal(page.frames()[1], frame)
      assert.equal(await ui.locator('input').inputValue(), 'unsaved')
      await page.evaluate(() => { delete document.body.dataset.editing })
      await ui.getByText('Mark draft').click()
      await page.locator('body[data-editing=true]').waitFor()
      assert.deepEqual(requests, [])
      assert.deepEqual(errors, [])
    }
    return { page, ui, frame, requests, checkDraft }
  }

  await t.test('an update floats over the full app viewport on desktop and mobile', async t => {
    const { page, checkDraft } = await launch(t, 'layout')
    for (const path of ['style.css', 'console.css', 'components/AppHost.css']) {
      await page.addStyleTag({ path: 'src/' + path })
    }
    for (const [width, height] of [[1280, 800], [360, 640], [640, 320]]) {
      await page.setViewportSize({ width, height })
      const bar = await page.locator('.malt-app__topbar').boundingBox()
      const frame = await page.locator('iframe').boundingBox()
      const notice = await page.locator('.app-update').boundingBox()
      assert.deepEqual(frame, { x: 0, y: bar.height, width, height: height - bar.height })
      assert.ok(notice.x >= 0 && notice.x + notice.width <= width && notice.y >= bar.height)
    }
    const before = await page.locator('iframe').boundingBox()
    await page.locator('.app-update button:not(.primary)').click()
    assert.deepEqual(await page.locator('iframe').boundingBox(), before)
    await checkDraft()
  })

  await t.test('the published SDK reads, writes, lists and removes records across host snapshot changes', async t => {
    const { ui, checkDraft } = await launch(t, 'native')
    await ui.getByText('Edit records').click()
    await ui.getByText('Round trip complete').waitFor()
    await checkDraft()
  })

  for (const mode of ['vue', 'react']) {
    await t.test(mode + ' hash router keeps its session across back and forward', async t => {
      const { ui, page, checkDraft } = await launch(t, mode)
      await ui.getByText('Inbox', { exact: true }).waitFor()
      await ui.getByText('Show tasks').click()
      await ui.getByText('Tasks', { exact: true }).waitFor()
      await page.evaluate(() => history.back())
      await ui.getByText('Inbox', { exact: true }).waitFor()
      await checkDraft()
      await page.evaluate(() => history.forward())
      await ui.getByText('Tasks', { exact: true }).waitFor()
      await checkDraft()
    })
  }

  await t.test('Back visits nested app pages before leaving the workspace', async t => {
    const { page, frame, checkDraft } = await launch(t, 'native')
    await page.evaluate(() => {
      history.replaceState({}, '', '/buckets')
      history.pushState({}, '', '/bkt_example')
    })
    await frame.evaluate(() => {
      history.pushState({}, '', '#/list')
      history.pushState({}, '', '#/task/1')
    })
    for (const hash of ['#/list', '']) {
      await page.evaluate(() => history.back())
      await frame.waitForFunction(expected => location.hash === expected, hash)
      assert.equal(page.url(), origin + '/bkt_example')
      await checkDraft()
    }
    await page.evaluate(() => history.back())
    await page.waitForURL(origin + '/buckets')
  })

  await t.test('native fragments and the first history entry keep the same draft', async t => {
    const { ui, page, frame, checkDraft } = await launch(t, 'native')
    await ui.getByText('Details').click()
    await frame.waitForFunction(() => location.hash === '#details')
    await page.evaluate(() => history.back())
    await frame.waitForFunction(() => location.hash === '')
    await checkDraft()
    await ui.getByText('Settings').click()
    await frame.waitForFunction(() => location.hash === '#settings')
    await frame.evaluate(() => { location.hash = 'inbox' })
    await frame.waitForFunction(() => location.hash === '#inbox')
    await frame.evaluate(() => { location.href = '#tasks' })
    await frame.waitForFunction(() => location.hash === '#tasks')
    await frame.evaluate(() => history.pushState({ page: 2 }, '', '#more'))
    assert.equal(await frame.evaluate(() => location.hash), '#more')
    await checkDraft()
  })

  await t.test('network navigation stays blocked and a new session requires explicit recovery', async t => {
    const { ui, page, requests } = await launch(t, 'native')
    await ui.getByText('Leave').click()
    await page.getByText('Reopen app').click()
    await ui.getByText('Connected').waitFor()
    assert.equal(page.url(), origin + '/')
    const help = ui.getByRole('button', { name: 'Help' })
    const dialog = page.getByRole('dialog', { name: 'Open an external link?' })
    const result = ui.locator('output')
    await help.click()
    await dialog.getByRole('button', { name: 'Cancel' }).click()
    await dialog.waitFor({ state: 'hidden' })
    await result.filter({ hasText: /^false$/ }).waitFor()
    assert.deepEqual(requests, [])
    // Closing the host modal can leave focus in the parent document. Return
    // to the reopened iframe before issuing a second, trusted user gesture.
    await help.focus()
    await page.waitForFunction(() => document.activeElement === document.querySelector('iframe'))
    await help.press('Enter')
    const approve = dialog.getByRole('button', { name: 'Open link' })
    await approve.waitFor()
    const [tab] = await Promise.all([
      page.context().waitForEvent('page', { timeout: 8000 }),
      approve.click()
    ])
    await result.filter({ hasText: /^true$/ }).waitFor()
    await tab.waitForLoadState()
    assert.deepEqual(requests, ['https://external.example/help'])
    assert.equal(await tab.evaluate(() => window.opener === null && document.referrer === ''), true)
  })
})
