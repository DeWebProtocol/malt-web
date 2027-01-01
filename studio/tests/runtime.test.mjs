import { describe, expect, it, vi } from 'vitest'
import { attachRuntime, capabilities } from '../../studio-apps/dev/runtime.js'
import { appSnapshot, canEdit, canLaunch, frameState } from '../src/apps/access.js'
import { sandboxDocument } from '../src/apps/sandbox.js'

const request = { type: 'commit', id: 'a', root: 'A', changes: [{ path: 'a.json', value: 1 }] }

function launch(overrides = {}) {
  const messages = []
  const port = { postMessage: (message) => messages.push(structuredClone(message)), close: vi.fn() }
  const state = {
    approved: true,
    writable: true,
    root: 'A',
    records: { 'a.json': 0 },
    secret: 'private',
    ...overrides
  }
  const adapter = { snapshot: () => state, commit: vi.fn(), editing: vi.fn() }
  const runtime = attachRuntime(port, adapter)
  const receive = port.onmessage
  const send = (data) => receive({ data })
  return { adapter, state, port, send, messages, ...runtime }
}

describe('Studio capabilities', () => {
  it('requires launch approval even for read access', () => {
    const host = launch({ approved: false })
    expect(host.messages).toEqual([])
    expect(host.port.close).toHaveBeenCalledOnce()
    expect(Object.values(capabilities(host.state, host.adapter)).every((value) => !value)).toBe(true)
  })

  it('combines package scope, head authority, preview initialization and explicit user intent', () => {
    const pkg = { manifest: { permissions: ['data.read'] }, initial: { 'a.json': true }, html: '<main />' }
    const session = { approved: true, source: 'embedded', root: 'A', pkg }
    expect(canLaunch(session)).toBe(true)
    expect(canLaunch({ ...session, source: 'unknown' })).toBe(false)
    expect(canLaunch({ ...session, pkg: { manifest: { permissions: ['data.write'] } } })).toBe(false)
    expect(canEdit(session, true, true)).toBe(false)
    expect(appSnapshot({ session, writable: true }).writable).toBe(false)
    expect(canEdit({ ...session, source: 'store' }, false, true)).toBe(false)
    expect(canEdit({ ...session, source: 'unknown' }, true, true)).toBe(false)
    const preview = { ...session, source: 'local', root: '' }
    expect(canEdit(preview, true, true)).toBe(false)
    expect(appSnapshot({ session: preview }).records).toBe(pkg.initial)
    preview.root = 'A'
    expect(canEdit(preview, true, false)).toBe(false)
    expect(canEdit(preview, true, true)).toBe(true)
    expect(sandboxDocument(preview).nonce).not.toBe(sandboxDocument(preview).nonce)
  })

  it('only discloses public snapshot fields and avoids sending unchanged records', () => {
    const { state, messages, sync } = launch()
    expect(messages[0]).not.toHaveProperty('secret')
    state.busy = true
    sync()
    expect(messages[1]).toMatchObject({ busy: true, externalLinks: false })
    expect(messages[1]).not.toHaveProperty('records')
    state.root = 'B'
    sync()
    expect(messages[2].records).toEqual(state.records)
  })

  it('keeps a pending publication on its verified revision while the next records load', async () => {
    const session = { root: 'A', source: 'store', approved: true, records: { 'a.json': 0 } }
    let current = frameState({ session, selectedRoot: 'A', headRoot: 'A', revision: 'one', writable: true })
    const { sync, state, messages, send, adapter } = launch(appSnapshot(current))
    const first = messages[0].baseId
    await send({ ...request, baseId: first })
    expect(adapter.commit).toHaveBeenCalledOnce()
    const update = patch => {
      current = frameState({ ...current, ...patch }, current)
      Object.assign(state, appSnapshot(current))
      sync()
      return messages.at(-1)
    }
    // localHead changes before selectedRoot and before readApplication finishes.
    expect(update({ headRoot: 'B', revision: 'two' })).toMatchObject({ root: 'A', busy: true, baseId: first })
    expect(update({ selectedRoot: 'B', revision: 'two' })).toMatchObject({ root: 'A', busy: true, baseId: first })
    const records = { 'a.json': 1 }
    const verified = update({ session: { ...session, root: 'B', records }, revision: 'two', busy: false })
    expect(verified).toMatchObject({ root: 'B', records, busy: false })
    expect(verified.baseId).not.toBe(first)
    const reused = update({ revision: 'three', busy: true })
    expect(reused.baseId).not.toBe(verified.baseId)
    expect(reused).not.toHaveProperty('records')
  })

  it('expires draft bases across revisions even when the root is reused', async () => {
    const { adapter, state, messages, sync, send } = launch({ revision: 'private:1' })
    const first = messages[0].baseId
    sync()
    expect(messages.at(-1).baseId).toBe(first)
    state.revision = 'private:2'
    await send({ ...request, baseId: first })
    expect(messages.at(-1).code).toBe('STALE_SNAPSHOT')
    sync()
    const second = messages.at(-1).baseId
    expect(second).not.toBe(first)
    await send({ ...request, baseId: first })
    expect(messages.at(-1).code).toBe('STALE_SNAPSHOT')
    expect(adapter.commit).not.toHaveBeenCalled()
    await send({ ...request, baseId: second })
    expect(adapter.commit.mock.calls[0][0]).toEqual(request)
    expect(JSON.stringify(messages)).not.toContain('private')
    state.root = 'B'
    sync()
    state.root = 'A'
    sync()
    await send({ ...request, baseId: second })
    expect(messages.at(-1).code).toBe('STALE_SNAPSHOT')
  })

  it('checks live permissions for every command, even after a writable sync', async () => {
    const { adapter, state, send, messages } = launch()
    state.writable = false
    await send(request)
    expect(messages.at(-1).code).toBe('READ_ONLY')
    await send({ type: 'editing', value: true })
    expect(adapter.editing).toHaveBeenLastCalledWith(false)
    await send({ type: 'openExternal', id: 'a', url: 'https://example.org' })
    expect(messages.at(-1).approved).toBe(false)
    state.writable = true
    state.root = 'B'
    await send(request)
    expect(messages.at(-1).code).toBe('STALE_SNAPSHOT')
    expect(adapter.commit).not.toHaveBeenCalled()
  })

  it('rejects malformed or out-of-scope changes before storage', async () => {
    const { adapter, messages, send } = launch()
    for (const changes of [
      [],
      [{ path: '../secret.json', value: 1 }],
      [...request.changes, ...request.changes],
      [{ path: 'a.json', value: new Date() }],
      [{ path: 'a.json', delete: true, value: null }]
    ]) {
      await send({ ...request, changes })
      expect(messages.at(-1).code).toBe('INVALID_CHANGE')
    }
    await send({ ...request, changes: [{ path: 'a.json', value: 'x'.repeat(65536) }] })
    expect(messages.at(-1).code).toBe('LIMIT_EXCEEDED')
    await send({ ...request, bucket: 'other' })
    expect(messages.at(-1).code).toBe('INVALID_CHANGE')
    const count = messages.length
    await send({ type: 'constructor' })
    await send({ ...request, id: '' })
    expect(messages.length).toBe(count)
    expect(adapter.commit).not.toHaveBeenCalled()
  })

  it('serializes saves, redacts internal failures and recovers', async () => {
    const { adapter, messages, send } = launch()
    const deferred = Promise.withResolvers()
    adapter.commit.mockReturnValueOnce(deferred.promise)
    const pending = send(request)
    await send({ ...request, id: 'b' })
    expect(messages.at(-1).code).toBe('BUSY')
    deferred.reject(Object.assign(new Error('private credential'), { code: 'PRIVATE' }))
    await pending
    expect(messages.at(-1).code).toBe('REJECTED')
    expect(JSON.stringify(messages)).not.toMatch(/private|PRIVATE/)
    await send({ ...request, id: 'c' })
    expect(messages.at(-1)).toEqual({ type: 'result', ok: true, id: 'c' })
  })

  it('revocation closes a port once and suppresses late completions and queued messages', async () => {
    const { adapter, messages, send, port, state, sync, close } = launch()
    const deferred = Promise.withResolvers()
    adapter.commit.mockReturnValueOnce(deferred.promise)
    const pending = send(request)
    const count = messages.length
    state.approved = false
    sync()
    close()
    deferred.resolve()
    await pending
    await send(request)
    expect(port.close).toHaveBeenCalledOnce()
    expect(adapter.commit.mock.calls[0][2].aborted).toBe(true)
    expect(adapter.commit).toHaveBeenCalledOnce()
    expect(messages).toHaveLength(count)
  })
})

