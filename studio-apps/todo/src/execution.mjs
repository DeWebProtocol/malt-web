import { minute, checkAt, stamp } from './planner.mjs'
import { habitEvents } from './schedule.mjs'

// One row per actionable leaf, including the work inherited from a
// scheduled parent. A reserved future time is not a recommendation to start.
export function execution(model, habits, now) {
  const time = minute(now)
  const groups = { ready:[], later:[], blocked:[], done:[] }
  const picks = new Map(model.picks.map(p=>[p.task.id,p]))
  const items = new Set([...model.today,...model.picks.map(p=>p.task)])
  for (const t of items) {
    const pick = picks.get(t.id)
    const slots = model.events.filter(e=>e.task.id===t.id || t.path.includes(e.task.id))
    const active = slots.find(s=>s.start<=time && s.start+s.duration>time)
    const slot = active || slots.find(s=>s.start>time) || slots.at(-1)
    const later = !t.inProgress && !active && slots.length && slots.every(s=>s.start>time)
    const waiting = t.stage==='waiting' && (!checkAt(t) || checkAt(t)>stamp(now))
    const group = t.done ? 'done' : t.blockers.length || waiting ? 'blocked' :
      later || t.deferred>stamp(now) ? 'later' : 'ready'
    groups[group].push({ task:t, slot, active:!!active, pick })
  }
  for (const slot of habitEvents(habits,model.day)) {
    const active = slot.start<=time && slot.start+slot.duration>time
    const group = slot.task.done ? 'done' : slot.start>time ? 'later' : 'ready'
    groups[group].push({task:slot.task,slot,habit:slot.habit,active})
  }
  const rank = r => r.task.ticketFocus?.day===model.day && r.task.ticketFocus.start ? 0 :
    r.active ? 1 : 1 + (r.task.effective || 4)
  groups.ready.sort((a,b)=>rank(a)-rank(b) || (b.pick?.score??0)-(a.pick?.score??0))
  groups.later.sort((a,b)=>(a.slot?.start??1440)-(b.slot?.start??1440))
  return groups
}

// Sort the agenda independently of the priority and energy ranking. Keep
// the same actionable row when a task has multiple slots or inherits one.
export function todaySections({ ready, later, blocked, done }) {
  const scheduled = [], untimed = []
  for (const row of [...ready,...later,...blocked]) {
    if (row.slot) scheduled.push(row)
    else untimed.push(row)
  }
  scheduled.sort((a,b)=>a.slot.start-b.slot.start || b.slot.duration-a.slot.duration)
  return { scheduled, untimed, done }
}
