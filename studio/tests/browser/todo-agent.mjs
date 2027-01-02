import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { test } from 'node:test'
import { chromium } from 'playwright-core'
import { build } from 'vite'
import { parseRelease } from '../../../studio-apps/release.mjs'

// Run after studio-apps builds its catalog. Exercise the actual packaged app,
// opaque origin, bootstrap, CSP, SDK and review controls together.
async function packagedTodo(t, priority = false) {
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
  if (priority) {
    const today = await page.evaluate(()=>{
      const now = new Date()
      return [now.getFullYear(),now.getMonth()+1,now.getDate()].map(n=>String(n).padStart(2,'0')).join('-')
    })
    Object.assign(snapshot.records['tasks/a.json'], {today, dueDate:today})
    // Start from a settled day. A priority without its daily ticket would
    // legitimately trigger a repair on mount before any language switch.
    snapshot.records['tickets/0.json'] = [
      {day:today,focus:0,interrupted:false,partial:false,sealed:false,
        timeZone:await page.evaluate(()=>Intl.DateTimeFormat().resolvedOptions().timeZone)},
      {branch:'project',done:false,name:'Project',parentId:null},
      {id:'a',parentId:'project',project:'Demo',status:'open',title:'Review me'}
    ]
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

test('removing a localized priority keeps the task and its deadline', { timeout: 60000 }, async t => {
  const { app, page, failures, snapshot } = await packagedTodo(t,true)
  const remove = app.locator('.receipt button.remove:visible').first()
  await remove.waitFor()
  for (const [locale,label] of [
    ['zh-CN','仅移出今日'],['ja','今日の重点から外す'],['en','Remove from today'],['ko','오늘 목록에서만 제거']
  ]) {
    await page.evaluate(data => window.port.postMessage(data), { ...snapshot, locale, records: undefined })
    await app.locator('.todo[lang="'+locale+'"]').waitFor()
    assert.equal(await remove.getAttribute('aria-label'),label+' Review me')
  }
  assert.deepEqual(await page.evaluate(()=>window.commits),[])
  await remove.click()
  await page.waitForFunction(()=>window.commits.length>0)
  const commits = await page.evaluate(()=>window.commits)
  assert.equal(commits.length,1)
  const tasks = commits[0].changes.filter(c=>c.path.startsWith('tasks/'))
  assert.deepEqual(tasks.map(c=>c.path),['tasks/a.json'])
  assert.deepEqual(tasks[0].value,{...snapshot.records['tasks/a.json'],today:''})
  const ticket = commits[0].changes.find(c=>c.path === 'tickets/0.json')
  assert.equal(ticket.value[0].day,snapshot.records['tasks/a.json'].today)
  assert.equal(ticket.value.some(row=>row.id==='a'),false)
  assert.deepEqual(failures,[])
})

test('a proposal locates a task without writing through the sandbox', { timeout: 60000 }, async t => {
  const { app, button, dialog, entry, failures, page, proposal, snapshot } = await packagedTodo(t)
  await button('Review Agent proposal').click()
  assert.ok(await button('Check').isDisabled())
  await dialog.getByRole('textbox').fill(JSON.stringify({ ...proposal, root: 'stale' }))
  await button('Check').click()
  await dialog.getByRole('alert').waitFor()
  for (const [locale, phrase] of [['ja','バージョン'],['ko','버전'],['zh-CN','版本']]) {
    await page.evaluate(data => window.port.postMessage(data), { ...snapshot,locale })
    await app.getByRole('alert').filter({hasText:phrase}).waitFor()
  }
  await page.evaluate(data => window.port.postMessage(data), snapshot)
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

test('locale switches update nested controls without editing or translating user data', { timeout: 60000 }, async t => {
  const { app, button, failures, page, snapshot } = await packagedTodo(t)
  const languages = [
    { locale: 'ja', save: '習慣を保存', weekdays: '平日', start: '開始日',
      filter: 'タスクを絞り込む', search: '前提タスクを検索', pool: '予定に入れるタスクを絞り込む' },
    { locale: 'ko', save: '습관 저장', weekdays: '평일', start: '시작일',
      filter: '작업 필터링', search: '선행 작업 검색', pool: '예약할 작업 필터링' },
    { locale: 'zh-CN', save: '保存习惯', weekdays: '工作日', start: '起始日期',
      filter: '筛选任务', search: '搜索前置任务', pool: '筛选待排任务' },
    { locale: 'en', save: 'Save habit', weekdays: 'Weekdays', start: 'Start date',
      filter: 'Filter tasks', search: 'Search prerequisites', pool: 'Filter tasks to schedule' }
  ]
  const switchLanguage = async locale => {
    await page.evaluate(data => window.port.postMessage(data), { ...snapshot, locale, records: undefined })
    await app.locator('.todo[lang="' + locale + '"]').waitFor()
  }
  const nav = app.getByRole('navigation')
  await nav.getByRole('button', { name: 'Habits', exact: true }).click()
  await button('New habit').click()
  const habit = app.locator('.habit-editor')
  const title = habit.getByRole('textbox')
  const draft = '保存习惯 {n} $& '.repeat(4).trim()
  await title.fill(draft)
  await button('Weekdays').click()
  await page.setViewportSize({ width: 390, height: 820 })
  for (const { locale, save, weekdays } of languages) {
    await switchLanguage(locale)
    await button(save).waitFor()
    assert.equal(await button(weekdays).getAttribute('aria-pressed'), 'true')
    assert.equal(await title.inputValue(), draft)
    assert.ok(await habit.evaluate(el => el.scrollWidth <= el.clientWidth + 1))
  }
  await habit.getByRole('button', { name: /^Start date/ }).click()
  for (const { locale, start } of languages) {
    await switchLanguage(locale)
    const picker = app.getByRole('dialog', { name: start, exact: true })
    await picker.waitFor()
    const monday = new Intl.DateTimeFormat(locale, { weekday: 'short' }).format(new Date(2024, 0, 1, 12))
    assert.equal(await picker.locator('.date-days span').first().innerText(), monday)
  }
  await button('Close').click()
  await habit.getByRole('button', { name: 'Cancel' }).click()
  await page.setViewportSize({ width: 1280, height: 800 })

  await button('Open today’s ticket').click()
  await button('Choose priorities').click()
  const ticket = app.locator('dialog.ticket-picker')
  await ticket.getByRole('searchbox').fill('Review me')
  for (const { locale, filter } of languages) {
    await switchLanguage(locale)
    assert.equal(await ticket.getByRole('searchbox', { name: filter }).inputValue(), 'Review me')
    await ticket.getByRole('checkbox', { name: 'Review me', exact: true }).waitFor()
  }
  await ticket.getByRole('button', { name: 'Cancel' }).click()
  await button('Close today’s ticket').click()

  await nav.getByRole('button', { name: 'Schedule', exact: true }).click()
  await app.getByRole('textbox', { name: 'Filter tasks to schedule' }).fill('Review me')
  for (const { locale, pool: filter } of languages) {
    await switchLanguage(locale)
    assert.equal(await app.getByRole('textbox', { name: filter }).inputValue(), 'Review me')
  }
  await button('New task').click()
  await app.getByRole('button', { name: /Schedule, waiting and dependencies/ }).click()
  await app.locator('.plan-fields summary').click()
  await app.getByRole('textbox', { name: 'Search prerequisites' }).fill('Review')
  for (const { locale, search } of languages) {
    await switchLanguage(locale)
    assert.equal(await app.getByRole('textbox', { name: search }).inputValue(), 'Review')
  }
  assert.deepEqual(await page.evaluate(() => window.commits), [])
  assert.deepEqual(failures, [])
})
