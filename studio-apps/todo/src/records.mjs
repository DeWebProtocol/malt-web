import { validateTodo } from './model.mjs'

export function readTodo(records) {
  const tasks = []
  for (const [path, task] of Object.entries(records)) {
    if (!path.startsWith('tasks/')) continue
    if (path !== 'tasks/' + task?.id + '.json') throw new Error('任务 ID 与文件名不符。')
    tasks.push(task)
  }
  return validateTodo({ lists: records['lists.json'], tasks, habits: records['habits.json'] })
}

function documents(state) {
  const { tasks, lists, habits } = validateTodo(state)
  const docs = new Map([['lists.json', lists]])
  if (habits.length) docs.set('habits.json', habits)
  for (const task of tasks) docs.set('tasks/' + task.id + '.json', task)
  return docs
}

// Submit one edit for the whole tree operation, including bulk splits,
// subtree removal, and undo. Derived progress never rewrites the parent.
export function todoChanges(before, after) {
  const prev = documents(before)
  const next = documents(after)
  const changes = []
  for (const [path, value] of next) {
    if (JSON.stringify(prev.get(path)) !== JSON.stringify(value)) changes.push({ path, value })
  }
  for (const path of prev.keys()) {
    if (!next.has(path)) changes.push({ path, delete: true })
  }
  return changes
}
