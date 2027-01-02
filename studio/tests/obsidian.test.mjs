import { afterEach, describe, expect, it, vi } from 'vitest'
import { mount, flushPromises } from './render.mjs'
import { setLanguage } from '../src/i18n.js'
import ObsidianWorkspace from '../src/components/ObsidianWorkspace.jsx'

let wrapper
afterEach(() => {
  wrapper?.unmount()
  setLanguage('')
  vi.useRealTimers()
  document.querySelector('meta[name="malt-desktop"]')?.remove()
  vi.unstubAllGlobals()
})

const mountLocal = async (...replies) => {
  const meta = document.createElement('meta')
  meta.name = 'malt-desktop'
  meta.content = 'local'
  document.head.appendChild(meta)
  const fetch = vi.fn(async () => ({ok: true, json: async () => replies.shift()}))
  vi.stubGlobal('fetch', fetch)
  wrapper = mount(ObsidianWorkspace)
  await flushPromises()
  return fetch
}

const first = { ID: 'a', Name: 'Research', Root: 'first' }
const second = { ID: 'b', Name: 'Books', Root: 'second' }
const catalog = { Bucket: 'bucket-a', Owner: 'owner', Tenant: 'tenant', Root: 'parent', Vaults: [first, second] }
const opened = { ...catalog, Selected: first, Files: { 'a.md': btoa('original') } }

