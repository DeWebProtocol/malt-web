import { it } from 'node:test'
import assert from 'node:assert/strict'
import { sampleTodo } from '../src/sample.mjs'
import { buildTree, editTask, validateTodo } from '../src/model.mjs'
import { project } from '../src/planner.mjs'
import { readTodo, todoChanges } from '../src/records.mjs'
import { chooseTasks, focusTime, reconcileTicket, ticketSummary, ticketTasks, ticketTime, toggleFocus } from '../src/ticket.mjs'

const day = '2026-12-29'
const now = new Date(day+'T10:00')
const later = new Date(+now + 90000)
const base = editTask(sampleTodo(),'4',{dueDate:day,slots:[{id:'am',day,start:600,duration:25}]})
const tree = state => buildTree(state.tasks)
const choose = (state,ids) => chooseTasks(state,tree(state),day,ids)
const ids = state => ticketTasks(tree(state),day).map(t => t.id)
const selected = choose(base,['4','8','6'])

it('selects across projects without implicitly picking a deadline or scheduled event', () => {
  const model = project(tree(base),now)
  assert.ok(model.today.some(t => t.id==='4'))
  assert.deepEqual(ticketSummary(tree(base),model,now).items,[])
  assert.deepEqual(ids(selected),['4','8','6'])
  const moved = choose(selected,['8','4','6'])
  assert.deepEqual(ids(moved),['8','4','6'])
  assert.equal(choose(moved,ids(moved)),moved)
  const docs = {'lists.json':base.lists,...Object.fromEntries(base.tasks.map(t=>['tasks/'+t.id+'.json',t]))}
  const writes = todoChanges(base,moved)
  assert.equal(writes.length,3)
  for (const {path,value} of writes) docs[path] = value
  assert.deepEqual(ids(readTodo(docs)),['8','4','6'])
  const removed = reconcileTicket(choose(moved,['8','6']),now)
  assert.deepEqual(removed.tasks.find(t=>t.id==='4'),{...base.tasks.find(t=>t.id==='4'),today:''})
  assert.equal(ticketTasks(tree(removed),'2026-12-30').length,0)
})

it('projects progress, duration, appointment and only actionable follow-ups from the same snapshot', () => {
  let state = editTask(selected,'8',{completed:true})
  state = editTask(state,'5',{stage:'waiting',followUp:day+'T10:05'})
  state = editTask(state,'9',{stage:'review'})
  state = editTask(state,'10',{stage:'waiting',expected:day+'T09:00'})
  const t = tree(state), model = project(t,now)
  const ticket = ticketSummary(t,model,now)
  assert.equal(ticket.finished,1)
  assert.equal(ticket.remaining,50)
  assert.equal(ticketTime(ticket.items[0],model),'10:00')
  assert.equal(ticket.alert,'1 项待验收 · 1 项待跟进')
})

it('tracks explicit focus time, permits only one timer and stops on completion, removal or handoff', () => {
  const active = toggleFocus(selected,tree(selected).nodes.get('6'),now)
  assert.equal(project(tree(active),now).picks[0].task.id,'6')
  assert.equal(toggleFocus(active,tree(active).nodes.get('8'),later),active)
  for (const patch of [{completed:true},{today:''},{stage:'waiting'},{doing:false}]) {
    const state = validateTodo(reconcileTicket(editTask(active,'6',patch),later))
    const task = tree(state).nodes.get('6')
    assert.equal(task.ticketFocus.start,0)
    assert.equal(focusTime(task,day,+later + 10000),90000)
    assert.equal(focusTime(task,'2026-12-30',+later),0)
  }
  const paused = toggleFocus(active,tree(active).nodes.get('6'),later)
  const resumed = toggleFocus(paused,tree(paused).nodes.get('6'),new Date(+later+30000))
  assert.equal(focusTime(tree(resumed).nodes.get('6'),day,+later+40000),100000)
  assert.throws(()=>validateTodo(editTask(selected,'4',{todayOrder:-1})))
  assert.throws(()=>validateTodo(editTask(selected,'4',{ticketFocus:{day,elapsed:-1,start:0}})))
})
