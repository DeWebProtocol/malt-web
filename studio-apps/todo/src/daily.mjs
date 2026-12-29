import { addList, addTasks, editTask } from './model.mjs'
import { shift } from './planner.mjs'

export function inboxOf(state) {
  return state.lists.find(l => l.id === 'inbox') ?? state.lists.find(l => l.name === '收集箱') ??
    { id:'inbox', name:'收集箱' }
}

export function destinations(state) {
  const inbox = inboxOf(state)
  return [inbox, ...state.lists.filter(l => l.id !== inbox.id)]
}

// Only materialize a missing inbox on an explicit write to it.
export function destination(state, id, name = '') {
  if (!id) {
    if (!name.trim() || destinations(state).some(l => l.name === name.trim())) throw new Error('请填写不重复的项目名称。')
    const next = addList(state, name)
    return [next, next.lists.at(-1).id]
  }
  if (state.lists.some(l => l.id === id)) return [state,id]
  const inbox = inboxOf(state)
  if (id !== inbox.id) throw new Error('项目已不存在。')
  return [{ ...state, lists: [...state.lists,inbox] },id]
}

export function capture(state, { title, listId = inboxOf(state).id, parentId = null, today, name }) {
  const [base, id] = destination(state,listId,name)
  const next = addTasks(base,{ title, listId:id, parentId, priority:parentId ? 'inherit' : 0, dueDate:null })
  return today ? editTask(next,next.tasks.at(-1).id,{ today }) : next
}

export function inboxGroups(tree, id, day) {
  const groups = { pending:[], planned:[], done:[] }
  for (const t of tree.roots) {
    if (t.listId !== id) continue
    const planned = t.today >= day || t.dueDate || t.slots?.length || t.doing ||
      ['waiting','review'].includes(t.stage)
    groups[t.done ? 'done' : planned ? 'planned' : 'pending'].unshift(t)
  }
  return groups
}

export function weekOf(day) {
  const monday = shift(day,-((new Date(day+'T12:00').getDay()+6)%7))
  return Array.from({length:7},(_,i)=>shift(monday,i))
}

export function toggleHabit(state, id, date, today) {
  if (date > today) return state
  return { ...state, habits:state.habits.map(h => {
    if (h.id !== id) return h
    const dates = h.dates.includes(date) ? h.dates.filter(d => d !== date) : [...h.dates,date].sort()
    return { ...h, dates }
  }) }
}

// Record real completion transitions only. Opening an older workspace, moving
// a subtree or undoing an operation must not fabricate completion history.
export function recordCompletions(before, after, day) {
  const previous = new Map(before.tasks.map(t => [t.id,t.completed]))
  return { ...after, tasks:after.tasks.map(t => {
    if (previous.get(t.id) === t.completed) return t
    if (t.completed) return { ...t, completedOn:day }
    if (!t.completedOn) return t
    const next = { ...t }
    delete next.completedOn
    return next
  }) }
}
