import { flushPromises, mount } from './render.mjs'
import { afterEach, expect, it, vi } from 'vitest'
import KeyProviderPicker from '../src/components/KeyProviderPicker.jsx'

let picker
const extension = () => picker.get('[aria-label="Use MALT Extension"]')
const builtin = () => picker.get('[aria-label="Use built-in provider"]')
const check = () => picker.get('.availability button')
const changes = () => picker.updates.length ? picker.updates : undefined

afterEach(() => picker?.unmount())

it('keeps the built-in provider selected and allows an explicit switch after detection', async () => {
  const probe = vi.fn().mockResolvedValueOnce(false).mockResolvedValueOnce(true)
  picker = mount(KeyProviderPicker, { props: { modelValue: 'builtin', probe } })
  await flushPromises()
  expect(picker.get('[role=status]').text()).toContain('not detected')
  expect(builtin().attributes('aria-pressed')).toBe('true')
  expect(extension().element.disabled).toBe(true)
  expect(picker.get('a').attributes('href')).toBe('https://github.com/DeWebProtocol/malt-extension/tree/e95476f9493c38fda995145beffcf68cb828680b#build-and-install')
  expect(picker.text()).toContain('Developer preview')
  expect(picker.text()).toContain('Finish pending writes')
  expect(picker.text()).toContain('Encrypted Buckets always open in MALT Extension')
  await check().trigger('click')
  await flushPromises()
  expect(probe).toHaveBeenCalledTimes(2)
  expect(extension().element.disabled).toBe(false)
  expect(changes()).toBeUndefined()
  await extension().trigger('click')
  expect(changes()).toEqual([['extension']])
})

it.each([false, new Error('offline')])('keeps a disconnected extension selected until the user switches', async result => {
  const probe = async () => {
    if (result instanceof Error) throw result
    return result
  }
  picker = mount(KeyProviderPicker, { props: { modelValue: 'extension', probe } })
  await flushPromises()
  expect(picker.get('[role=status]').text()).toContain(result === false ? 'not detected' : 'Could not reach')
  expect(extension().attributes('aria-pressed')).toBe('true')
  expect(changes()).toBeUndefined()
  await builtin().trigger('click')
  expect(changes()).toEqual([['builtin']])
})

it('prevents provider changes while the host is busy', async () => {
  picker = mount(KeyProviderPicker, { props: { modelValue: 'builtin', disabled: true, probe: async () => true } })
  await flushPromises()
  expect(extension().element.disabled).toBe(true)
  await picker.setProps({ modelValue: 'extension' })
  expect(builtin().element.disabled).toBe(true)
  await picker.setProps({ disabled: false })
  expect(builtin().element.disabled).toBe(false)
  expect(changes()).toBeUndefined()
})

it('shows a host-managed provider without probing or offering local choices', async () => {
  const probe = vi.fn()
  picker = mount(KeyProviderPicker, { props: { modelValue: 'custom', customName: 'Host keys', probe } })
  expect(picker.text()).toContain('Host keys')
  await picker.setProps({ modelValue: 'builtin' })
  expect(picker.find('button').exists()).toBe(false)
  expect(probe).not.toHaveBeenCalled()
  expect(changes()).toBeUndefined()
})

it('ignores a stale detection when the host changes', async () => {
  const { promise, resolve } = Promise.withResolvers()
  picker = mount(KeyProviderPicker, { props: { modelValue: 'builtin', probe: () => promise } })
  expect(extension().element.disabled).toBe(true)
  await picker.setProps({ probe: async () => false })
  resolve(true)
  await flushPromises()
  expect(extension().element.disabled).toBe(true)
  expect(changes()).toBeUndefined()
})
