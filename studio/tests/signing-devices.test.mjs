import { mount } from './render.mjs'
import { afterEach, expect, it, vi } from 'vitest'
import SigningDevices from '../src/components/SigningDevices.jsx'
import { setLanguage } from '../src/i18n.js'
import { fetchLoginDevices, fetchSigningKeys } from '../src/lib/malt-client.mjs'

const props = { baseURL: 'https://example.org/api', tenant: 'org', author: 'alice' }
const wire = 'AAAAC3NzaC1lZDI1NTE5AAAAIDtqJ7zOtqQtYqOo0CpvDXNlMhV3HeJDpjrASKGLWdop'
const id = 'key_E545QOZLVJFyIIjZoNdBYo_IJuCUddNBp4Cs3jxLgHA'
const created_at = '2026-01-01T00:00:00Z'
const raw = 'O2onvM62pC1io6jQKm8Nc2UyFXcd4kOmOsBIoYtZ2ik'
const login = { name: 'Laptop', id: 'login_1', principal_id: 'alice', tenant_id: 'org', public_key: raw, kind: 'device', created_at }
const json = value => new Response(JSON.stringify(value))
afterEach(() => vi.unstubAllGlobals())

it('labels a signing key separately from revoking one of two same-name logins', async () => {
  const requests = []
  let key, revoked = false
  vi.stubGlobal('indexedDB', undefined)
  vi.stubGlobal('fetch', vi.fn(async (input, options) => {
    const path = new URL(input).pathname
    const body = options.body && JSON.parse(options.body)
    requests.push({ path, options, body })
    if (path === '/api/v1/profile/devices') {
      return json({ devices: [{ ...login, revoked_at: revoked ? created_at : null }, { ...login, id: 'login_2' }] })
    }
    if (path === '/api/v1/profile/devices/login_1' && options.method === 'DELETE') {
      revoked = true
      return new Response(null, { status: 204 })
    }
    if (path === '/api/v1/profile/signing-keys') {
      if (options.method === 'POST') {
        key = { ...body, id, labeled: true, created_at, observed_name: "Other laptop" }
        return json(key)
      }
      return json({ author: 'alice', keys: key ? [key] : [] })
    }
    if (path === '/api/v1/profile/signing-keys/' + id && options.method === 'DELETE') {
      expect(new URL(input).searchParams.get('author')).toBe('alice')
      key = { ...key, name: '', labeled: false, label_removed_at: created_at }
      return new Response(null, { status: 204 })
    }
    throw new Error('Unexpected request')
  }))
  const wrapper = mount(SigningDevices, { props })
  const button = text => wrapper.findAll('button').find(item => item.text() === text)
  try {
    await vi.waitFor(() => expect(wrapper.text()).toContain('login_2'))
    expect(wrapper.text()).toContain(id)
    await button('Label a public key').trigger('click')
    const inputs = wrapper.findAll('form input')
    await inputs[0].setValue('ssh-ed25519 ' + wire + ' local-only comment')
    await inputs[1].setValue('Desk')
    await wrapper.get('form').trigger('submit')
    await vi.waitFor(() => expect(button('Remove label')).toBeDefined())
    expect(requests.find(item => item.options.method === 'POST').body).toEqual({
      author: 'alice', name: 'Desk', format: 'ssh', public_key: wire
    })
    expect(wrapper.text()).toContain('Other laptop')
    await button('Remove label').trigger('click')
    await vi.waitFor(() => expect(wrapper.text()).toContain('No label'))
    expect(revoked).toBe(false)
    await button('Revoke login').trigger('click')
    expect(revoked).toBe(false)
    const count = requests.length
    setLanguage('zh-CN')
    await wrapper.settle()
    expect(wrapper.text()).toContain('已有签名仍可验证')
    expect(button('确认撤销')).toBeDefined()
    expect(requests).toHaveLength(count)
    expect(revoked).toBe(false)
    setLanguage('en')
    await wrapper.settle()
    await button('Confirm revocation').trigger('click')
    await vi.waitFor(() => expect(wrapper.text()).toContain('Revoked'))
    expect(wrapper.findAll('button').filter(item => item.text() === 'Revoke login')).toHaveLength(1)
    expect(requests.every(item => item.options.credentials === 'include')).toBe(true)
  } finally { wrapper.unmount(); setLanguage('') }
})

it('checks signing key fingerprints and the active account on both lists', async () => {
  vi.stubGlobal('fetch', vi.fn()
    .mockResolvedValueOnce(json({ author: 'bob', keys: [] }))
    .mockResolvedValueOnce(json({ author: 'alice', keys: [{ id: 'wrong', format: 'ssh', public_key: wire, labeled: true, name: 'A' }] }))
    .mockResolvedValueOnce(json({ devices: [{ ...login, tenant_id: 'team' }] }))
    .mockResolvedValueOnce(json({ devices: null })))
  await expect(fetchSigningKeys(props)).rejects.toThrow('Unexpected signing key list')
  await expect(fetchSigningKeys(props)).rejects.toThrow('Invalid signing key')
  await expect(fetchLoginDevices(props)).rejects.toThrow('Unexpected login device')
  await expect(fetchLoginDevices(props)).resolves.toEqual([])
})
