import { buildTree } from './model.mjs'
import { ticketTasks } from './ticket.mjs'
import { shift } from './planner.mjs'
import { inboxOf, taskKind } from './daily.mjs'
import { repeats } from './schedule.mjs'

const encoder = new TextEncoder()
export const historyDays = 365
const byteLimit = 512 * 1024

// Store each ancestor once, even when a whole branch is completed together.
// These are historical labels, never links that require a live task to exist.
function withHierarchy(ticket, state, tree) {
  const inbox = inboxOf(state).id
  const branches = new Map(ticket.branches?.map(b => [b.branch,b]))
  const rows = ticket.rows.map(row => {
    const t = tree.nodes.get(row.id)
    if (!t || row.parentId !== undefined) return row
    for (const id of t.path) {
      if (branches.has(id)) continue
      const node = tree.nodes.get(id)
      branches.set(id,{ branch:id, parentId:node.parentId, name:node.title, done:!ticket.partial && node.done })
    }
    const project = taskKind(t,inbox)==='simple' ? '普通事项' : t.listId===inbox ? '项目任务' : row.project
    return { ...row, project, parentId:t.parentId }
  })
  return branches.size ? { ...ticket, rows, branches:[...branches.values()] } : { ...ticket, rows }
}

export function snapshot(state, tree, day, partial = false, moved = new Set()) {
  const projects = new Map(state.lists.map(l => [l.id,l.name]))
  const rows = []
  function add(t,status) {
    rows.push({ id:t.id, title:t.title, project:projects.get(t.listId), status })
  }
  for (const t of ticketTasks(tree,day)) {
    const done = t.done && (!partial || t.completedOn === day)
    const status = partial ? 'unknown' : ['waiting','review'].includes(t.stage) ? t.stage : 'open'
    add(t,done ? 'done' : status)
  }
  for (const t of tree.leaves) {
    if (t.today === day) continue
    if (t.done && t.completedOn === day) add(t,'extra')
    else if (moved.has(t.id) && t.today === shift(day,1)) add(t,'moved')
  }
  const habits = state.habits.filter(h => h.dates.includes(day) || (!partial && (!h.schedule || repeats(h,day))))
    .map(h => ({ id:h.id, name:h.name, checked:h.dates.includes(day) }))
  let focus = 0, interrupted = false
  for (const {ticketFocus:timer} of state.tasks) {
    if (timer?.day !== day) continue
    focus += timer.elapsed
    interrupted ||= !!timer.start
  }
  return withHierarchy({ day, rows, habits, focus, interrupted, partial },state,tree)
}

// Keep the most recent active days. The byte budget leaves room for framing
// and record boundaries in the nine records available with 500 tasks.
function recent(tickets) {
  const result = []
  let bytes = 0
  for (const ticket of tickets.sort((a,b) => b.day.localeCompare(a.day))) {
    bytes += encoder.encode(JSON.stringify(ticket)).length
    if (bytes > byteLimit || result.length === historyDays) break
    result.push(ticket)
  }
  return result
}

// A pending snapshot is the best evidence of the day's titles and selection.
// A client that only updated tasks may also have left dated completions.
// Never infer yesterday's outcome from a task's current completed flag alone.
function addCompletions(ticket, completed, state) {
  if (!completed?.length) return ticket
  const projects = new Map(state.lists.map(l => [l.id,l.name]))
  const remaining = new Map(completed.map(t => [t.id,t]))
  const rows = ticket.rows.map(row => {
    if (!remaining.delete(row.id) || row.status === 'extra' || row.status === 'done') return row
    return { ...row, status:'done' }
  })
  for (const t of remaining.values()) {
    rows.push({ id:t.id, title:t.title, project:projects.get(t.listId), status:'extra' })
  }
  return withHierarchy({ ...ticket, rows },state,buildTree(state.tasks))
}

