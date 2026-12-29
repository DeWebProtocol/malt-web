export const columns = [
  { id: 'todo', name: '待办' },
  { id: 'doing', name: '进行中' },
  { id: 'done', name: '已完成' }
]

export function columnOf(task) {
  if (task.done) return 'done'
  if (task.stage === 'waiting' || task.stage === 'review') return 'waiting'
  return task.inProgress ? 'doing' : 'todo'
}

// A project supplies one card per immediate child. An independent task
// without a project is a card in its own right, regardless of list.
export function boardTasks(tree, listId = '') {
  const groups = { todo: [], doing: [], done: [], waiting: [] }
  for (const root of tree.roots) {
    if (listId && root.listId !== listId) continue
    for (const card of root.children.length ? root.children : [root]) {
      const column = columnOf(card)
      groups[column === 'waiting' ? 'doing' : column].push(card)
    }
  }
  groups.waiting = tree.leaves.filter(t => (!listId || t.listId === listId) && columnOf(t) === 'waiting')
  return groups
}

export function checklist(task, expanded) {
  const rows = []
  function visit(t) {
    rows.push(t)
    if (expanded.has(t.id)) t.children.forEach(visit)
  }
  task.children.forEach(visit)
  return rows
}

export function boardMove(task, column) {
  if (!task || task.children.length || !columns.some(c => c.id === column) ||
      columnOf(task) === 'waiting' || columnOf(task) === column) return null
  if (task.blockers.length && column !== 'todo') return null
  return { completed: column === 'done', doing: column === 'doing', deferred: '' }
}

// A move and a checklist toggle use the same subtree operation. Protected
// leaves can stay put when starting work, but completion is all or nothing.
export function planBoardMove(task, from, to) {
  if (!task || from !== columnOf(task) || from === 'waiting' || from === to ||
      !columns.some(c => c.id === to)) return null
  const changes = new Map()
  let skipped = 0, count = 0
  function visit(node) {
    if (node.done && from !== 'done') return
    if (node.children.length) {
      node.children.forEach(visit)
      // A partially finished group can be explicitly parked in To do.
      // Store intent only when it differs from the normal rollup.
      if (to === 'todo' && (node.finished || node.doing)) changes.set(node.id, { doing: false })
      if (to === 'doing' && node.doing === false) changes.set(node.id, { doing: true })
      return
    }
    if (columnOf(node) === to) return
    const patch = boardMove(node, to)
    if (!patch) { skipped++; return }
    changes.set(node.id, patch)
    count++
  }
  visit(task)
  if (!changes.size || (skipped && (to === 'done' || from === 'done' || (!count && to === 'doing')))) return null
  return { changes, skipped }
}

export function applyBoardMove(state, changes) {
  return { ...state, tasks: state.tasks.map(t => changes.has(t.id) ? { ...t, ...changes.get(t.id) } : t) }
}
