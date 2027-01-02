import { validateTodo } from './model.mjs'

// Pack oldest first so a normal edit only changes the last page. Split
// between rows, since even a single busy day can exceed 64 KiB.
function writeTickets(tickets, docs) {
  const encoder = new TextEncoder()
  let page = [], size = 2, index = 0
  function append(item) {
    const bytes = encoder.encode(JSON.stringify(item)).length + 1
    if (size + bytes > 65536) {
      docs.set('tickets/' + index++ + '.json',page)
      page = []
      size = 2
    }
    page.push(item)
    size += bytes
  }
  for (const { rows, habits, branches, ...header } of tickets) {
    append(header)
    branches?.forEach(append)
    rows.forEach(append)
    habits.forEach(append)
  }
  if (page.length) docs.set('tickets/' + index + '.json',page)
}

function readTickets(records) {
  const tickets = []
  const paths = Object.keys(records).filter(p => p.startsWith('tickets/'))
    .sort((a,b) => Number(a.slice(8,-5)) - Number(b.slice(8,-5)))
  for (const [i,path] of paths.entries()) {
    if (path !== 'tickets/' + i + '.json' || !Array.isArray(records[path])) throw new Error('历史小票分页无效。')
    for (const item of records[path]) {
      if (item?.day) tickets.push({ ...item, rows:[], habits:[] })
      else if (!tickets.length) throw new Error('历史小票缺少日期。')
      else if (item?.branch) (tickets.at(-1).branches ??= []).push(item)
      else if (item?.title) tickets.at(-1).rows.push(item)
      else tickets.at(-1).habits.push(item)
    }
  }
  return tickets
}

export function readTodo(records) {
  const tasks = []
  for (const [path, task] of Object.entries(records)) {
    if (!path.startsWith('tasks/')) continue
    if (path !== 'tasks/' + task?.id + '.json') throw new Error('任务 ID 与文件名不符。')
    tasks.push(task)
  }
  return validateTodo({ lists: records['lists.json'], tasks, habits: records['habits.json'], tickets:readTickets(records) })
}

function documents(state) {
  const { tasks, lists, habits, tickets } = validateTodo(state)
  const docs = new Map([['lists.json', lists]])
  if (habits.length) docs.set('habits.json', habits)
  for (const task of tasks) docs.set('tasks/' + task.id + '.json', task)
  writeTickets(tickets,docs)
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
