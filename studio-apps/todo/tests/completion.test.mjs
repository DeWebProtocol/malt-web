import { test } from 'node:test'
import assert from 'node:assert/strict'
import { completionPlan } from '../src/completion.mjs'
import { buildTree } from '../src/model.mjs'
import { readTodo, todoChanges } from '../src/records.mjs'
import { historyDays, recordTickets } from '../src/history.mjs'
import { shift } from '../src/planner.mjs'
import { encodeRecord, recordLimit } from '../../dev/records.js'

const now = new Date(2027, 0, 1, 10)
const day = '2027-01-01'
const intent = { app:'studio.todo', action:'complete', expected:false, project:'root', task:'a',
  bucket_id:'demo', root:'b'+'a'.repeat(64), request:'93be0b20-e130-4438-80bb-f5383de7693a' }
const target = 'tasks/a.json'
const page = 'tickets/0.json'

function fixture(patch = {}) {
  const records = { 'lists.json':[{id:'inbox',name:'收集箱'}, {id:'work',name:'Work'}],
    'ui/tree-drag.json':true }
  for (const [order,[id,parentId,fields]] of [
    ['root',null,{}], ['group','root',{}], ['a','group',{doing:true,...patch}],
    ['b','group',{completed:true}], ['c','root',{dependsOn:['a']}], ['other',null,{}]
  ].entries()) records['tasks/'+id+'.json'] = { id, listId:'work', parentId, title:id,
    description:'', priority:parentId ? 'inherit' : 2, completed:false, dueDate:null, order, ...fields }
  return records
}

function apply(records, edits) {
  return { ...records, ...Object.fromEntries(edits.map(({path,value}) => [path,value])) }
}

function refuse(records, code = 'UNSAFE_COMPLETION', fields = {}) {
  assert.throws(() => completionPlan(records, { ...intent, ...fields }, now), { code, message:code })
}

test('a deterministic single leaf transition updates its ticket and never persists derived progress', () => {
  const records = fixture()
  const original = structuredClone(records)
  const plan = completionPlan(records, intent, now)
  assert.deepEqual(plan, completionPlan(records, intent, now))
  assert.deepEqual(records, original)
  assert.equal(plan.day, day)
  assert.equal(plan.title, 'a')
  assert.deepEqual(plan.changes.map(c => c.path), [target, page])
  assert.deepEqual(plan.changes[0].value, { ...records[target], completed:true, completedOn:day,
    doing:false, stage:'ready', expected:'', followUp:'', deferred:'' })
  const next = apply(records, plan.changes)
  const state = readTodo(next)
  const tree = buildTree(state.tasks)
  assert.equal(tree.nodes.get('group').finished, 2)
  assert.deepEqual(tree.nodes.get('c').blockers, [])
  assert.equal(tree.nodes.get('c').completed, false)
  assert.deepEqual(state.tickets[0].rows, [
    {id:'a', title:'a', project:'Work', status:'extra', parentId:'group'}
  ])
  assert.equal(state.tickets[0].timeZone, Intl.DateTimeFormat().resolvedOptions().timeZone)
  refuse(next, 'INELIGIBLE_TASK')
  const other = completionPlan(next, { ...intent, task:'c' }, now)
  assert.deepEqual(readTodo(apply(next, other.changes)).tickets[0].rows.map(r => r.id), ['a','c'])
})

test('a scheduled item updates the daily selection in place', () => {
  const records = fixture({today:day, todayOrder:0})
  const base = readTodo(records)
  const current = apply(records, todoChanges(base, recordTickets(base, base, day)))
  const plan = completionPlan(current, intent, now)
  const {tickets} = readTodo(apply(current, plan.changes))
  assert.equal(tickets[0].rows.length, 1)
  assert.equal(tickets[0].rows[0].status, 'done')
  current[page].at(-1).title = 'Edited elsewhere'
  refuse(current)
})

test('selection cannot cross projects or bypass inherited blockers, inbox, stage or deferral', () => {
  for (const patch of [{task:'group'}, {task:'b'}, {task:'c'}, {task:'other'}, {task:'missing'},
    {project:'group'}, {project:''}, {app:'other'}, {expected:true}, {action:'delete'}]) {
    refuse(fixture(), 'INELIGIBLE_TASK', patch)
  }
  for (const fields of [{stage:'waiting'}, {stage:'review'}, {deferred:day+'T10:01'}]) {
    refuse(fixture(fields), 'INELIGIBLE_TASK')
  }
  const expired = fixture({deferred:day+'T10:00'})
  assert.equal(completionPlan(expired, intent, now).changes[0].value.deferred, '')
  const blocked = fixture()
  blocked['tasks/group.json'].dependsOn = ['other']
  refuse(blocked, 'INELIGIBLE_TASK')
  const inbox = fixture()
  inbox['tasks/other.json'].listId = 'inbox'
  refuse(inbox, 'INELIGIBLE_TASK', {project:'other', task:'other'})
})

test('splitting an inbox item into a project makes its child an ordinary leaf', () => {
  const records = fixture()
  records['lists.json'] = records['lists.json'].slice(0,1)
  for (const [key,task] of Object.entries(records)) if (key.startsWith('tasks/')) task.listId = 'inbox'
  const plan = completionPlan(records,intent,now)
  assert.deepEqual(plan.changes.map(c => c.path), [target, page])
  assert.equal(plan.changes[0].value.listId, 'inbox')
  assert.equal(plan.changes[0].value.completedOn,day)
})

test('reject timers, focus cleanup, other dates, sealed days and a different ticket time zone', () => {
  assert.throws(() => completionPlan(fixture(), intent, new Date(NaN)), {code:'UNSAFE_COMPLETION'})
  for (const path of [target, 'tasks/other.json']) {
    const records = fixture()
    records[path].ticketFocus = {day, elapsed:0, start:+now}
    refuse(records)
    delete records[path].ticketFocus
    records[path].todayOrder = 2
    refuse(records)
  }
  refuse(fixture({today:shift(day,-1)}))
  for (const fields of [{day:shift(day,-1)}, {day:shift(day,1)}, {sealed:true}, {timeZone:'Elsewhere'}]) {
    refuse({ ...fixture(), [page]:[{ day, focus:0, partial:false, interrupted:false, ...fields }] })
  }
})

test('malformed inputs cannot receive a partial or normalizing write', () => {
  const records = fixture()
  for (const extra of [
    { 'tasks/x.json':records[target] }, { 'tickets/1.json':[] }, { [page]:[] },
    { [page]:[{day, focus:0, partial:false, interrupted:false, rows:[{id:'hidden'}]}] },
    { [page]:[{id:'a',title:'orphan'}] }, { [target]:{...records[target], dependsOn:['a']} }
  ]) refuse({ ...records, ...extra }, 'INVALID_TODO_VIEW')
})

test('refuse retention loss, a 513th record and oversized target bytes before approval', () => {
  const past = Array.from({length:historyDays}, (_,i) => ({day:shift(day, i-historyDays),
    focus:0, interrupted:false, partial:false, sealed:true}))
  const records = { ...fixture(), [page]:past }
  assert.doesNotThrow(() => encodeRecord(past))
  refuse(records)
  const full = fixture()
  for (let i = Object.keys(full).length; i < 512; i++) full['ui/'+i+'.json'] = true
  refuse(full)
  const large = fixture({ metadata:'' })
  large[target].metadata = 'x'.repeat(recordLimit - encodeRecord(large[target]).length)
  assert.equal(encodeRecord(large[target]).length, recordLimit)
  refuse(large)
})
