import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { test } from 'node:test'
import { chromium } from 'playwright-core'
import { build } from 'vite'
import { parseRelease } from '../../../studio-apps/release.mjs'

// Run after studio-apps builds its catalog. Exercise the actual packaged app,
// opaque origin, bootstrap, CSP, SDK and review controls together.
async function packagedTodo(t) {
  const dir = process.env.STUDIO_APPS_OUTPUT_DIR || '../studio-apps/dist'
  const catalog = JSON.parse(await readFile(join(dir, 'catalog.json'), 'utf8'))
  const entry = catalog.apps.find(item => item.manifest.id === 'studio.todo')
  const { pkg } = parseRelease(await readFile(join(dir, entry.file)))
  const result = await build({
    configFile: false, logLevel: 'error',
    build: { write: false, lib: { entry: 'src/apps/sandbox.js', formats: ['iife'], name: 'Sandbox' } }
  })
  const { output } = Array.isArray(result) ? result[0] : result
  const browser = await chromium.launch(process.env.CHROMIUM_PATH
    ? { executablePath: process.env.CHROMIUM_PATH } : { channel: 'chrome' })
  t.after(() => browser.close())
  const page = await browser.newPage()
  page.setDefaultTimeout(6000)
  const failures = []
  page.on('pageerror', e => failures.push(e.message))
  await page.route('**/*', route => route.fulfill({
    contentType: 'text/html', body: '<!doctype html><style>iframe{width:100%;height:680px}</style>'
  }))
  await page.goto('https://studio.example.test/')
  await page.addScriptTag({ content: output[0].code })
  const task = { id: 'project', title: 'Project', listId: 'demo', parentId: null,
    description: '', priority: 2, completed: false, dueDate: null, order: 0 }
  const snapshot = {
    type: 'sync', name: 'Fixture', root: entry.root, baseId: 'one', writable: true, locale: 'en',
    records: {
      'lists.json': [{ id: 'inbox', name: 'Inbox' }, { id: 'demo', name: 'Demo' }],
      'tasks/project.json': task,
      'tasks/a.json': { ...task, id: 'a', title: 'Review me', parentId: task.id, order: 1 }
    }
  }
  await page.evaluate(({ pkg, snapshot }) => {
    const frame = document.createElement('iframe')
    frame.sandbox = 'allow-scripts'
    const { documentSource, nonce } = window.Sandbox.sandboxDocument({ pkg })
    window.commits = []
    window.addEventListener('message', event => {
      if (event.source !== frame.contentWindow || event.data !== nonce) return
      window.port = event.ports[0]
      window.port.onmessage = ({ data }) => {
        if (data.type === 'commit') window.commits.push(data)
      }
      window.port.postMessage(snapshot)
    })
    frame.srcdoc = documentSource
    document.body.append(frame)
  }, { pkg, snapshot })
  const app = page.frameLocator('iframe')
  const button = name => app.getByRole('button', { name, exact: true })
  const dialog = app.getByRole('dialog', { name: 'Check completion proposal' })
  const proposal = { action: 'complete', app: 'studio.todo', bucket_id: 'bucket_demo', expected: false,
    project: 'project', request: '22334455-0000-0000-0000-000000000000', root: entry.root, task: 'a' }
  return { app, button, dialog, entry, failures, page, proposal, snapshot }
}

