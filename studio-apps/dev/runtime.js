import { hasFields, validateChanges } from './records.js'

// Studio application API 1 boundary. Only this module sends data to an app.
// The adapter owns session identity, persistence and user approval.
const errors = Object.freeze({
  READ_ONLY: 'This session is read-only.',
  BUSY: 'A save is already in progress.',
  STALE_SNAPSHOT: 'Refresh this snapshot before saving.',
  INVALID_CHANGE: 'Invalid change request.',
  LIMIT_EXCEEDED: 'Application data exceeds limits.',
  REJECTED: 'Studio rejected this change. Check the Bucket status.'
})

export function capabilities(state, adapter) {
  const readable =
    state?.approved === true &&
    typeof state.root === 'string' &&
    state.root.length > 0 &&
    state.records != null &&
    typeof state.records === 'object' &&
    !Array.isArray(state.records)
  return {
    'data.read': readable,
    'data.write': readable && state.writable === true && typeof adapter.commit === 'function',
    'session.editing': readable && typeof adapter.editing === 'function',
    'links.confirm': readable && typeof adapter.confirmLink === 'function',
    'notifications.foreground': readable && state.foregroundNotifications === true && typeof adapter.notify === 'function'
  }
}

function validId(id) {
  return typeof id === 'string' && id.length > 0 && id.length <= 64
}

export function attachRuntime(port, adapter) {
  let closed = false
  let saving = false
  let confirming = false
  let lastRoot, lastRevision, baseId
  const lifetime = new AbortController()
  function send(message) {
    if (!closed) port.postMessage(message)
  }
  function close() {
    if (closed) return
    closed = true
    lifetime.abort()
    port.onmessage = null
    port.onmessageerror = null
    port.close()
    adapter.editing?.(false)
  }
  function sync() {
    if (closed) return
    const state = adapter.snapshot()
    if (!state && !lastRoot) return // Initial storage read
    const grants = capabilities(state, adapter)
    if (!grants['data.read']) return close()
    const { root, records } = state
    if (root !== lastRoot || state.revision !== lastRevision) baseId = crypto.randomUUID()
    lastRevision = state.revision
    const name = typeof state.name === 'string' ? state.name : ''
    const status = typeof state.status === 'string' ? state.status : ''
    const message = {
      type: 'sync',
      baseId,
      root,
      name,
      locale: ['zh-CN', 'ja', 'ko'].includes(state.locale) ? state.locale : 'en',
      status,
      busy: Boolean(state.busy || saving),
      writable: grants['data.write'],
      externalLinks: grants['links.confirm'],
      foregroundNotifications: grants['notifications.foreground']
    }
    if (root !== lastRoot) message.records = records
    send(message)
    lastRoot = root
  }

  async function commit(data, state, grants) {
    if (!validId(data.id)) return
    const reply = { type: 'result', id: data.id, ok: false }
    const fail = (code) => send({ ...reply, code, error: errors[code] })
    if (!grants['data.write']) return fail('READ_ONLY')
    if (saving || state.busy) return fail('BUSY')
    const guarded = Object.hasOwn(data, 'baseId')
    if (data.root !== state.root || data.root !== lastRoot || state.revision !== lastRevision ||
        (guarded && data.baseId !== baseId)) return fail('STALE_SNAPSHOT')
    if (!hasFields(data, ['id', 'type', 'root', 'changes', ...(guarded ? ['baseId'] : [])])) return fail('INVALID_CHANGE')
    try {
      validateChanges(data.changes)
    } catch (error) {
      return fail(error.code === 'LIMIT_EXCEEDED' ? error.code : 'INVALID_CHANGE')
    }
    saving = true
    sync()
    try {
      const { type, id, root, changes } = data
      await adapter.commit({ type, id, root, changes }, state, lifetime.signal)
      reply.ok = true
    } catch (error) {
      // Never reflect raw adapter messages, stack traces or arbitrary codes.
      reply.code = typeof error?.code === 'string' && Object.hasOwn(errors, error.code) ? error.code : 'REJECTED'
      reply.error = errors[reply.code]
    } finally {
      saving = false
      sync()
      send(reply)
    }
  }

  async function openExternal(data, state, grants) {
    if (!validId(data.id)) return
    const answer = (approved) => send({ type: 'externalResult', id: data.id, approved })
    if (
      !grants['links.confirm'] ||
      confirming ||
      !hasFields(data, ['id', 'type', 'url']) ||
      typeof data.url !== 'string' ||
      data.url.length > 2048
    )
      return answer(false)
    confirming = true
    try {
      answer((await adapter.confirmLink(data.url, lifetime.signal)) === true)
    } catch {
      answer(false)
    } finally {
      confirming = false
    }
  }

  function editing(data, state, grants) {
    if (!grants['session.editing'] || !hasFields(data, ['type', 'value']) || typeof data.value !== 'boolean')
      return
    adapter.editing(data.value && grants['data.write'])
  }

  let previousNotice = ''
  let deliveredAt = -Infinity
  function notify(data, state, grants) {
    if (!validId(data.id)) return
    const reply = (shown) => send({ type: 'notificationResult', id: data.id, shown })
    if (!grants['notifications.foreground'] || !hasFields(data, ['id', 'type', 'text']) ||
        typeof data.text !== 'string' || data.text.length > 180 || !data.text.trim() ||
        /[\u0000-\u001f\u007f-\u009f\u2028-\u202e\u2066-\u2069]/u.test(data.text)) return reply(false)
    const text = data.text.trim()
    const now = performance.now()
    if (now - deliveredAt < (previousNotice === text ? 60000 : 10000)) return reply(false)
    try {
      if (adapter.notify(text) !== true) return reply(false)
      previousNotice = text
      deliveredAt = now
      reply(true)
    } catch {
      reply(false)
    }
  }

  const commands = new Map([
    ['notify', notify],
    ['commit', commit],
    ['editing', editing],
    ['openExternal', openExternal]
  ])
  port.onmessageerror = close
  port.onmessage = ({ data }) => {
    if (closed || !data || typeof data !== 'object' || Array.isArray(data)) return
    const command = commands.get(data.type)
    if (!command) return
    const state = adapter.snapshot()
    const grants = capabilities(state, adapter)
    if (!grants['data.read']) return close()
    return command(data, state, grants)
  }
  sync()
  return { sync, close }
}
