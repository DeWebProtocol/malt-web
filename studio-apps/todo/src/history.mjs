import { buildTree } from './model.mjs'
import { ticketTasks } from './ticket.mjs'
import { shift } from './planner.mjs'

const encoder = new TextEncoder()
export const historyDays = 365
const byteLimit = 512 * 1024

function snapshot(state, tree, day, partial, moved = new Set()) {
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
  const habits = state.habits.filter(h => !partial || h.dates.includes(day))
    .map(h => ({ id:h.id, name:h.name, checked:h.dates.includes(day) }))
  let focus = 0, interrupted = false
  for (const {ticketFocus:timer} of state.tasks) {
    if (timer?.day !== day) continue
    focus += timer.elapsed
    interrupted ||= !!timer.start
  }
  return { day, rows, habits, focus, interrupted, partial }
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

// Reconstruct only dates with evidence, e.g. an older workspace or a priority
// scheduled for tomorrow before closing the app for several days.
export function ticketHistory(state, today) {
  const past = state.tickets.filter(t => t.day < today)
  const known = new Set(past.map(t => t.day))
  const dates = new Set()
  function include(day) {
    if (day && day < today && !known.has(day)) dates.add(day)
  }
  for (const t of state.tasks) {
    include(t.today)
    include(t.completedOn)
    include(t.ticketFocus?.day)
  }
  for (const h of state.habits) h.dates.forEach(include)
  if (dates.size) {
    const tree = buildTree(state.tasks)
    for (const date of [...dates].sort().slice(-historyDays)) {
      const ticket = snapshot(state,tree,date,true)
      if (active(ticket)) past.push(ticket)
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
      const t = tickets.get(day) ?? { day, rows:[], habits:[], focus:0, interrupted:false, partial:true }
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

// Capture the current day in the task write itself. Midnight changes which
// dates are read-only, without depending on an open tab or a background job.
export function recordTickets(before, after, today, end = false) {
  const past = correctHabits(before,after,ticketHistory(before,today),today)
  const current = before.tickets.find(t => t.day === today)
  const moved = new Set(before.tasks.filter(t => t.today === today).map(t => t.id))
  for (const row of current?.rows ?? []) if (row.status === 'moved') moved.add(row.id)
  const ticket = snapshot(after,buildTree(after.tasks),today,false,moved)
  const tickets = [...past,...before.tickets.filter(t => t.day > today)]
  if (active(ticket) || end || current) tickets.push(ticket)
  return { ...after, tickets:recent(tickets).reverse() }
}

export function summarize(ticket) {
  const tasks = ticket.rows.filter(r => r.status !== 'extra')
  const extra = ticket.rows.filter(r => r.status === 'extra')
  const done = tasks.filter(r => r.status === 'done').length
  const checked = ticket.habits.filter(h => h.checked).length
  return { ...ticket, tasks, extra, done, checked }
}