test('a proposal locates a task without writing through the sandbox', { timeout: 60000 }, async t => {
  const { app, button, dialog, entry, failures, page, proposal, snapshot } = await packagedTodo(t)
  await button('Review Agent proposal').click()
  assert.ok(await button('Check').isDisabled())
  await dialog.getByRole('textbox').fill(JSON.stringify({ ...proposal, root: 'stale' }))
  await button('Check').click()
  await dialog.getByRole('alert').waitFor()
  await dialog.getByRole('textbox').fill(JSON.stringify(proposal))
  await button('Check').click()
  await dialog.getByText('bucket_demo').waitFor()
  assert.equal(await dialog.getByRole('alert').count(), 0)
  await page.evaluate(data => window.port.postMessage(data), { ...snapshot, baseId: 'two' })
  await dialog.waitFor({ state: 'hidden' })
  await button('Review Agent proposal').click()
  await dialog.getByRole('textbox').fill(JSON.stringify(proposal))
  await button('Check').click()
  await button('Open task').click()
  const title = app.getByRole('article', { name: 'Task details' }).getByRole('textbox', { name: 'Task name' })
  assert.equal(await title.inputValue(), 'Review me')
  assert.deepEqual(await page.evaluate(() => window.commits), [])
  for (const [locale, action] of [['ja', '完了にする'], ['ko', '완료로 표시'], ['zh-CN', '标记完成'], ['en', 'Mark complete']]) {
    await page.evaluate(data => window.port.postMessage(data), { ...snapshot, baseId: 'two', locale, records: undefined })
    await button(action).waitFor()
  }
  assert.deepEqual(await page.evaluate(() => window.commits), [])
  await button('Mark complete').click()
  await page.waitForFunction(() => window.commits.length > 0)
  const [commit] = await page.evaluate(() => window.commits)
  assert.equal(commit.baseId, 'two')
  assert.equal(commit.root, entry.root)
  assert.deepEqual(commit.changes.filter(change => change.path.startsWith('tasks/')).map(c => c.path), ['tasks/a.json'])
  assert.equal(commit.changes.find(change => change.path === 'tasks/a.json').value.completed, true)
  assert.deepEqual(failures, [])
})

test('a draft stays on its own revision until its batch is confirmed', { timeout: 60000 }, async t => {
  const { app, button, dialog, failures, page, proposal, snapshot } = await packagedTodo(t)
  await button('Review Agent proposal').click()
  await dialog.getByRole('textbox').fill(JSON.stringify(proposal))
  await button('Check').click()
  await button('Open task').click()

  const title = app.locator('article.page textarea.edit-title')
  const actions = app.locator('article.page .editor.inline .actions')
  const send = data => page.evaluate(message => window.port.postMessage(message), data)
  const records = { ...snapshot.records, 'ui/tree-drag.json': true }
  const changed = { ...snapshot, root: 'second-root', baseId: 'two', records }
  // The first sync changes only the private UI hint. The second reuses that
  // same Root with a new commit and omits records, as a real runtime does.
  for (const update of [changed, { ...changed, baseId: 'three', records: undefined }]) {
    await title.fill('Keep this draft')
    await actions.locator('.primary:enabled').waitFor()
    await send({ ...update, status: 'Updated head' })
    await app.locator('.board > .sync').filter({ hasText: /Updated head|Unsaved/ }).waitFor()
    await title.press('Enter')
    assert.deepEqual(await page.evaluate(() => window.commits.map(({ root, baseId }) => ({ root, baseId }))), [])
    await button('Discard edits').waitFor()
    assert.equal(await button('Retry save').count(), 0)
    assert.equal(await title.inputValue(), 'Keep this draft')
    assert.ok(await actions.locator('.primary').isDisabled())
    await actions.locator('button:not(.primary)').click()
    await button('Discard edits').click()
    assert.equal(await title.inputValue(), 'Review me')
    assert.deepEqual(await page.evaluate(() => window.commits), [])
  }

  // Complete, then immediately reopen while the first batch is in flight.
  const toggle = app.locator('article.page .editor.inline .meta > button').last()
  await toggle.click()
  await page.waitForFunction(() => window.commits.length === 1)
  const [first] = await page.evaluate(() => window.commits)
  assert.equal(first.root, changed.root)
  assert.equal(first.baseId, 'three')
  assert.equal(first.changes.find(c => c.path === 'tasks/a.json').value.completed, true)
  await toggle.click()
  for (const change of first.changes) {
    if (change.delete) delete records[change.path]
    else records[change.path] = change.value
  }
  await send({ ...changed, root: 'confirmed-root', baseId: 'four', records })
  await send({ type: 'result', id: first.id, ok: true })
  await page.waitForFunction(() => window.commits.length === 2)
  const [, second] = await page.evaluate(() => window.commits)
  assert.equal(second.root, 'confirmed-root')
  assert.equal(second.baseId, 'four')
  assert.equal(second.changes.find(c => c.path === 'tasks/a.json').value.completed, false)
  await send({ type: 'result', id: second.id, ok: false, code: 'STALE_SNAPSHOT' })
  await button('Discard edits').waitFor()
  assert.equal(await button('Retry save').count(), 0)
  await button('Discard edits').click()
  assert.equal(await page.evaluate(() => window.commits.length), 2)
  assert.deepEqual(failures, [])
})
