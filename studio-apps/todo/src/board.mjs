export const columns = [
  { id: 'todo', name: '待办' },
  { id: 'doing', name: '进行中' },
  { id: 'done', name: '已完成' }
]

// Waiting and review have their own actions. Never bypass them by dragging.
export function columnOf(task) {
  if (task.done) return 'done'
  if (task.stage === 'waiting' || task.stage === 'review') return 'waiting'
  return task.inProgress ? 'doing' : 'todo'
}

export function boardTasks(tree, listId = '') {
  const groups = { todo: [], doing: [], done: [], waiting: [] }
  for (const t of tree.leaves) {
    if (!listId || t.listId === listId) groups[columnOf(t)].push(t)
  }
  return groups
}

export function boardMove(task, column) {
  if (!task || task.children.length || !columns.some(c => c.id === column) ||
      columnOf(task) === 'waiting' || columnOf(task) === column) return null
  if (task.blockers.length && column !== 'todo') return null
  return { completed: column === 'done', doing: column === 'doing', deferred: '' }
}

// Leaves are already in depth-first order. A parent appears once in every
// lane containing some of its work, without increasing the task counts.
export function boardRows(tree, leaves, collapsed) {
  const rows = []
  const seen = new Set()
  for (const leaf of leaves) {
    for (const id of leaf.path) {
      if (!seen.has(id)) {
        rows.push(tree.nodes.get(id))
        seen.add(id)
      }
      if (collapsed.has(id)) break
    }
    if (!leaf.path.some(id => collapsed.has(id))) rows.push(leaf)
  }
  return rows
}

// Moving a live group includes all its open work. Only a deliberate drag
// from Done reopens completed leaves. Never patch derived parent progress.
export function planBoardMove(task, from, to) {
  if (!task || from === to || !columns.some(c => c.id === from) || !columns.some(c => c.id === to)) return null
  const changes = new Map()
  let skipped = 0, otherLane = 0
  function visit(node) {
    if (node.children.length) return node.children.forEach(visit)
    const current = columnOf(node)
    if (current === to || node.done !== (from === 'done')) return
    const patch = boardMove(node, to)
    if (!patch) { skipped++; return }
    if (current !== from) otherLane++
    changes.set(node.id, patch)
  }
  visit(task)
  // Never let dragging a blocked group affect only work in another lane.
  if (changes.size === otherLane) return null
  return { changes, skipped, otherLane }
}

export function applyBoardMove(state, changes) {
  return { ...state, tasks: state.tasks.map(t => changes.has(t.id) ? { ...t, ...changes.get(t.id) } : t) }
}
