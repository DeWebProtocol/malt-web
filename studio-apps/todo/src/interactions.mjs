// The Chinese IME may report Process for the physical backquote key.
export function commandKey(event) {
  if (event.defaultPrevented || event.isComposing || event.repeat ||
      event.ctrlKey || event.metaKey || event.altKey || event.shiftKey) return false
  if (event.code!=='Backquote' && event.key!=='`' && event.key!=='·') return false
  const field = event.target
  if (field?.isContentEditable || field?.tagName==='TEXTAREA') return false
  if (field?.tagName==='INPUT' && ['text','search','url','email','password','tel'].includes(field.type)) {
    return !field.value && !!field.closest('.entry-line')
  }
  return true
}

// Titles remain native keyboard-accessible buttons. Expand their click area
// without intercepting checkboxes, priority menus, or secondary actions.
export function openBackground(event, open, id) {
  if (!event.defaultPrevented && !event.target.closest('button, label, input, select, textarea, a, summary')) {
    open(id)
  }
}

// A native dialog's backdrop targets the dialog itself. Require the press
// and release outside, so selecting text or clicking padding never cancels.
export function dialogBackdrop() {
  let pressed
  return event => {
    const dialog = event.target
    const bounds = dialog instanceof HTMLDialogElement && dialog.getBoundingClientRect()
    const point = event.changedTouches?.[0] ?? event
    const outside = bounds && (point.clientX < bounds.left || point.clientX > bounds.right ||
      point.clientY < bounds.top || point.clientY > bounds.bottom)
    if (event.type==='pointerdown') {
      pressed = outside && event.button===0 ? dialog : null
    } else {
      if (outside && pressed===dialog && dialog.open) {
        // A tap after a touch drag may have no click. Suppress a delayed
        // synthetic click on the content exposed by dismissing the dialog.
        if (event.type==='touchend' && event.cancelable) event.preventDefault()
        if (dialog.dispatchEvent(new Event('cancel',{cancelable:true}))) dialog.close()
      }
      pressed = null
    }
  }
}

// A field left at its original display value must preserve the stored value,
// including an omitted optional field on an older record.
export function changedFields(initial, current) {
  return Object.fromEntries(Object.entries(current).filter(([key, value]) =>
    JSON.stringify(value) !== JSON.stringify(initial[key])))
}

export function deletionImpact(tree, task) {
  const tasks = [...tree.nodes.values()]
  const removed = new Set(tasks.filter(t => t.id === task.id || t.path.includes(task.id)).map(t => t.id))
  const references = tasks.filter(t => !removed.has(t.id) && t.dependsOn?.some(id => removed.has(id)))
  return { descendants: removed.size - 1, references }
}
