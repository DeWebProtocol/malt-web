import { ref, shallowRef, watch } from 'vue'
import { validateTodo } from './model.mjs'

// Studio accepts a change into its queue before publishing it. Keep the
// editor and the last usable undo until the verified records match.
export function useTodoEdits(props, confirm, reset) {
  const undo = shallowRef(null)
  const error = ref('')
  let pending

  watch(() => props.state, (state, previous) => {
    const snapshot = JSON.stringify(state)
    if (snapshot === JSON.stringify(previous)) return
    const submitted = pending
    pending = null
    if (submitted?.expected === snapshot) {
      undo.value = submitted.isUndo ? null : previous
      confirm(submitted.focus)
    } else {
      // Never restore a previous task tree over unrelated remote changes.
      undo.value = null
      reset()
    }
  })

  async function change(state, focus, isUndo = false) {
    if (!props.writable || props.busy) return
    error.value = ''
    try {
      const checked = validateTodo(state)
      const expected = JSON.stringify(checked)
      if (expected === JSON.stringify(props.state)) {
        confirm(focus)
        return
      }
      pending = { expected, isUndo, focus }
      await props.save(checked)
    } catch (err) {
      pending = null
      error.value = err.message
    }
  }

  return { change, undo, error }
}
