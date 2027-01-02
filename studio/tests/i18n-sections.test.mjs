import { readFileSync, readdirSync } from 'node:fs'
import { afterEach, expect, it, vi } from 'vitest'
import { formatText, languages, messages, resolveLocale, setLanguage, translate } from '../src/i18n.js'
import Problem, { explainProblem } from '../src/components/Problem.jsx'
import Directory from '../src/components/Directory.jsx'
import DirectoryTools from '../src/components/DirectoryTools.jsx'
import Administration from '../src/components/Administration.jsx'
import { flushPromises, mount } from './render.mjs'

let panel
afterEach(() => {
  panel?.unmount()
  panel = undefined
  setLanguage('')
  vi.restoreAllMocks()
})

it('has a complete, parameter-compatible catalog and resolves unsupported system preferences', () => {
  expect(resolveLocale('', '__proto__')).toBe('en')
  expect(resolveLocale('', 'ja_JP')).toBe('ja')
  expect(resolveLocale('', null)).toBe('en')
  const slots = s => s.match(/\{\w+\}/g)?.sort() ?? []
  const errors = []
  for (const [key, row] of Object.entries(messages)) {
    if (!key || row.length !== 3 || row.some(value => !value.trim() || String(slots(value)) !== String(slots(key)))) {
      errors.push(key)
    }
  }
  expect(errors).toEqual([])
  for (const file of readdirSync('src/components').filter(name => name.endsWith('.jsx'))) {
    const source = readFileSync('src/components/' + file, 'utf8')
    if (!source.includes("from '../i18n.js'")) continue
    // Cover literal keys in t(), tr() and translate(), including escaped apostrophes.
    for (const match of source.matchAll(/\b(?:t|tr|translate)\(\s*'((?:\\.|[^'\\])*)'\s*[,)]/g)) {
      const key = match[1].replaceAll("\\'", "'")
      if (!Object.hasOwn(messages, key)) errors.push(file + ' · ' + key)
    }
  }
  expect(errors).toEqual([])
})

it('translates a live directory and upload status without changing the file name or CAS parameters', async () => {
  const localeLabels = { en:'File browser', 'zh-CN':'文件浏览器', ja:'ファイルブラウザー', ko:'파일 브라우저' }
  const path = 'Delete/{position} $& 😀.md'
  const entry = { path: 'Delete', name: 'Delete', kind: 'file', size: 13 }
  const args = Object.freeze({ path, position: '1/5' })
  const model = {
    entries: [entry], visibleEntries: [entry], readStatus: '', writeActivityPending: true,
    verificationState: () => true, fileType: () => 'File', kindLabel: () => 'File', formatSize: () => '13 B', proofVerificationLabel: () => 'not loaded',
    operationStatusMessage: [
      { key: 'Updating {backend} root', values: { backend: 'KZG' } },
      { key: 'Uploading CAS {position}: {path}', values: args }
    ],
    writeOverlayTitle: 'Preparing upload', openEntry: vi.fn()
  }
  panel = mount(Directory, { props: { model } })
  for (const [language, label] of Object.entries(localeLabels)) {
    setLanguage(language)
    await flushPromises()
    expect(panel.get('section').attributes('aria-label')).toBe(label)
    expect(panel.get('.malt-app__name-text').text()).toBe('Delete')
    expect(panel.get('.malt-app__name').attributes('title')).toBe(translate('File', language))
    const status = panel.get('.malt-app__write-overlay').text()
    expect(status).toContain('KZG')
    expect(status).toContain('1/5')
    expect(status).toContain(path)
    expect(status.includes('Uploading CAS')).toBe(language === 'en')
    expect(model.openEntry).not.toHaveBeenCalled()
  }
})

it('translates the root breadcrumb but not an identically named child', () => {
  setLanguage('ko')
  const model = { entries: [], breadcrumbs: [{ label:'All files', path:'' }, { label:'All files', path:'All files' }] }
  panel = mount(DirectoryTools, { props: { model } })
  expect(panel.findAll('nav button').map(b => b.text())).toEqual(['모든 파일', 'All files'])
})

it('keeps names and plan identifiers intact during a language change in administration', async () => {
  const user = '原名 {plan} $&'
  const model = {
    account: { id:'owner' }, adminUsers:[{ id:'user', username:user, created_at:'2027-01-01T09:05:00Z' }],
    tierDrafts:{ user:'free' }, availableTiers:[{ id:'free', quota_bytes:1024 ** 3 }],
    adminOverview: { by_tier: { free:1 } }, formatTier: () => 'Free', formatStorage: () => '1 GB',
    changePlanCapacity: vi.fn(), adminStatus: { key:'Plan updated for {user}: {plan}.', values:{ user, plan:'Free' } }
  }
  panel = mount(Administration, { props:{ model } })
  await panel.get('input').setValue('3')
  for (const language of Object.keys(languages)) {
    setLanguage(language)
    await flushPromises()
    expect(panel.get('summary').text()).toBe(translate('Plan capacities', language))
    expect(panel.get('[role=status]').text()).toContain(user)
    expect(panel.get('select').attributes('aria-label')).toContain(user)
    expect(panel.get('select').element.value).toBe('free')
    expect(panel.get('input').element.value).toBe('3')
  }
  expect(model.changePlanCapacity).not.toHaveBeenCalled()
})

it('keeps recovery instructions when an encrypted Bucket or deep link cannot open',()=>{
  const unavailable = 'The Bucket in this URL is not available to the current account.'
  const extension = 'Open this encrypted Bucket in MALT Extension. Check the extension and its Gateway address.'
  for (const lang of ['zh-CN','ja','ko']) {
    expect(translate(unavailable,lang)).not.toEqual(unavailable)
    const problem = explainProblem(extension+' Missing extension.',lang)
    expect(problem.text).toContain('MALT Extension')
    expect(problem.text).not.toBe(extension)
    expect(problem.detail).toBe('Missing extension.')
  }
})

it('keeps the recovery action when a release is withdrawn or the signer changes',()=>{
  const withdrawn = 'This release was withdrawn. Your data is still available in Files.'
  const changed = 'Signing provider changed before this push was signed. Dismiss the retry or use the original provider.'
  for (const lang of ['zh-CN','ja','ko']) {
    for (const message of [withdrawn,changed,'Release withdrawn']) {
      const translated = translate(message,lang)
      expect(translated).not.toBe(message)
      expect(explainProblem(message,lang)).toEqual({text:translated})
    }
    expect(explainProblem('Could not open application. '+withdrawn,lang).text).toBe(translate(withdrawn,lang))
  }
})

it('localizes Gateway failures and lets users inspect raw diagnostics as plain text', async () => {
  const message = 'gateway API error (429): <b>server</b> {name}'
  setLanguage('ja')
  panel = mount(Problem, { props:{ message } })
  expect(panel.text()).toContain('リクエストが多すぎます')
  expect(panel.text()).not.toContain('<b>')
  await panel.get('button').trigger('click')
  expect(panel.text()).toContain(message)
  expect(panel.find('b').exists()).toBe(false)
  await panel.setProps({ message:'gateway API error (403): other' })
  expect(panel.text()).not.toContain('other')
  expect(panel.text()).not.toContain(message)
  for (const language of Object.keys(languages)) {
    expect(formatText(language, 'Unknown key')).toBe('Unknown key')
    expect(explainProblem('type "Delete" to confirm Bucket deletion', language).text).toContain('"Delete"')
    expect(explainProblem('Gateway cookie session changed identity; sign in again', language).text)
      .toBe(translate('Gateway cookie session changed identity; sign in again', language))
  }
})
