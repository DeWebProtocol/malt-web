// Browser and Node test host. Mock revisions are deliberately not MALT roots.
const encoder = new TextEncoder()
const pattern = /^(?:[a-z0-9_-]{1,64}\/){0,3}[a-z0-9_-]{1,64}\.json$/

function check(ok, message = 'Invalid edit', code = 'INVALID_CHANGE') {
  if (!ok) throw Object.assign(new Error(message), { code })
}

function plain(item) {
  return item && typeof item === 'object' && [Object.prototype, null].includes(Object.getPrototypeOf(item))
}

function checkRecords(records) {
  check(plain(records) && Object.keys(records).length <= 512, 'Expected up to 512 records', 'LIMIT_EXCEEDED')
  let total = 0
  for (const [path, value] of Object.entries(records)) {
    check(pattern.test(path), 'Expected a relative JSON path')
    let budget = 65536
    const text = JSON.stringify(value, (key, item) => {
      budget -= key.length + (typeof item === 'string' ? item.length : 1)
      check(budget >= 0, 'Record exceeds 64 KiB', 'LIMIT_EXCEEDED')
      check(item === null || typeof item === 'string' || Number.isFinite(item) ||
        typeof item === 'boolean' || Array.isArray(item) || plain(item), 'Expected JSON data')
      return item
    })
    const bytes = encoder.encode(text).byteLength
    check(bytes <= 65536, 'Record exceeds 64 KiB', 'LIMIT_EXCEEDED')
    total += bytes
  }
  check(total <= 4194304, 'App data exceeds 4 MiB', 'LIMIT_EXCEEDED')
}

export function initialState(records = {}) {
  checkRecords(records)
  return { root: 'mock:' + crypto.randomUUID(), records: structuredClone(records) }
}

// The storage adapter must perform this read-modify-write atomically.
export function applyCommit(state, request) {
  check(request.root === state.root, 'Snapshot changed. Refresh before retrying.', 'STALE_SNAPSHOT')
  const { changes } = request
  check(Array.isArray(changes) && changes.length > 0 && changes.length <= 512)
  const next = { ...state.records }
  const paths = new Set()
  for (const edit of changes) {
    check(plain(edit) && typeof edit.path === 'string' && pattern.test(edit.path) &&
      !paths.has(edit.path) && Object.keys(edit).length === 2)
    paths.add(edit.path)
    if (edit.delete === true) delete next[edit.path]
    else {
      check(Object.hasOwn(edit, 'value'))
      next[edit.path] = edit.value
    }
  }
  checkRecords(next)
  if (JSON.stringify(next) === JSON.stringify(state.records)) return state
  return { root: 'mock:' + crypto.randomUUID(), records: next }
}

export function attachMock(port, { name, initial, store, writable = true, onCommit, onEditing }) {
  let closed = false
  let busy = false
  let seen
  let serial = 0
  function sync(state) {
    if (closed) return
    const message = { type: 'sync', name, root: state.root, writable, busy, status: 'Local mock' }
    if (seen !== state.root) message.records = state.records
    port.postMessage(message)
    seen = state.root
  }

  async function refresh() {
    const sequence = ++serial
    const state = await store.read(initial)
    if (sequence === serial && !busy) sync(state)
  }

  port.onmessage = async ({ data }) => {
    if (closed) return
    if (data?.type === 'editing') {
      onEditing?.(data.value === true)
      return
    }
    if (data?.type !== 'commit' || typeof data.id !== 'string') return
    const reply = { type: 'result', id: data.id, ok: false }
    if (busy || !writable) {
      port.postMessage({ ...reply, code: busy ? 'BUSY' : 'READ_ONLY', error: busy ? 'Save in progress' : 'Read-only preview' })
      return
    }
    busy = true
    ++serial
    if (seen) sync({ root: seen })
    try {
      const state = await store.commit(data)
      reply.ok = true
      if (state.root !== seen) onCommit?.()
    } catch (error) {
      reply.code = typeof error.code === 'string' ? error.code : 'REJECTED'
      reply.error = error.message
    } finally {
      busy = false
      if (!closed) {
        try { await refresh() } finally { if (!closed) port.postMessage(reply) }
      }
    }
  }
  return {
    refresh,
    close() {
      closed = true
      port.close()
    }
  }
}
