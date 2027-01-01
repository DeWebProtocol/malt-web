import { createElement, createRef } from 'react'
import { createRoot } from 'react-dom/client'
import { flushSync } from 'react-dom'

const schedule = setImmediate
export const flushPromises = () => new Promise(resolve => schedule(resolve))
export async function settle() {
  await Promise.resolve()
  await Promise.resolve()
  flushSync(() => {})
}

function view(element) {
  const find = selector => view(element.querySelector(selector))
  const trigger = async type => {
    flushSync(() => {
      if (type === 'click') element.click()
      else element.dispatchEvent(new Event(type, { bubbles: true, cancelable: true }))
    })
    await settle()
  }
  return {
    element, find, trigger, settle,
    exists: () => !!element,
    get(selector) {
      const match = find(selector)
      if (!match.exists()) throw new Error('Missing element ' + selector + ' in ' + element.textContent.slice(0, 220))
      return match
    },
    findAll: selector => [...element.querySelectorAll(selector)].map(view),
    text: () => element.textContent.trim(),
    classes: name => name ? element.classList.contains(name) : [...element.classList],
    attributes: name => name ? element.getAttribute(name) ?? undefined :
      Object.fromEntries([...element.attributes].map(attr => [attr.name, attr.value])),
    async setValue(value) {
      if (element.type === 'checkbox') {
        if (value !== element.checked) await trigger('click')
        return
      }
      Object.getOwnPropertyDescriptor(Object.getPrototypeOf(element), 'value').set.call(element, String(value))
      await trigger(element.tagName === 'SELECT' ? 'change' : 'input')
    }
  }
}

export function mount(Component, { props = {}, attachTo } = {}) {
  const container = document.createElement('div')
  attachTo?.appendChild(container)
  const root = createRoot(container)
  const ref = createRef()
  const updates = []
  function render() {
    flushSync(() => root.render(createElement(Component, { ref, onUpdateModelValue: value => updates.push([value]), ...props })))
  }
  render()
  return {
    ...view(container),
    get model() { return ref.current },
    updates,
    async setProps(next) { Object.assign(props, next); render(); await settle() },
    unmount() { root.unmount(); container.remove() }
  }
}
