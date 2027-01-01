import { afterEach, expect, it, vi } from 'vitest'
import { flushPromises, mount } from './render.mjs'
import { AccessTokens } from '../src/components/Access.jsx'
import AccountSettings from '../src/components/AccountSettings.jsx'
import BucketCollection from '../src/components/BucketCollection.jsx'
import Sharing from '../src/components/Members.jsx'
import BucketPreferences from '../src/components/BucketPreferences.jsx'
import ResolveBucket from '../src/components/ResolveBucket.jsx'
import { setLanguage } from '../src/i18n.js'

const account = 'usr_guest'
const bucket = {id:'bk_a', name:'Project',role:'owner',state:'active'}
const args = {account,buckets:[bucket]}
const button = (view, name) => view.findAll('button').find(item => item.text() === name)
const settle = async () => { await flushPromises(); await flushPromises() }
let panel
afterEach(() => { panel?.unmount(); panel = undefined; vi.restoreAllMocks(); setLanguage('') })
function service(handler, id = account) {
  return vi.spyOn(globalThis,'fetch').mockImplementation(async (url, options) => {
    const result = url === '/api/v1/profile' ? {user:{id:typeof id === 'function' ? id() : id}} : handler(url, options.method, options.body && JSON.parse(options.body))
    if (result === null) return new Response(null,{status:204})
    return new Response(JSON.stringify(result))
  })
}

it('issues one scoped credential, never renders the secret and confirms revocation', async () => {
  let tokens = []
  const secret = 'maltro.demo.secret'
  const requests = service((_url, method, body) => {
    if (method === 'POST') {
      tokens = [{id:'demo',bucket_id:body.bucket_id,name:body.name,role:'reader',expires_at:'2030-01-01'}]
      return {token:secret, credential:tokens[0]}
    }
    if (method === 'DELETE') { tokens = []; return null }
    return {tokens}
  })
  panel = mount(AccessTokens,{props:args})
  await button(panel,'Manage tokens').trigger('click')
  await settle()
  await panel.get('input').setValue('Status')
  await panel.get('form').trigger('submit')
  await settle()
  expect(panel.text()).toContain('Download JSON')
  expect(panel.element.innerHTML).not.toContain(secret)
  for (const [,options] of requests.mock.calls)
    expect(options.headers['X-Malt-Expected-Account']).toBe(account)
  expect(requests.mock.calls.find(([,options]) => options.method === 'POST')[1].body)
    .toBe(JSON.stringify({name:'Status',bucket_id:'bk_a',ttl_seconds:3600}))
  await button(panel,'Dismiss').trigger('click')
  await button(panel,'Revoke').trigger('click')
  expect(tokens).toHaveLength(1)
  await button(panel,'Revoke now').trigger('click')
  await settle()
  expect(tokens).toEqual([])
})

it('stops an old tab from accepting invitations for a new account', async () => {
  let active = account
  const requests = service(() => ({invitations:[{
    id:'inv_1',account_id:account, bucket_id:bucket.id,role:'reader',status:'pending'
  }]}),() => active)
  panel = mount(Sharing,{props:args})
  await button(panel,'Check invitations').trigger('click')
  await settle()
  active = 'another'
  await button(panel,'Accept').trigger('click')
  await settle()
  expect(panel.get('[role=alert]').text()).toContain('session changed')
  expect(requests.mock.calls.every(([,options]) => options.method === 'GET')).toBe(true)
})

it('confirms a name change before sending a conditional update', async () => {
  const request = service((url,_,body) => ({bucket_id:bucket.id,revision:body ? 4 : 3,history:'full',name:body?.name || ''}))
  panel = mount(BucketPreferences,{props:{account,bucket:bucket.id}})
  await button(panel,'Preferences').trigger('click')
  await settle()
  await panel.get('input').setValue('team/demo')
  await panel.get('form').trigger('submit')
  expect(request.mock.calls.every(([,options])=>options.method==='GET')).toBe(true)
  expect(button(panel,'Confirm change')).toBeDefined()
  await panel.get('form').trigger('submit')
  await settle()
  expect(request.mock.calls.find(([,options]) => options.method === 'PATCH')[1].body).toBe(JSON.stringify({revision:3,history:'full',name:'team/demo'}))
})

