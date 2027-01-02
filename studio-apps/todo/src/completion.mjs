import { validateChanges, validateRecords } from '../../dev/records.js'
import { everyday, inboxOf, recordCompletions, workViews } from './daily.mjs'
import { recordTickets } from './history.mjs'
import { buildTree, editTask, validDay } from './model.mjs'
import { dayKey, stamp } from './planner.mjs'
import { projectScope } from './projects.mjs'
import { readTodo, todoChanges } from './records.mjs'
import { reconcileTicket } from './ticket.mjs'

function reject(code) {
  throw Object.assign(new Error(code), { code })
}

function same(a, b) {
  return JSON.stringify(a) === JSON.stringify(b)
}

function readSnapshot(records) {
  try {
    const state = readTodo(validateRecords(records))
    // readTodo unpacks pages and normalises ticket headers. Repacking must
    // not silently drop hidden fields, empty pages or nonstandard framing.
    const pages = todoChanges({ ...state, tickets:[] }, state)
    if (pages.length !== Object.keys(records).filter(p => p.startsWith('tickets/')).length ||
        pages.some(({path, value}) => !same(records[path], value))) throw new Error()
    return state
  } catch {
    reject('INVALID_TODO_VIEW')
  }
}

function select(state, intent, now) {
  if (intent?.app !== 'studio.todo' || intent.action !== 'complete' || intent.expected !== false ||
      !intent.project || !intent.task) reject('INELIGIBLE_TASK')
  const inbox = inboxOf(state).id
  const work = workViews(buildTree(state.tasks), inbox)
  if (!work.projects.roots.some(t => t.id === intent.project)) reject('INELIGIBLE_TASK')
  const task = projectScope(work, intent.project).leaves.find(t => t.id === intent.task)
  if (!task || task.listId === inbox || task.listId === everyday ||
      task.done || task.completedOn || task.blockers.length ||
      (task.stage ?? 'ready') !== 'ready' || task.deferred > stamp(now)) reject('INELIGIBLE_TASK')
  return task
}

// The trusted host verifies the envelope, installation and publication base.
// The only business input from the intent is the selected project and leaf.
// Re-run at confirmation with the new local instant and compare the full plan.
export function completionPlan(records, intent, now = new Date()) {
  if (!(now instanceof Date) || !Number.isFinite(+now)) reject('UNSAFE_COMPLETION')
  const before = readSnapshot(records)
  const day = dayKey(now)
  const target = select(before, intent, now)
  try {
    const current = before.tickets.find(t => t.day === day)
    if (!validDay(day) || before.tasks.some(t => t.ticketFocus?.start) ||
        before.tickets.some(t => t.day > day) || current?.sealed ||
        (current?.timeZone && current.timeZone !== Intl.DateTimeFormat().resolvedOptions().timeZone) ||
        (current && todoChanges(before, recordTickets(before, before, day)).length)) {
      throw new Error()
    }

    // Mirror TodoApp.finish and change. Never toggle: a replay against a
    // completed leaf must fail even if another client reuses the request.
    const patch = { completed:true, doing:false, stage:'ready', deferred:'', expected:'', followUp:'' }
    const edited = editTask(before, target.id, patch)
    const updated = reconcileTicket(recordCompletions(before, edited, day), now)
    const after = recordTickets(before, updated, day)
    const others = state => state.tickets.filter(t => t.day !== day)
    const row = after.tickets.find(t => t.day === day)?.rows.find(r => r.id === target.id)
    if (!same(others(before), others(after)) || row?.status !== (target.today === day ? 'done' : 'extra')) {
      throw new Error()
    }

    const changes = todoChanges(before, after)
    validateChanges(changes)
    const path = 'tasks/' + target.id + '.json'
    const task = changes.find(change => change.path === path)
    if (!same(task?.value, { ...records[path], ...patch, completedOn:day }) || changes.length < 2 ||
        changes.some(c => c.delete || (c.path !== path && !/^tickets\/\d+\.json$/.test(c.path)))) {
      throw new Error()
    }
    // Check the exact pages the host will write, including record limits
    // and the combined snapshot size. Never truncate a ticket to make it fit.
    const next = { ...records }
    for (const change of changes) next[change.path] = change.value
    if (todoChanges(readTodo(validateRecords(next)), after).length) throw new Error()
    return { title:target.title, day, changes }
  } catch {
    reject('UNSAFE_COMPLETION')
  }
}
