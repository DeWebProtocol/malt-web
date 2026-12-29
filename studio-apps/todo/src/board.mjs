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