it('presents the resolved ID for explicit selection and supports Chinese controls', async () => {
  setLanguage('zh-CN')
  service(() => ({name:'team/demo',bucket_id:bucket.id}))
  const open = vi.fn()
  panel = mount(ResolveBucket,{props:{...args,open}})
  await panel.get('input').setValue('team/demo')
  await panel.get('form').trigger('submit')
  await settle()
  expect(open).not.toHaveBeenCalled()
  expect(panel.text()).toContain('bk_a')
  await button(panel,'打开桶').trigger('click')
  expect(open).toHaveBeenCalledWith(bucket)
})

it('clears a one-time credential if the cookie changes before download', async () => {
  let active = account
  service((_url, method) => method === 'POST'
    ? {credential:{id:'demo',bucket_id:'bk_a',role:'reader'},token:'maltro.demo.private'} : {tokens:[]},
  () => active)
  panel = mount(AccessTokens,{props:args})
  await button(panel,'Manage tokens').trigger('click')
  await settle()
  await panel.get('input').setValue('Report')
  await panel.get('form').trigger('submit')
  await settle()
  active = 'other'
  await button(panel,'Download JSON').trigger('click')
  await settle()
  expect(panel.get('[role=alert]').text()).toContain('session changed')
  expect(panel.text()).not.toContain('Download JSON')
  expect(panel.find('form').exists()).toBe(false)
  await button(panel,'Manage tokens').trigger('click')
  await settle()
  expect(panel.find('form').exists()).toBe(false)
})

it('keeps passkey names and draft values when changing sign-in language', async () => {
  service(() => ({enabled:false}))
  const created = '2026-10-09T12:00:00Z'
  const model = {
    account:{id:account, username:'example'}, profileDraft:{email:'test@example.org', display_name:'User'},
    formatTier:() => 'Free', formatStorage:() => '1 GiB', canUsePasskeys:true,
    passkeys:[{id:'p1',name:'Shared',created_at:created}], passkeyName:'Work laptop',
    removePasskey:vi.fn(), addPasskey:vi.fn()
  }
  panel = mount(AccountSettings,{props:{model}})
  for (const [language, title, warning] of [
    ['zh-CN', '通行密钥', '用其他方式登录'],
    ['ja', 'パスキー', '他の方法でログイン'],
    ['ko', '패스키', '다른 방법으로 로그인'],
    ['en', 'Passkeys', 'another working sign-in method']
  ]) {
    setLanguage(language)
    await settle()
    const section = panel.get('section[aria-label="' + title + '"]')
    expect(section.text()).toContain(warning)
    expect(section.get('strong').text()).toBe('Shared')
    expect(section.get('input').element.value).toBe('Work laptop')
    expect(section.get('time').text()).toBe(new Date(created).toLocaleString(language, {
      dateStyle:'medium', timeStyle:'short'
    }))
  }
  expect(model.addPasskey).not.toHaveBeenCalled()
  expect(model.removePasskey).not.toHaveBeenCalled()
})

it('translates shared permissions without interpolating names twice or changing the active view', async () => {
  const shared = {...bucket, name:'Shared $& {name}', role:'writer', shared:true, updated_at:'2026-10-09T12:00:00Z'}
  const onFiles = vi.fn()
  panel = mount(BucketCollection,{props:{buckets:[shared],onFiles}})
  await panel.get('[aria-label="List view"]').trigger('click')
  await panel.get('input').setValue('Shared')
  for (const [language, role] of [
    ['zh-CN', '共享 · 读写'], ['ja', '共有 · 編集者'], ['ko', '공유 · 읽기 및 쓰기'], ['en', 'Shared · writer']
  ]) {
    setLanguage(language)
    await settle()
    expect(panel.get('.access').text()).toBe(role)
    expect(panel.get('.tile-files').attributes('aria-label')).toContain(shared.name)
    expect(panel.get('input').element.value).toBe('Shared')
    expect(panel.get('.updated').text()).toContain(new Intl.DateTimeFormat(language, {
      year:'numeric', month:'short', day:'numeric'
    }).format(new Date(shared.updated_at)))
  }
  expect(onFiles).not.toHaveBeenCalled()
  await panel.get('.tile-files').trigger('click')
  expect(onFiles).toHaveBeenCalledWith(shared)
})
