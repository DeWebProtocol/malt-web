import { it } from 'node:test'
import assert from 'node:assert/strict'
import { readPage } from '../src/routes.mjs'
import { sampleTodo } from '../src/sample.mjs'
import { buildTree, editTask, validateTodo, removeSubtree } from '../src/model.mjs'
import { readTodo, todoChanges } from '../src/records.mjs'
import { agenda, estimate, layout, project, shift } from '../src/planner.mjs'
import { validateRecords } from '../../dev/records.js'
import '../src/upgrade.mjs'

const now = new Date('2026-12-29T09:15')
const day = '2026-12-29'
const slot = { day, id:'meeting', start:570, duration:25 }
function plan(...items) {
  const { lists, tasks } = sampleTodo()
  return validateTodo({ lists, tasks: items.map((t,i) => ({
    ...tasks[0], id:'t'+i, order:i, priority:0, dueDate:null, title:'Task '+i, ...t
  })) })
}
const view = (s, energy) => project(buildTree(s.tasks), now, energy)

it('opens Today first and protects deep work when there is room for it', () => {
  assert.equal(readPage('').view,'today')
  assert.equal(readPage('#/now').view,'today')
  const state = plan({ title:'写论文', priority:1 }, { title:'回复邮件' }, {})
  assert.equal(estimate(state.tasks[0]),60)
  assert.equal(view(state).picks[0].task.id,'t0')
  assert.equal(view(state,'low').picks[0].task.id,'t1')
  const busy = view(editTask(state,'t2',{slots:[slot]}))
  assert.equal(busy.gap,15)
  assert.deepEqual(busy.picks.map(p=>p.task.id),['t1','t0'])
  const active = view(editTask(state,'t2',{slots:[{...slot,start:550}]}))
  assert.equal(active.picks[0].task.id,'t2')
  assert.ok(active.picks[0].current)
})

it('distinguishes waiting, follow-up, delivery, acceptance and a deliberate deferral', () => {
  const state = plan({stage:'waiting'}, {stage:'waiting',expected:day+'T10:00'},
    {stage:'waiting',followUp:day+'T09:15'}, {stage:'review'}, {deferred:day+'T09:30'})
  const current = view(state)
  assert.equal(current.waiting.length,4)
  assert.deepEqual(current.picks.map(p=>p.action),['跟进','验收'])
  assert.equal(view(editTask(state,'t2',{followUp:day+'T10:00'})).picks[0].task.id,'t3')
  assert.equal(view(editTask(state,'t3',{completed:true})).waiting.length,3)
})

it('validates dependencies through subtrees and unlocks children only after completion', () => {
  const state = plan({dependsOn:['t2']}, {parentId:'t0'}, {}, {parentId:'t2'})
  assert.deepEqual(view(state).picks.map(p=>p.task.id),['t3'])
  assert.equal(view(editTask(state,'t3',{completed:true})).picks[0].task.id,'t1')
  assert.throws(()=>validateTodo(editTask(state,'t3',{dependsOn:['t0']})),/循环/)
  assert.throws(()=>validateTodo(editTask(state,'t0',{dependsOn:['t1']})),/循环/)
  assert.throws(()=>validateTodo(removeSubtree(state,'t2')),/前置任务/)
})

it('moves one slot independently and allocates lanes for concurrent tasks', () => {
  const s = plan({slots:[slot,{...slot,id:'second',start:580}]}, {slots:[{...slot,start:595}]})
  const events = agenda(buildTree(s.tasks),day)
  assert.deepEqual(layout(events).map(e=>[e.col,e.width]),[[0,2],[1,2],[0,2]])
  const moved = editTask(s,'t0',{slots:[{...slot,day:shift(day,1)},s.tasks[0].slots[1]]})
  assert.equal(todoChanges(s,moved).length,1)
  assert.equal(view(moved).events.length,2)
  for (const invalid of [{start:1439},{duration:0},{day:'2026-02-30'},{start:3.2}]) {
    assert.throws(()=>plan({slots:[{...slot,...invalid}]}))
  }
})

it('validates existing snapshots without rewriting records and retains extension fields', () => {
  const state = plan({extra:'preserve',dependsOn:['t1'],slots:[slot]}, {})
  const records = { 'lists.json':state.lists, ...Object.fromEntries(state.tasks.map(t=>['tasks/'+t.id+'.json',t])) }
  const copy = structuredClone(records)
  globalThis.migrate(copy,1,2)
  assert.deepEqual(copy,records)
  const before = readTodo(copy)
  const [change] = todoChanges(before,editTask(before,'t0',{title:'Edited'}))
  assert.deepEqual(change.value,{...state.tasks[0],title:'Edited'})
  assert.throws(()=>globalThis.migrate({},1,2))
  const full = plan(...Array.from({length:500},()=>({})))
  validateRecords({'lists.json':full.lists,...Object.fromEntries(full.tasks.map(t=>['tasks/'+t.id+'.json',t]))})
})
