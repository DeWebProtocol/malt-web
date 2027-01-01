import test from 'node:test'
import assert from 'node:assert/strict'
import { applyCommit, attachMock, initialState } from '../mock.js'
import { studioDev } from '../index.js'

test('a change set is atomic, bounded and guarded by the original mock revision', () => {
  const first = initialState({ 'index.json': [] })
  const request = {
    root: first.root,
    changes: [{ path: 'index.json', value: ['1'] }, { path: 'tasks/1.json', value: 'A' }]
  }
  const next = applyCommit(first, request)
  assert.match(next.root, /^mock:/)
  assert.notEqual(next.root, first.root)
  assert.equal(next.records['tasks/1.json'], 'A')
  assert.throws(() => applyCommit(next, request), { code: 'STALE_SNAPSHOT' })
  assert.equal(applyCommit(next, { ...request, root: next.root }), next)
  assert.throws(() => applyCommit(first, { ...request, changes: [...request.changes, { path: '../bad', value: true }] }))
  assert.throws(() => applyCommit(first, { ...request, changes: [{ path: 'x.json', value: 'a'.repeat(65536) }] }), { code: 'LIMIT_EXCEEDED' })
  assert.deepEqual(first.records, { 'index.json': [] })
})

test('two frames, conflicting writes, read-only previews and status-only sync', async t => {
  let state = initialState()
  const store = {
    read() { return state },
    commit(data) { return (state = applyCommit(state, data)) }
  }
  async function frame(writable) {
    const messages = []
    const port = { postMessage: msg => messages.push(structuredClone(msg)), close() {} }
    const host = attachMock(port, { store, writable, name: 'Test' })
    t.after(() => host.close())
    await host.refresh()
    return { host, messages, send: data => port.onmessage({ data }) }
  }
  const a = await frame(true)
  const b = await frame(true)
  const c = await frame(false)
  const req = { type: 'commit', id: 'x', root: state.root, changes: [{ path: 'reading.json', value: 42 }] }
  await a.send(req)
  assert.deepEqual(a.messages.map(m => m.type), ['sync', 'sync', 'sync', 'result'])
  assert.equal(a.messages[1].busy, true)
  assert.equal(a.messages[1].records, undefined)
  assert.equal(a.messages[2].records['reading.json'], 42)
  assert.equal(a.messages[3].ok, true)
  await b.send(req)
  assert.equal(b.messages.at(-1).code, 'STALE_SNAPSHOT')
  await c.host.refresh()
  assert.equal(c.messages.at(-1).records['reading.json'], 42)
  await c.send({ ...req, root: state.root })
  assert.equal(c.messages.at(-1).code, 'READ_ONLY')
})

test('the development plugin only runs in serve mode on a loopback host', async () => {
  const plugin = studioDev()
  assert.equal(plugin.apply, 'serve')
  assert.throws(() => plugin.configResolved({ base: '/', server: { host: '0.0.0.0' } }), /loopback/)
  const tags = await plugin.transformIndexHtml()
  assert.match(tags[0].children, /@layer studio/)
  assert.match(tags[1].children, /studio-mock-ready/)
})

test('the mock requires an explicit, revocable foreground grant and excludes previews', async t => {
  const store = { read: () => initialState() }
  for (const writable of [true, false]) {
    const messages = []
    const port = { postMessage: m => messages.push(m), close() {} }
    let enabled = false
    const host = attachMock(port, {
      store, writable, remindersEnabled: () => enabled, notify: text => text === 'Hi'
    })
    t.after(() => host.close())
    await host.refresh()
    assert.equal(messages.at(-1).foregroundNotifications, false)
    enabled = true
    host.sync()
    assert.equal(messages.at(-1).foregroundNotifications, writable)
    port.onmessage({ data: { type: 'notify', id: 'n', text: 'Hi' } })
    assert.equal(messages.at(-1).shown, writable)
    enabled = false
    host.sync()
    assert.equal(messages.at(-1).foregroundNotifications, false)
  }
})
