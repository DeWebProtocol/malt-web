import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { chromium } from 'playwright-core'
import { extname, resolve, sep } from 'node:path'
import { pages } from '../site/content.mjs'

const base = process.env.BASE_PATH || '/'
const origin = 'https://site.example'
const types = {
  '.html': 'text/html',
  '.js': 'text/javascript',
  '.css': 'text/css',
  '.json': 'application/json',
  '.svg': 'image/svg+xml',
  '.wasm': 'application/wasm',
  '.png': 'image/png'
}
const browser = await chromium.launch(
  process.env.CHROMIUM_PATH ? { executablePath: process.env.CHROMIUM_PATH } : { channel: 'chrome' }
)
try {
  const page = await browser.newPage()
  // Serve the production artifacts with Pages-style clean URLs. The browser
  // must not contact any real site or external verification service.
  await page.route('**/*', async (route) => {
    const url = new URL(route.request().url())
    if (url.origin !== origin || !url.pathname.startsWith(base)) return route.abort()
    let file = url.pathname.slice(base.length) || 'index'
    if (!extname(file)) file += '.html'
    const path = resolve('dist', file)
    if (!path.startsWith(resolve('dist') + sep)) return route.abort()
    try {
      await route.fulfill({ body: await readFile(path), contentType: types[extname(file)] })
    } catch {
      await route.fulfill({ status: 404 })
    }
  })
  const errors = []
  const routes = pages()
  page.on('pageerror', (err) => errors.push(err.message))
  page.on('response', (response) => {
    if (response.status() >= 400) errors.push(response.url())
  })
  page.setDefaultTimeout(10000)
  const visit = (path) => page.goto(origin + base + path)
  for (const path of routes) {
    await visit(path.slice(1))
    const current = await page.evaluate(
      () => JSON.parse(document.getElementById('page-data').textContent).path
    )
    assert.equal(current, path)
    for (const link of await page.locator('a[href]').evaluateAll((nodes) => nodes.map((a) => a.href))) {
      const url = new URL(link)
      if (url.origin !== origin) continue
      assert.ok(url.pathname.startsWith(base), link)
      const target = '/' + url.pathname.slice(base.length)
      if (!target.includes('.')) assert.ok(routes.includes(target), link)
    }
  }
  await visit('')
  // Check section targets after hydration, including the Pages base path.
  for (const id of ['model', 'storage', 'privacy', 'developers', 'research']) {
    const link = page.locator('header nav a[href="' + base + '#' + id + '"]')
    await link.click()
    await page.waitForURL(origin + base + '#' + id)
    assert.ok(await page.locator('#' + id).evaluate((el) => el.getBoundingClientRect().top < innerHeight))
  }
  assert.equal(await page.getByText('Build an app', { exact: true }).getAttribute('href'), base + 'docs/apps')
  assert.match(await page.locator('.snippet code').textContent(), /studio\.data\.put/)
  assert.doesNotMatch(await page.locator('#main').innerText(), /Bucket|ProofList/i)
  assert.equal(await page.locator('.destinations span').first().innerText(), 'Your own storage')
  const flows = page.locator('#model .flow')
  assert.equal(await flows.count(), 2)
  assert.match(await flows.first().locator('.logic').innerText(), /server runs/)
  assert.match(await flows.last().locator('.logic').innerText(), /device runs/)
  for (const [name, read, write] of [
    ['Notes', 'GetNote(n1)', 'CreateNote(n2)'],
    ['Photos', 'GetPhoto(p1)', 'UploadPhoto(p2)'],
    ['Tasks', 'GetTaskResult(t1)', 'CreateTask(t2)']
  ]) {
    await page.getByRole('button', { name, exact: true }).click()
    assert.deepEqual(await flows.first().locator('code').allTextContents(), [read, write])
    assert.deepEqual(await flows.last().locator('code').allTextContents(), [
      'Resolve(root, path)',
      'Commit(tx)'
    ])
  }
  await page.getByText('Explore Studio', { exact: true }).click()
  await page.waitForURL(origin + base + 'studio')
  const mayaTask = page.getByRole('checkbox', { name: 'Plan a weekend hike' })
  await mayaTask.check()
  await page.getByRole('button', { name: 'Leo' }).click()
  assert.equal(await mayaTask.count(), 0)
  await page.getByRole('checkbox', { name: 'Set the table' }).check()
  await page.getByRole('button', { name: 'Maya' }).click()
  assert.ok(await mayaTask.isChecked())
  for (const [label, image] of [
    ['Buckets', 'buckets'],
    ['Verification', 'proof'],
    ['Files', 'files']
  ]) {
    const button = page.getByRole('button', { name: label, exact: true })
    await button.click()
    assert.equal(await button.getAttribute('aria-pressed'), 'true')
    await page.locator('.preview img').evaluate((img) => img.decode())
    assert.equal(
      await page.locator('.preview img').getAttribute('src'),
      base + 'visuals/studio-' + image + '.png'
    )
  }
  await page.getByRole('button', { name: 'Enlarge Studio preview' }).click()
  await page.locator('dialog.zoom[open]').waitFor()
  await page.keyboard.press('Escape')
  await page.locator('dialog.zoom').waitFor({ state: 'hidden' })
  await page.locator('button.scheme').click()
  await page.getByRole('button', { name: 'Search documentation' }).click()
  await page.getByRole('searchbox').fill('ProofLists')
  await page.locator('.search-box a').first().click()
  await page.getByRole('article').waitFor()
  await page.setViewportSize({ width: 390, height: 844 })
  await visit('')
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), 390)
  const menu = page.getByRole('button', { name: 'Menu' })
  await menu.click()
  await page.getByRole('link', { name: 'How it works', exact: true }).click()
  await page.waitForURL(origin + base + '#model')
  assert.equal(await menu.getAttribute('aria-expanded'), 'false')
  await page.getByRole('button', { name: 'Notes', exact: true }).click()
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), 390)
  await menu.click()
  await page.getByRole('link', { name: 'Verify Result' }).click()
  await page.getByRole('heading', { name: 'Verify', exact: true }).waitFor()
  const corpus = JSON.parse(await readFile('dist/verifier/authentication-v1.json', 'utf8'))
  const vector = corpus.vectors.find((item) => item.valid)
  await page.locator('input[type="file"]').setInputFiles({
    name: 'proof.json',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify({ node: vector.verification }))
  })
  await page.waitForFunction(() => document.querySelector('textarea')?.value.length > 0)
  const submit = page.getByRole('button', { name: 'Verify locally', exact: true })
  assert.equal(await submit.isDisabled(), true)
  await page.getByRole('checkbox').check()
  await submit.click()
  await page.waitForFunction(
    () =>
      document.querySelector('[role=status]').textContent !== 'idle' ||
      document.querySelector('[role=alert]'),
    null,
    { timeout: 60000 }
  )
  assert.equal(
    await page.locator('[role=status]').innerText(),
    'selected query verified',
    await page.locator('.malt-tool').innerText()
  )
  await page.locator('textarea').first().fill('{}')
  assert.equal(await submit.isDisabled(), true)
  assert.deepEqual(errors, [])
  console.log(
    'Chrome checked',
    routes.length,
    'routes, local links, Studio previews, search, mobile navigation and proof verification.'
  )
} finally {
  await browser.close()
}
