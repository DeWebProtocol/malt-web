// Titles remain native keyboard-accessible buttons. Expand their click area
// without intercepting checkboxes, priority menus, or secondary actions.
export function openBackground(event, open, id) {
  if (!event.defaultPrevented && !event.target.closest('button, label, input, select, textarea, a, summary')) {
    open(id)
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
