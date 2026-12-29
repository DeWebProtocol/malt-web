import { computed, ref, shallowRef, watch } from 'vue'
import { validateTodo } from './model.mjs'

function same(a, b) {
  if (a === b) return true
  if (!a || !b || typeof a !== 'object' || typeof b !== 'object' || Array.isArray(a) !== Array.isArray(b)) return false
  const keys = Object.keys(a)
  return keys.length === Object.keys(b).length && keys.every(key => Object.hasOwn(b, key) && same(a[key], b[key]))
}

// Render the latest edit immediately. Keep only one batch in flight
// and diff the latest local tree against its verified snapshot on the next save.
export function useTodoEdits(props, applied, reset, editing = () => false) {
  const state = shallowRef(props.state)
  const undo = shallowRef(null)
  const error = ref('')
  const failure = ref('')
  const conflict = ref(false)
  const pending = shallowRef(null)
  const dirty = computed(() => !!pending.value || !same(state.value, props.state))
  let submitting = false

  function discard() {
    state.value = props.state
    undo.value = null
    failure.value = ''
    conflict.value = false
    reset()
  }

  function reconcile(verified, previous) {
    const expected = pending.value
    pending.value = null
    if (same(verified, expected) || same(verified, state.value)) {
      failure.value = ''
      conflict.value = false
    } else if (expected || editing() || !same(state.value, previous)) {
      // Keep the local work visible, but never replay it over another writer.
      conflict.value = true
      failure.value = '远端任务已变化。本页修改尚未保存，请先复制需要保留的内容。'
      undo.value = null
      if (!editing()) reset()
    } else {
      discard()
    }
  }

  // A single sync may change both records and busy. Reconcile records first.
  watch([() => props.state, () => props.busy, () => props.writable],
    ([verified, busy, writable], [previous, wasBusy]) => {
      if (!same(verified, previous)) reconcile(verified, previous)
      if (busy) return
      if (wasBusy && pending.value && !submitting) {
        pending.value = null
        if (dirty.value) failure.value = '未能确认保存，请检查 Studio 中的写入结果。'
      }
      if (!writable && !pending.value && dirty.value && !failure.value) {
        failure.value = '当前为只读，本页修改尚未保存。'
      }
      flush()
    }
  )

  async function flush() {
    if (submitting || pending.value || props.busy || !props.writable || failure.value || !dirty.value) return
    const batch = state.value
    pending.value = batch
    submitting = true
    try {
      // Admission alone does not confirm a write. The matching snapshot can
      // arrive either before the reply (local preview) or later (Studio).
      await props.save(batch)
    } catch (err) {
      if (pending.value === batch) {
        pending.value = null
        if (dirty.value) failure.value = err.message || '保存失败。'
      }
    } finally {
      submitting = false
      if (!pending.value) flush()
    }
  }

  function retry() {
    if (conflict.value || props.busy || !props.writable) return
    failure.value = ''
    return flush()
  }

  function change(next, focus, isUndo = false) {
    if (!props.writable || conflict.value) return
    error.value = ''
    try {
      const checked = validateTodo(next)
      if (!same(checked, state.value)) {
        undo.value = isUndo ? null : state.value
        state.value = checked
        if (!dirty.value) failure.value = ''
      }
      applied(focus)
      return flush()
    } catch (err) {
      error.value = err.message
    }
  }

  // Maintenance uses the same root and confirmation queue as edits, but
  // must never dismiss a draft, take over undo or change navigation.
  function maintain(project) {
    if (!props.writable || props.busy || dirty.value || failure.value || conflict.value || editing()) return
    try {
      const next = project(state.value)
      if (same(next, state.value)) return
      state.value = validateTodo(next)
      return flush()
    } catch (err) {
      error.value = err.message
    }
  }

  return { state, change, maintain, undo, error, dirty, failure, conflict, retry, discard }
}