it('bounds plain text reminders, rechecks grants and coalesces duplicates', () => {
  const { adapter, state, messages, sync, send } = launch()
  const request = { type: 'notify', id: '1', text: ' Due soon ' }
  const now = vi.spyOn(performance, 'now').mockReturnValue(0)
  try {
    adapter.notify = vi.fn(() => true)
    send(request)
    expect(messages.at(-1)).toEqual({ type: 'notificationResult', id: '1', shown: false })
    state.foregroundNotifications = true
    sync()
    expect(messages.at(-1).foregroundNotifications).toBe(true)
    for (const malformed of [{ text: ' ' }, { text: 'a'.repeat(181) }, { text: '\na' }, { href: 'https://example.org' }]) {
      send({ ...request, ...malformed })
      expect(messages.at(-1).shown).toBe(false)
    }
    expect(adapter.notify).not.toHaveBeenCalled()
    adapter.notify.mockReturnValueOnce(false)
    send(request)
    expect(messages.at(-1).shown).toBe(false)
    send(request)
    expect(adapter.notify).toHaveBeenLastCalledWith('Due soon')
    expect(messages.at(-1).shown).toBe(true)
    send({ ...request, text: 'Other' })
    expect(messages.at(-1).shown).toBe(false)
    now.mockReturnValue(11000)
    send(request)
    expect(messages.at(-1).shown).toBe(false)
    now.mockReturnValue(60000)
    state.foregroundNotifications = false
    send(request)
    expect(messages.at(-1).shown).toBe(false)
    state.foregroundNotifications = true
    send(request)
    expect(messages.at(-1).shown).toBe(true)
  } finally {
    now.mockRestore()
  }
})

it('syncs an allowlisted language without resending records or changing the write base', () => {
  const { state, messages, sync, adapter } = launch({ locale: 'unsupported' })
  const initial = messages[0]
  expect(initial.locale).toBe('en')
  for (const locale of ['zh-CN', 'ja', 'ko', 'en']) {
    state.locale = locale
    sync()
    expect(messages.at(-1)).toMatchObject({ locale, root: initial.root, baseId: initial.baseId })
    expect(messages.at(-1)).not.toHaveProperty('records')
  }
  expect(adapter.commit).not.toHaveBeenCalled()
})
