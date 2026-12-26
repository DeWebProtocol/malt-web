import { createApp, h } from 'vue'
import { createRouter, createWebHashHistory, RouterLink, RouterView } from 'vue-router'
import { createElement as el } from 'react'
import { createRoot } from 'react-dom/client'
import { HashRouter, Link, Route, Routes } from 'react-router'
import { studio } from '@dewebprotocol/studio-sdk'

const mode = document.body.dataset.mode
const root = document.querySelector('#router')
if (mode === 'vue') {
  const router = createRouter({
    history: createWebHashHistory(),
    routes: [
      { path: '/', component: { render: () => h('strong', 'Inbox') } },
      { path: '/tasks', component: { render: () => h('strong', 'Tasks') } }
    ]
  })
  createApp({
    render: () => h('div', [
      h(RouterLink, { to: '/tasks' }, () => 'Show tasks'), h(RouterView)
    ])
  }).use(router).mount(root)
} else if (mode === 'react') {
  createRoot(root).render(el(HashRouter, { window: studio.hashRouterWindow },
    el(Link, { to: '/tasks' }, 'Show tasks'),
    el(Routes, null,
      el(Route, { path: '/', element: el('strong', null, 'Inbox') }),
      el(Route, { path: '/tasks', element: el('strong', null, 'Tasks') })
    )
  ))
}

document.querySelector('#nested').addEventListener('click', event => event.stopPropagation())
document.querySelector('#save').onclick = () => studio.setEditing(true)
document.querySelector('#external').onclick = () => { location.href = 'https://external.example/app' }
document.querySelector('#help').onclick = async () => {
  document.querySelector('output').textContent = String(await studio.openExternal('https://external.example/help'))
}
studio.subscribe(state => { document.querySelector('#name').textContent = state.name })

document.querySelector('#records').onclick = async () => {
  const result = document.querySelector('#roundtrip')
  try {
    await studio.ready
    const waitFor = check => new Promise(resolve => {
      const off = studio.subscribe(s => { if (check(s)) { resolve(s); queueMicrotask(() => off()) } })
    })
    const written = waitFor(() => studio.data.getCached('notes/a.json')?.title === 'hello')
    await studio.data.put('notes/a.json', { title: 'hello' })
    const saved = await written
    const { items, root } = await studio.data.list('notes/')
    if (root !== saved.root || items[0]?.value.title !== 'hello') throw new Error('Unexpected page')
    const removed = waitFor(() => studio.data.getCached('notes/a.json') === undefined)
    await studio.data.remove('notes/a.json')
    const final = await removed
    result.textContent = final.root !== saved.root ? 'Round trip complete' : 'Unchanged root'
  } catch (err) {
    result.textContent = String(err)
  }
}
