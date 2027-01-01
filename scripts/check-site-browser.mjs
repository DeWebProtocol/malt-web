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
  const page = await browser.newPage({ locale: 'en-US' })
  // Serve the production artifacts with Pages-style clean URLs. The browser
  // must not contact any real site or external verification service.
  async function serve(route) {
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
  }
  await page.route('**/*', serve)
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
    assert.equal(await page.locator('.closing').count(), path === '/' ? 1 : 0, path)
    for (const link of await page.locator('a[href]').evaluateAll((nodes) => nodes.map((a) => a.href))) {
      const url = new URL(link)
      if (url.origin !== origin) continue
      assert.ok(url.pathname.startsWith(base), link)
      const target = '/' + url.pathname.slice(base.length)
      if (!target.includes('.')) assert.ok(routes.includes(target), link)
    }
  }
  await visit('')
  const navigation = [
    ['Home', ''],
    ['How it works', 'how-it-works'],
    ['Storage', 'storage'],
    ['Privacy', 'privacy'],
    ['Developers', 'developers'],
    ['Research', 'research'],
    ['Docs', 'overview']
  ]
  const header = page.locator('header nav')
  assert.deepEqual(
    await header.locator('a').allTextContents(),
    navigation.map(([name]) => name)
  )
  assert.equal(await page.locator('h1').innerText(), 'Build apps where\nusers own their data.')
  assert.equal(
    await page.locator('.intro p').innerText(),
    'MALT provides open infrastructure for apps. Users decide where their data lives, who can access it, and how it’s shared.'
  )
  assert.equal(
    await page.locator('main > .closing:last-child').innerText(),
    'A thousand sparks can light the sky.'
  )
  for (const width of [1081, 1151, 1280, 1351, 1440, 1441]) {
    await page.setViewportSize({ width, height: 820 })
    assert.ok(
      await header.evaluate((el) => el.offsetHeight <= parseFloat(getComputedStyle(el).lineHeight) + 1),
      'Navigation wrapped at ' + width + 'px'
    )
    assert.ok(
      await page.locator('.header-inner').evaluate((el) => el.scrollWidth <= el.clientWidth + 1),
      'Header overflowed at ' + width + 'px'
    )
  }
  const appNames = ['Notes', 'Tasks', 'Photos']
  assert.deepEqual(await page.locator('.ownership .examples span').allTextContents(), appNames)
  const views = page.locator('.user-comparison figure')
  assert.equal(await views.count(), 2)
  for (const view of await views.all()) {
    assert.equal(await view.locator('.user-node').innerText(), 'You')
    assert.deepEqual(await view.locator('.user-apps span').allTextContents(), appNames)
  }
  assert.deepEqual(
    await views.first().locator('.app-servers span').allTextContents(),
    appNames.map((name) => name + ' server')
  )
  assert.equal(await views.last().locator('.user-pool').innerText(), 'Your data pool')
  assert.equal(await page.locator('#model').count(), 0)
  assert.doesNotMatch(await page.locator('#main').innerText(), /Bucket|ProofList/i)
  assert.equal(await page.locator('.destinations span').first().innerText(), 'Your own storage')
  assert.deepEqual(await page.locator('.studio-diagram strong').allTextContents(), [
    'Task app',
    'MALT Runtime',
    'MALT SDK',
    'Your data pool'
  ])
  const routesShown = page.locator('.data-route')
  assert.deepEqual(await routesShown.first().locator('strong').allTextContents(), [
    'Client',
    'App server',
    'Database'
  ])
  assert.deepEqual(await routesShown.last().locator('strong').allTextContents(), [
    'App on your device',
    'Your data pool'
  ])
  await page.locator('.lookup a').click()
  await page.waitForURL(origin + base + 'how-it-works#root-and-path')
  assert.ok(
    await page.locator('#root-and-path').evaluate((el) => el.getBoundingClientRect().top < innerHeight)
  )
  await page.goBack()
  await page.getByText('How encryption works', { exact: true }).click()
  await page.waitForURL(origin + base + 'privacy')
  assert.match(
    await page.locator('#main').innerText(),
    /Ordinary Studio files and app records are not end-to-end encrypted/
  )
  await page.goBack()
  await page.getByText('Build an app', { exact: true }).click()
  await page.waitForURL(origin + base + 'developers')
  assert.match(await page.locator('.snippet code').textContent(), /studio\.data\.put/)
  for (const path of ['apps', 'studio-sdk', 'sdk', 'api']) {
    await page.locator('main a[href="' + base + 'docs/' + path + '"]').click()
    await page.waitForURL(origin + base + 'docs/' + path)
    await page.locator('article h1').waitFor()
    await page.goBack()
  }
  for (const [name, path] of navigation) {
    await header.getByRole('link', { name, exact: true }).click()
    await page.waitForURL(origin + base + path)
    await page.reload()
    assert.equal(await header.locator('[aria-current=page]').innerText(), name)
    assert.equal(await page.locator('main h1').count(), 1)
  }
  await header.getByText('How it works').click()
  const flows = page.locator('#model .flow')
  assert.equal(await flows.count(), 2)
  assert.match(await flows.first().locator('.logic').innerText(), /server runs/)
  assert.match(await flows.last().locator('.logic').innerText(), /device runs/)
  for (const [name, read, write, path, before, after] of [
    ['Notes', 'GetNote(n1)', 'EditNote(n1)', 'notes/first.json', 'text: Pack a tent', 'text: Pack two tents'],
    ['Photos', 'GetPhoto(p1)', 'RenamePhoto(p1)', 'photos/first.json', 'name: hike.jpg', 'name: summit.jpg'],
    ['Tasks', 'GetTaskResult(t1)', 'CompleteTask(t1)', 'tasks/first.json', 'done: false', 'done: true']
  ]) {
    await page.getByRole('button', { name, exact: true }).click()
    assert.deepEqual(await flows.first().locator('code').allTextContents(), [read, write])
    assert.deepEqual(await flows.last().locator('code').allTextContents(), [
      'Resolve(root, path)',
      'Commit(tx)'
    ])
    const record = page.locator('.snapshot-read dd')
    assert.deepEqual(await record.allTextContents(), ['A', path, before])
    await page.getByRole('button', { name: 'After save' }).click()
    assert.deepEqual(await record.allTextContents(), ['B', path, after])
  }
  const compareUser = async () => {
    const view = page.locator('.user-view')
    assert.equal(await view.locator('.app-servers span').count(), 3)
    await view.getByRole('button', { name: 'With MALT' }).click()
    assert.equal(await view.locator('.app-servers').count(), 0)
    assert.equal(await view.locator('.user-pool').innerText(), 'Your data pool')
    assert.deepEqual(await view.locator('.user-apps span').allTextContents(), appNames)
    await view.getByRole('button', { name: 'Traditional apps' }).click()
    assert.equal(await view.locator('.app-servers span').count(), 3)
  }
  await compareUser()
  await page.locator('header .brand').click()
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
  const mobileNav = page.locator('#menu section.mobile-only')
  for (const [name, path] of navigation.toReversed()) {
    await menu.click()
    await mobileNav.getByRole('link', { name, exact: true }).click()
    await page.waitForURL(origin + base + path)
    assert.equal(await menu.getAttribute('aria-expanded'), 'false')
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), 390)
  }
  await menu.click()
  assert.equal(await mobileNav.locator('[aria-current=page]').innerText(), 'Home')
  await mobileNav.getByRole('link', { name: 'How it works' }).click()
  await page.getByRole('button', { name: 'Notes', exact: true }).click()
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), 390)
  await page.getByRole('button', { name: 'After save' }).click()
  await page.getByRole('button', { name: 'Before save' }).click()
  assert.deepEqual(await page.locator('.snapshot-read dd').allTextContents(), [
    'A',
    'notes/first.json',
    'text: Pack a tent'
  ])
  await compareUser()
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

  const picker = '.language-picker select'
  await page.locator(picker).selectOption('zh')
  await page.locator('html[lang="zh-CN"]').waitFor()
  assert.equal(await page.locator('textarea').first().inputValue(), '{}')
  await page.reload()
  await page.locator('html[lang="zh-CN"]').waitFor()
  await page.locator(picker).selectOption('auto')
  await page.locator('html[lang="en-US"]').waitFor()

  const zh = await browser.newPage({ locale: 'zh-CN' })
  zh.setDefaultTimeout(10000)
  zh.on('pageerror', (err) => errors.push(err.message))
  await zh.route('**/*', serve)
  const language = zh.locator(picker)
  const localized = zh.locator('html[lang="zh-CN"]')
  for (const path of routes) {
    await zh.goto(origin + base + path.slice(1))
    await localized.waitFor()
    assert.equal(await language.inputValue(), 'auto')
    assert.equal(await zh.locator('header nav a').first().innerText(), '首页')
    const { english, chinese, title } = await zh.evaluate(() => {
      const data = JSON.parse(document.getElementById('page-data').textContent)
      const structure = ({ before, after }) => {
        const doc = new DOMParser().parseFromString(before + after, 'text/html')
        return {
          headings: Array.from(doc.querySelectorAll('h1,h2,h3,h4,h5,h6'), (el) => el.id),
          links: Array.from(doc.links, (el) => el.getAttribute('href')).sort()
        }
      }
      return { english: structure(data), chinese: structure(data.zh), title: data.zh.front.title }
    })
    assert.deepEqual(chinese, english, path)
    if (title) assert.equal(await zh.title(), title + ' | MALT')
  }
  await zh.goto(origin + base)
  await localized.waitFor()
  assert.equal(await zh.locator('h1').innerText(), '应用万千，\n数据归己。')
  assert.equal(
    await zh.locator('.intro p').innerText(),
    'MALT 为应用提供开放的基础设施。数据存在哪里、谁能访问、如何共享，都由用户决定。'
  )
  assert.equal(await zh.locator('main > .closing:last-child').innerText(), '星星之火，可以燎原。')
  await zh.locator('.lookup a').click()
  await zh.waitForURL(origin + base + 'how-it-works#root-and-path')
  await localized.waitFor()
  assert.ok(await zh.locator('#root-and-path').evaluate((el) => el.getBoundingClientRect().top < innerHeight))
  await language.selectOption('en')
  await zh.locator('header nav').getByText('Developers').click()
  await zh.waitForURL(origin + base + 'developers')
  await zh.reload()
  await zh.waitForFunction((selector) => document.querySelector(selector).value === 'en', picker)
  assert.equal(await zh.locator('header nav [aria-current=page]').innerText(), 'Developers')
  await language.selectOption('auto')
  await localized.waitFor()
  await zh.getByRole('button', { name: '搜索文档' }).click()
  await zh.getByRole('searchbox').fill('端到端加密')
  await zh.locator('.search-box a').first().click()
  await localized.waitFor()
  await zh.setViewportSize({ width: 390, height: 844 })
  await zh.locator('header .brand').click()
  await localized.waitFor()
  assert.equal(await zh.evaluate(() => document.documentElement.scrollWidth), 390)
  await language.selectOption('en')
  await zh.locator('html[lang="en-US"]').waitFor()
  await language.selectOption('auto')
  await localized.waitFor()

  const updateLanguages = (locales) =>
    zh.evaluate((languages) => {
      Object.defineProperty(navigator, 'languages', { value: languages, configurable: true })
      window.dispatchEvent(new Event('languagechange'))
    }, locales)
  await updateLanguages(['fr-FR'])
  await zh.locator('html[lang="en-US"]').waitFor()
  await updateLanguages(['fr-FR', 'zh-Hans', 'en-US'])
  await localized.waitFor()
  await language.selectOption('zh')
  await updateLanguages(['en-GB'])
  assert.equal(await zh.locator('html').getAttribute('lang'), 'zh-CN')
  await language.selectOption('auto')
  await zh.locator('html[lang="en-US"]').waitFor()
  assert.deepEqual(errors, [])
  console.log(
    'Chrome checked',
    routes.length,
    'routes in English and Chinese, language preferences, local links, Studio previews, search, mobile navigation and proof verification.'
  )
} finally {
  await browser.close()
}