describe('Studio desktop Obsidian workspace', () => {
  it('leaves credentials and note decryption with the desktop client on a hosted page', async () => {
    vi.stubGlobal('fetch',vi.fn())
    wrapper = mount(ObsidianWorkspace)
    await flushPromises()
    expect(fetch).not.toHaveBeenCalled()
    expect(wrapper.get('a').attributes('href')).toBe('http://127.0.0.1:43147/?app=obsidian')
    expect(wrapper.find('input').exists()).toBe(false)
  })
  it('creates a new vault using the full application root', async () => {
    const Selected={ ID:'v1', Name:'One', Root:'child' }
    const fetch=await mountLocal({Root:'root',Vaults:[]},{Selected},{Selected,Vaults:[Selected],Files:{}})
    await wrapper.get('button.primary').trigger('click')
    await wrapper.get('input').setValue('One')
    await wrapper.get('form').trigger('submit')
    await flushPromises()
    const [url, req]=fetch.mock.calls[1]
    expect(url).toBe('/__obsidian')
    expect(req.credentials).toBe('omit')
    expect(req.headers['X-Malt-Desktop']).toBe('local')
    expect(JSON.parse(req.body)).toEqual({Action:'create', Expected:'root',Name:'One'})
    expect(wrapper.get('article h2').text()).toBe('One')
  })
  it('uses the selected child root for edits and retains a stale draft', async () => {
    const Selected={ID:'v1',Name:'One',Root:'first'}
    const Vaults=[Selected,{ID:'v2',Name:'Two',Root:'second'}]
    const fetch=await mountLocal({Root:'parent',Vaults},{Root:'parent',Vaults,Selected,Files:{'a.md':btoa('hello')}},{Error:'版本已更新，请刷新并复核变更'})
    await wrapper.get('textarea').setValue('draft')
    expect(wrapper.findAll('aside button')[1].attributes('disabled')).toBeDefined()
    await wrapper.get('.editor button.primary').trigger('click')
    await flushPromises()
    expect(JSON.parse(fetch.mock.calls[2][1].body)).toEqual({Action:'write',Expected:'first',Vault:'v1',Changes:{'a.md':btoa('draft')}})
    expect(wrapper.get('textarea').element.value).toBe('draft')
    expect(wrapper.get('.editor button.primary').attributes('disabled')).toBeDefined()
  })
  it('protects the old editor while switching vaults and rejects late input from the previous editor', async () => {
    const fetch = await mountLocal(catalog, opened)
    const deferred = Promise.withResolvers()
    fetch.mockReturnValueOnce(deferred.promise)
    await wrapper.findAll('aside button')[1].trigger('click')
    const oldEditor = wrapper.get('textarea')
    expect(oldEditor.element.readOnly).toBe(true)
    // Simulate a pending input event that was queued before the button click.
    await oldEditor.setValue('late edit')
    deferred.resolve({ ok: true, json: async () => ({ ...catalog, Selected: second, Files: { 'b.md': btoa('other') } }) })
    await flushPromises()
    expect(wrapper.get('article h2').text()).toBe('Research')
    expect(wrapper.get('textarea').element.value).toBe('late edit')
    expect(wrapper.get('textarea').element.readOnly).toBe(false)
  })
  it('resumes polling after a transient failure without making the editor read-only', async () => {
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] })
    const updated = { ...first, Root: 'updated' }
    const next = { ...catalog, Vaults: [updated, second] }
    const fetch = await mountLocal(catalog, opened, next, { ...next, Selected: updated, Files: { 'a.md': btoa('new') } })
    fetch.mockRejectedValueOnce(new Error('offline'))
    await vi.advanceTimersByTimeAsync(7000)
    expect(wrapper.get('[role=alert]').text()).toContain('offline')
    await vi.advanceTimersByTimeAsync(7000)
    expect(wrapper.get('textarea').element.value).toBe('new')
    expect(wrapper.find('[role=alert]').exists()).toBe(false)
  })
  it('keeps edits that arrive while saving and uses the confirmed root for the next save', async () => {
    const fetch = await mountLocal(catalog, opened)
    const deferred = Promise.withResolvers()
    fetch.mockReturnValueOnce(deferred.promise)
    await wrapper.get('textarea').setValue('first edit')
    await wrapper.get('.editor button.primary').trigger('click')
    await wrapper.get('textarea').setValue('last edit')
    const result = { ...opened, Selected: { ...first, Root: 'saved' }, Files: { 'a.md': btoa('first edit') } }
    deferred.resolve({ ok: true, json: async () => result })
    await flushPromises()
    expect(wrapper.get('textarea').element.value).toBe('last edit')
    fetch.mockResolvedValueOnce({ ok: true, json: async () => ({ ...result, Files: { 'a.md': btoa('last edit') } }) })
    await wrapper.get('.editor button.primary').trigger('click')
    await flushPromises()
    expect(JSON.parse(fetch.mock.lastCall[1].body)).toMatchObject({ Expected: 'saved', Changes: { 'a.md': btoa('last edit') } })
  })
  it.each(['before poll', 'during read'])('keeps the old root pinned when IME composition begins %s', async phase => {
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] })
    const updated = { ...first, Root: 'updated' }
    const next = { ...catalog, Vaults: [updated, second] }
    const fetch = await mountLocal(catalog, opened, next)
    const oldFetch = fetch.getMockImplementation()
    const pending = Promise.withResolvers()
    fetch.mockImplementation(async (url, req) => JSON.parse(req.body).Action === 'read' ? pending.promise : oldFetch(url, req))
    if (phase === 'during read') await vi.advanceTimersByTimeAsync(7000)
    const editor = wrapper.get('textarea')
    await editor.trigger('compositionstart')
    editor.element.value = 'original新内容'
    await editor.trigger('input')
    if (phase === 'before poll') await vi.advanceTimersByTimeAsync(7000)
    pending.resolve({ ok: true, json: async () => ({ ...next, Selected: updated, Files: { 'a.md': btoa('remote edit') } }) })
    await flushPromises()
    expect(wrapper.findAll('aside button')[1].attributes('disabled')).toBeDefined()
    await editor.trigger('compositionend')
    expect(wrapper.get('textarea').element.value).toBe('original新内容')
    setLanguage('zh-CN')
    await flushPromises()
    expect(wrapper.get('.editor [role=alert]').text()).toContain('远端版本有变化')
    expect(wrapper.get('.editor button.primary').attributes('disabled')).toBeDefined()
  })
  it('lets the writer correct a non-portable or conflicting path before starting a draft', async () => {
    const fetch = await mountLocal(catalog, opened)
    await wrapper.get('.new').trigger('click')
    for (const path of ['CON.md', 'folder/Lpt1.txt', 'a.md/note', 'A.md', 'x:y', 'a/../file', '笔'.repeat(43)]) {
      await wrapper.get('form input').setValue(path)
      await wrapper.get('form').trigger('submit')
      expect(wrapper.get('form [role=alert]').text()).toBeTruthy()
    }
    await wrapper.get('form input').setValue('目录/新笔记')
    await wrapper.get('form').trigger('submit')
    expect(wrapper.get('.editor h3').text()).toBe('目录/新笔记.md')
    expect(wrapper.find('[role=alert]').exists()).toBe(false)
    expect(fetch).toHaveBeenCalledTimes(2)
  })
  it('does not generate a second single-use code on implicit form submission', async () => {
    const fetch = await mountLocal(catalog, opened, { ...catalog, Code: 'ticket' })
    await wrapper.get('.dark').trigger('click')
    await flushPromises()
    setLanguage('zh-CN')
    await flushPromises()
    expect(wrapper.get('[aria-label="配对码"]').element.value).toBe('ticket')
    await wrapper.get('form').trigger('submit')
    expect(fetch).toHaveBeenCalledTimes(3)
  })
  it('requires the same account and bucket to reconnect with a draft after a desktop restart', async () => {
    const fetch = await mountLocal(catalog, opened, { ...catalog, Bucket: 'bucket-b' }, catalog)
    await wrapper.get('textarea').setValue('my pending draft')
    fetch.mockResolvedValueOnce({ ok: false, status: 403 })
    await wrapper.get('.editor button.primary').trigger('click')
    await flushPromises()
    for (const key of ['different-instance', 'new-code']) {
      await wrapper.get('input[type=password]').setValue(key)
      await wrapper.get('form').trigger('submit')
      await flushPromises()
      if (key === 'different-instance') expect(wrapper.get('[role=alert]').text()).toContain('Bucket')
    }
    expect(wrapper.get('textarea').element.value).toBe('my pending draft')
    expect(fetch.mock.calls.slice(3).map(([, req]) => JSON.parse(req.body))).toEqual([{ Action: 'list' }, { Action: 'list' }])
  })
})
