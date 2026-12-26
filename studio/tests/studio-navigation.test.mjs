import { readFileSync } from 'node:fs'
import { mount } from './render.mjs'
import { flushPromises as settle } from './render.mjs'
import { afterEach, expect, it, vi } from 'vitest'
import AppHost from '../src/components/AppHost.jsx'

let wrapper
afterEach(() => {
  wrapper?.unmount()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

it('blocks network frame requests in the embedding document before Console starts', () => {
  const html = readFileSync('index.html', 'utf8')
  const head = new DOMParser().parseFromString(html, 'text/html').head
  const policy = head.querySelector('meta[http-equiv="Content-Security-Policy"]')
  expect(policy.content.split(';').map(s => s.trim())).toContain('frame-src blob:')
  expect(html.indexOf('Content-Security-Policy')).toBeLessThan(html.indexOf('<script'))
})

function launch() {
  const port = { postMessage: vi.fn(), close: vi.fn() }
  wrapper = mount(AppHost, {
    attachTo: document.body,
    props: {
      session: { approved: true, source: 'store', pkg: { manifest: { name: 'Test' }, html: '<main>Hi</main>' }, root: 'root', records: {} },
      commit: vi.fn()
    }
  })
  const iframe = wrapper.get('iframe').element
  const token = iframe.srcdoc.match(/data-token="([^"]+)"/)[1]
  window.dispatchEvent(new MessageEvent('message', {
    data: token, source: iframe.contentWindow, origin: 'null', ports: [port]
  }))
  expect(port.postMessage).toHaveBeenCalledWith(expect.objectContaining({ type: 'sync', externalLinks: true }))
  const active = { isActive: true }
  vi.stubGlobal('navigator', { userActivation: active })
  vi.spyOn(document, 'activeElement', 'get').mockReturnValue(iframe)
  const open = vi.spyOn(window, 'open').mockReturnValue(null)
  const request = (url, id = '1') => { void port.onmessage({ data: { type: 'openExternal', id, url } }); return settle() }
  return { port, active, request, open }
}

it('requires a gesture and fresh confirmation of a single fixed HTTPS destination', async () => {
  const { port, active, request, open } = launch()
  const valid = 'https://example.org/help'
  for (const url of ['http://example.org', '//example.org', 'javascript:void(0)', 'data:text/html,hi',
    'https://user@example.org', 'https://bad host', valid.repeat(150)]) {
    await request(url)
    expect(wrapper.find('dialog').exists()).toBe(false)
    expect(port.postMessage).toHaveBeenLastCalledWith({ type: 'externalResult', id: '1', approved: false })
  }
  active.isActive = false
  await request(valid)
  expect(wrapper.find('dialog').exists()).toBe(false)
  active.isActive = true
  await request(valid)
  await request('https://other.example/', '2')
  expect(wrapper.get('dialog code').text()).toBe(valid)
  await wrapper.get('dialog').trigger('cancel')
  expect(open).not.toHaveBeenCalled()
  await request(valid, '3')
  await wrapper.get('dialog button:last-child').trigger('click')
  expect(open).toHaveBeenCalledExactlyOnceWith(valid, '_blank', 'noopener,noreferrer')
  expect(port.postMessage).toHaveBeenLastCalledWith({ type: 'externalResult', id: '3', approved: true })
})

it('drops the session and pending confirmation after a blocked navigation until explicit retry', async () => {
  const { port, request, open } = launch()
  await request('https://example.org/')
  const violation = directive => document.dispatchEvent(Object.assign(new Event('securitypolicyviolation'),
    { effectiveDirective: directive, disposition: 'enforce' }))
  violation('connect-src')
  expect(port.close).not.toHaveBeenCalled()
  violation('frame-src')
  await settle()
  expect(port.close).toHaveBeenCalledOnce()
  expect(open).not.toHaveBeenCalled()
  expect(wrapper.find('dialog').exists()).toBe(false)
  expect(wrapper.find('iframe').exists()).toBe(false)
  await wrapper.get('button').trigger('click')
  expect(wrapper.get('iframe').attributes('sandbox')).toBe('allow-scripts')
})

it('never hands the port to a second loaded document', async () => {
  const { port } = launch()
  const frame = wrapper.get('iframe')
  await frame.trigger('load')
  expect(port.close).not.toHaveBeenCalled()
  await frame.trigger('load')
  expect(port.close).toHaveBeenCalledOnce()
  expect(wrapper.find('iframe').exists()).toBe(false)
})
