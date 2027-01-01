import { attachRuntime } from './runtime.js'

// Browser and Node test host. Mock revisions are deliberately not MALT roots.
import { validateRecords, validateChanges } from './records.js'

export function initialState(records = {}) {
  validateRecords(records)
  return { root: 'mock:' + crypto.randomUUID(), records: structuredClone(records) }
}

// The storage adapter must perform this read-modify-write atomically.
export function applyCommit(state, request) {
  if (request.root !== state.root) throw Object.assign(new Error('Snapshot changed'), { code: 'STALE_SNAPSHOT' })
  validateChanges(request.changes)
  const next = { ...state.records }
  for (const edit of request.changes) {
    if (edit.delete === true) delete next[edit.path]
    else next[edit.path] = edit.value
  }
  validateRecords(next)
  if (JSON.stringify(next) === JSON.stringify(state.records)) return state
  return { root: 'mock:' + crypto.randomUUID(), records: next }
}

export function attachMock(port, { name, initial, store, writable = true, onCommit, onEditing, locale, remindersEnabled, notify }) {
  let state
  let serial = 0
  async function read() {
    const sequence = ++serial
    const next = await store.read(initial)
    if (sequence === serial) state = next
  }
  const runtime = attachRuntime(port, {
    snapshot: () => state && {
      ...state, approved: true, name, writable, status: 'Local mock', locale: locale?.(),
      foregroundNotifications: writable && remindersEnabled?.() === true
    },
    notify,
    editing: onEditing,
    async commit(data, snapshot, signal) {
      ++serial
      try {
        const next = await store.commit(data)
        if (!signal.aborted && next.root !== snapshot.root) onCommit?.()
      } finally {
        if (!signal.aborted) await read()
      }
    }
  })
  return {
    sync: runtime.sync,
    async refresh() {
      await read()
      runtime.sync()
    },
    close() {
      ++serial
      runtime.close()
    }
  }
}
