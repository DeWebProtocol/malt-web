import { it } from 'node:test'
import assert from 'node:assert/strict'
import { capture, destination, inboxGroups, recordCompletions, toggleHabit, weekOf } from '../src/daily.mjs'
import { buildTree, editTask, moveTask, validateTodo } from '../src/model.mjs'
import { readTodo, todoChanges } from '../src/records.mjs'
import { project, shift } from '../src/planner.mjs'
import { sampleTodo } from '../src/sample.mjs'
import { validateRecords } from '../../dev/records.js'

const day = '2026-12-29'
const now = new Date(day+'T10:00')
const base = sampleTodo()
const lists = [...base.lists].reverse()
const blank = validateTodo({ lists, tasks:[] })

it('captures in the inbox independent of project order, and creates a missing inbox only at capture', () => {
  const state = capture(blank,{title:'Note'})
  assert.equal(state.tasks[0].listId,'inbox')
  const other = validateTodo({ lists:lists.slice(0,1), tasks:[] })
  const next = capture(other,{title:'Another'})
  assert.deepEqual(todoChanges(other,next).map(c=>c.path),['lists.json','tasks/'+next.tasks[0].id+'.json'])
  assert.equal(next.lists[1].id,'inbox')
  assert.throws(()=>destination(other,'','收集箱'))
  assert.throws(()=>destination(other,'missing'))
})

it('captures directly under an existing parent or into a new project without an intermediate task', () => {
  const next = capture(base,{title:'Test',listId:'release',parentId:'2',today:day})
  const task = buildTree(next.tasks).nodes.get(next.tasks.at(-1).id)
  assert.deepEqual(task.path,['1','2'])
  assert.equal(task.effective,2)
  assert.equal(task.today,day)
  assert.equal(todoChanges(base,next).length,1)
  const created = capture(blank,{listId:'',name:'New',title:'Plan'})
  assert.equal(created.tasks[0].listId,created.lists.at(-1).id)
  assert.equal(todoChanges(blank,created).length,2)
})

it('files a whole tree to a project root with dependencies, dates and original ids intact', () => {
  const start = editTask(base,'4',{dependsOn:['8'],slots:[{id:'am',day,start:360,duration:15}]})
  const moved = moveTask(start,'1',null,'web')
  assert.equal(todoChanges(start,moved).length,6)
  assert.deepEqual(moved.tasks.find(t=>t.id==='4'),{...start.tasks.find(t=>t.id==='4'),listId:'web'})
  assert.deepEqual(buildTree(moved.tasks).nodes.get('4').path,['1','2'])
  assert.throws(()=>moveTask(start,'1','7','inbox'))
  assert.throws(()=>moveTask(start,'1','8','web'),/循环/)
})

it('separates the inbox queue from planned work and gives an explicit tomorrow choice precedence', () => {
  const raw = capture(blank,{title:'Draft'})
  const state = capture(raw,{title:'Other',listId:'web'})
  const tree = buildTree(state.tasks)
  assert.equal(project(tree,now).picks[0].task.title,'Other')
  assert.equal(inboxGroups(tree,'inbox',day).pending.length,1)
  const tomorrow = shift(day,1)
  const planned = editTask(raw,raw.tasks[0].id,{today:tomorrow})
  const later = buildTree(planned.tasks)
  assert.equal(inboxGroups(later,'inbox',day).planned.length,1)
  assert.equal(project(later,now).picks.length,0)
  assert.equal(project(later,new Date(tomorrow+'T10:00')).today.length,1)
})

it('records only new completions, clears dates on reopen and leaves previous days intact on restore', () => {
  const next = recordCompletions(base,editTask(base,'4',{completed:true}),day)
  assert.equal(next.tasks[2].completedOn,undefined)
  assert.equal(next.tasks[3].completedOn,day)
  assert.ok(project(buildTree(next.tasks),now).today.some(t=>t.id==='4'))
  assert.equal(todoChanges(base,next).length,1)
  const reopened = recordCompletions(next,editTask(next,'4',{completed:false}),day)
  assert.deepEqual(reopened,base)
})

it('stores habit history separately, crosses year boundaries and blocks duplicate or future marks', () => {
  const habit = {id:'walk',name:'Walk',goal:3,dates:[]}
  const state = validateTodo({...blank,habits:[habit]})
  assert.equal(weekOf(day)[6],'2027-01-03')
  assert.equal(weekOf('2027-01-03')[0],'2026-12-28')
  assert.equal(toggleHabit(state,'walk','2027-01-01',day),state)
  const marked = toggleHabit(state,'walk',day,day)
  const changes = todoChanges(state,marked)
  assert.equal(changes.length,1)
  assert.equal(changes[0].path,'habits.json')
  const docs = {'lists.json':lists,'habits.json':changes[0].value}
  validateRecords(docs)
  assert.deepEqual(readTodo(docs),marked)
  assert.deepEqual(toggleHabit(marked,'walk',day,day),state)
  assert.throws(()=>validateTodo({...state,habits:[{...habit,dates:[day,day]}]}))
  assert.deepEqual(todoChanges(marked,blank),[{path:'habits.json',delete:true}])
})