// Reconstruct only dates with evidence, e.g. an older workspace or a priority
// scheduled for tomorrow before closing the app for several days.
export function ticketHistory(state, today) {
  const known = new Set(state.tickets.map(t => t.day))
  const dates = new Set()
  const completed = new Map()
  const parents = new Set(state.tasks.map(t => t.parentId))
  function include(day) {
    if (day && day < today && !known.has(day)) dates.add(day)
  }
  for (const t of state.tasks) {
    include(t.today)
    if (t.completed && t.completedOn && !parents.has(t.id)) {
      include(t.completedOn)
      if (!completed.has(t.completedOn)) completed.set(t.completedOn,[])
      completed.get(t.completedOn).push(t)
    }
    include(t.ticketFocus?.day)
  }
  for (const h of state.habits) h.dates.forEach(include)
  const past = state.tickets.filter(t => t.day < today).map(ticket => {
    if (ticket.sealed) return ticket
    return { ...addCompletions(ticket,completed.get(ticket.day),state), sealed:true }
  })
  if (dates.size) {
    const tree = buildTree(state.tasks)
    for (const date of [...dates].sort().slice(-historyDays)) {
      const ticket = snapshot(state,tree,date,true)
      if (active(ticket)) past.push({ ...ticket, sealed:true })
    }
  }
  return recent(past)
}

function active(t) {
  return t.rows.length || t.habits.some(h => h.checked) || t.focus || t.interrupted
}

// Explicit backdating is the only edit to a past ticket. Renaming or
// deleting a habit later must not rewrite the names or ticks on old slips.
function correctHabits(before, after, past, today) {
  const previous = new Map(before.habits.map(h => [h.id,h]))
  const tickets = new Map(past.map(t => [t.day,t]))
  for (const h of after.habits) {
    const old = new Set(previous.get(h.id)?.dates)
    const dates = new Set(h.dates)
    for (const day of new Set([...old,...dates])) {
      const checked = dates.has(day)
      if (day >= today || old.has(day) === checked) continue
      const t = tickets.get(day) ?? { day, rows:[], habits:[], focus:0, interrupted:false, partial:true, sealed:true }
      const habits = t.habits.filter(item => item.id !== h.id)
      if (checked || !t.partial) {
        const name = t.habits.find(item => item.id === h.id)?.name ?? h.name
        habits.push({ id:h.id, name, checked })
      }
      const updated = { ...t, habits }
      if (t.partial && !active(updated)) tickets.delete(day)
      else tickets.set(day,updated)
    }
  }
  return [...tickets.values()]
}

// Reconcile before changing tasks so that the first edit after a gap cannot
// erase yesterday's evidence. A repeated check produces the same records.
export function settleTickets(state, today) {
  const tickets = [...ticketHistory(state,today), ...state.tickets.filter(t => t.day >= today)]
  if (!tickets.some(t => t.day === today)) {
    const ticket = snapshot(state,buildTree(state.tasks),today,false)
    if (active(ticket)) tickets.push(pending(ticket))
  }
  return { ...state, tickets:recent(tickets).reverse() }
}

function pending(ticket, current) {
  const timeZone = current?.timeZone ?? Intl.DateTimeFormat().resolvedOptions().timeZone
  return { ...ticket, sealed:false, timeZone }
}

// 'End today' is a checkpoint. Further work still belongs to this date.
export function recordTickets(before, after, today, end = false) {
  const past = correctHabits(before,after,ticketHistory(before,today),today)
  const current = before.tickets.find(t => t.day === today)
  const moved = new Set(before.tasks.filter(t => t.today === today).map(t => t.id))
  for (const row of current?.rows ?? []) if (row.status === 'moved') moved.add(row.id)
  const ticket = snapshot(after,buildTree(after.tasks),today,false,moved)
  const tickets = [...past,...before.tickets.filter(t => t.day > today)]
  if (current?.sealed) {
    // Travelling west can revisit a sealed date. Keep its snapshot and
    // append only explicit new completions, without reopening the ticket.
    const done = new Set(before.tasks.filter(t => t.completed).map(t => t.id))
    const late = after.tasks.filter(t => t.completed && t.completedOn === today && !done.has(t.id))
    tickets.push(addCompletions(current,late,after))
  } else if (active(ticket) || end || current) {
    tickets.push(pending(ticket,current))
  }
  return { ...after, tickets:recent(tickets).reverse() }
}

export function summarize(ticket) {
  const tasks = ticket.rows.filter(r => r.status !== 'extra')
  const extra = ticket.rows.filter(r => r.status === 'extra')
  const done = tasks.filter(r => r.status === 'done').length
  const checked = ticket.habits.filter(h => h.checked).length
  return { ...ticket, tasks, extra, done, checked }
}
