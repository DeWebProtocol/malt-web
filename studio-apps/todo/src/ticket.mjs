import { checkAt, clock, dayKey, estimate, stamp } from './planner.mjs'
import { interpolate } from './interpolate.mjs'

export function duration(minutes, tr = interpolate) {
  if (minutes < 60) return tr('{n} 分钟',minutes)
  return tr('{n} 小时',Math.floor(minutes/60)) + (minutes%60 ? ' '+tr('{n} 分',minutes%60) : '')
}

// A ticket is an explicit selection. Deadlines and calendar events alone
// appear in the Today view without changing the user's list of priorities.
export function ticketTasks(tree, day) {
  // Finishing a future priority early must not earn another completion
  // on the originally planned date.
  return tree.leaves.filter(t => t.today === day && !(t.done && t.completedOn < day))
    .sort((a,b) => (a.todayOrder ?? Infinity) - (b.todayOrder ?? Infinity) || a.order - b.order)
}

export function ticketSummary(tree, model, now, tr = interpolate) {
  const items = ticketTasks(tree,model.day)
  const finished = items.filter(t => t.done).length
  const reviews = model.waiting.filter(t => t.stage === 'review').length
  const follow = model.waiting.filter(t => t.stage === 'waiting' && checkAt(t) && checkAt(t) <= stamp(now)).length
  const alert = [reviews && tr('{n} 项待验收',reviews), follow && tr('{n} 项待跟进',follow)].filter(Boolean).join(' · ')
  const remaining = items.reduce((m,t) => t.done ? m : m + estimate(t),0)
  return { items, finished, alert, remaining }
}

export function ticketTime(t, day, tr = interpolate) {
  const slots = day.events.filter(s => s.task.id === t.id)
  if (t.done) return tr('已完成')
  if (t.blockers.length) return tr('等待前置任务')
  if (t.stage === 'waiting') return tr('等待结果')
  if (t.stage === 'review') return tr('待验收')
  if (!slots.length) return duration(estimate(t),tr)
  return clock(slots[0].start) + (slots.length > 1 ? ' '+tr('等 {n} 段',slots.length) : '')
}

export function chooseTasks(state, tree, day, ids) {
  const current = ticketTasks(tree,day).map(t => t.id)
  if (current.length === ids.length && current.every((id,i) => id === ids[i])) return state
  const rank = new Map(ids.map((id,i) => [id,i]))
  const previous = new Set(current)
  return { ...state, tasks:state.tasks.map(t => {
    if (rank.has(t.id)) return { ...t, today:day, todayOrder:rank.get(t.id) }
    if (previous.has(t.id)) return { ...t, today:'' }
    return t
  }) }
}

export function focusTime(t, day, now) {
  const timer = t.ticketFocus
  if (timer?.day !== day) return 0
  return timer.elapsed + (timer.start ? Math.max(0,now - timer.start) : 0)
}

export function toggleFocus(state, t, now) {
  const day = dayKey(now)
  const running = t.ticketFocus?.day === day && t.ticketFocus.start
  if (!running && (t.done || t.children.length || t.blockers.length || (t.stage && t.stage !== 'ready') ||
      t.today !== day || state.tasks.some(task => task.ticketFocus?.day === day && task.ticketFocus.start))) return state
  return { ...state, tasks:state.tasks.map(item => {
    if (item.id !== t.id) return item
    const ticketFocus = { day, elapsed:focusTime(item,day,+now), start:running ? 0 : +now }
    return { ...item, ticketFocus, doing:true, deferred:'' }
  }) }
}

// Close the timer in the same write as a completion, split, handoff or
// removal from today's selection, including edits made outside the ticket.
export function reconcileTicket(state, now) {
  const day = dayKey(now)
  const parents = new Set(state.tasks.map(t => t.parentId))
  return { ...state, tasks:state.tasks.map(t => {
    const timer = t.ticketFocus
    const stopped = timer?.day === day && timer.start && (t.today !== day || t.completed ||
      !t.doing || parents.has(t.id) || (t.stage && t.stage !== 'ready'))
    if (!stopped && (t.today || t.todayOrder === undefined)) return t
    const next = { ...t }
    if (stopped) next.ticketFocus = { day, elapsed:focusTime(t,day,+now), start:0 }
    if (!t.today) delete next.todayOrder
    return next
  }) }
}
