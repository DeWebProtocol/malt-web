import { addList, addTasks, editTask, moveTask } from './model.mjs'
import { shift } from './planner.mjs'

export function inboxOf(state) {
  return state.lists.find(l => l.id === 'inbox') ?? state.lists.find(l => l.name === '收集箱') ??
    { id:'inbox', name:'收集箱' }
}

export function destinations(state) {
  const inbox = inboxOf(state)
  return [inbox, ...state.lists.filter(l => l.id !== inbox.id && l.id !== everyday)]
}

// Like the inbox, this is an app destination, never a user project.
export const everyday = 'todo-everyday'
export function taskKind(t, inbox = 'inbox') {
  if (t.parentId || t.children?.length) return 'project'
  if (t.listId === everyday) return 'simple'
  if (t.listId !== inbox) return 'project'
  // Keep already scheduled work visible without rewriting older workspaces.
  return t.today || t.dueDate || t.doing || t.slots?.length || t.done ||
    ['waiting','review'].includes(t.stage) ? 'simple' : 'inbox'
}

export function workViews(tree, inbox) {
  const kind = t => taskKind(t,inbox)
  const project = t => kind(t) === 'project'
  const action = t => kind(t) !== 'inbox'
  const simple = tree.leaves.filter(t => kind(t) === 'simple')
  // Retain the full node lookup so explicit cross-project dependencies resolve.
  const projects = { ...tree, roots:tree.roots.filter(project), leaves:tree.leaves.filter(project),
    next:tree.next.filter(project) }
  const actions = { ...tree, roots:tree.roots.filter(action), leaves:tree.leaves.filter(action) }
  // Starting an ordinary action makes it visible on the board without
  // requiring a project or polluting the project tree.
  const onBoard = t => project(t) || (kind(t)==='simple' && (t.inProgress || t.onBoard))
  const board = { ...tree, roots:tree.roots.filter(onBoard), leaves:tree.leaves.filter(onBoard) }
  return { projects, actions, simple, board }
}

export function classify(state, task, listId, date = '') {
  if (listId === everyday && task.children.length) throw new Error('有子任务的事项请保留在项目中。')
  const [base,id] = destination(state,listId)
  const moved = moveTask(base,task.id,null,id)
  return date ? editTask(moved,task.id,{today:date}) : moved
}

// Only materialize a missing destination on an explicit write to it.
export function destination(state, id, name = '') {
  if (!id) {
    if (!name.trim() || name.trim()==='普通事项' || destinations(state).some(l => l.name === name.trim())) throw new Error('请填写不重复的项目名称。')
    const next = addList(state, name)
    return [next, next.lists.at(-1).id]
  }
  if (state.lists.some(l => l.id === id)) return [state,id]
  if (id === everyday) {
    let label = '普通事项'
    for (let n=2; state.lists.some(l => l.name===label); n++) label = '普通事项 '+n
    return [{ ...state, lists:[...state.lists,{id,name:label}] },id]
  }
  const inbox = inboxOf(state)
  if (id !== inbox.id) throw new Error('项目已不存在。')
  return [{ ...state, lists: [...state.lists,inbox] },id]
}

export function capture(state, { title, listId = inboxOf(state).id, parentId = null, today, name, slot }) {
  if (today && listId === inboxOf(state).id && !parentId) listId = everyday
  const [base, id] = destination(state,listId,name)
  const next = addTasks(base,{ title, listId:id, parentId, priority:parentId ? 'inherit' : 0, dueDate:null })
  if (slot) return editTask(next,next.tasks.at(-1).id,{ today:slot.day, slots:[slot] })
  return today ? editTask(next,next.tasks.at(-1).id,{ today }) : next
}

export function inboxItems(tree, id) {
  return tree.roots.filter(t => taskKind(t,id)==='inbox').reverse()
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
