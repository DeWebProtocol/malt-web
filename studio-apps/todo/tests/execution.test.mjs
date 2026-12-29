import { it } from 'node:test'
import assert from 'node:assert/strict'
import { execution } from '../src/execution.mjs'
import { habitEvents, rangeBetween, repeats, timeRange } from '../src/schedule.mjs'
import { capture, everyday, toggleHabit, workViews } from '../src/daily.mjs'
import { boardTasks } from '../src/board.mjs'
import { sampleTodo } from '../src/sample.mjs'
import { editTask, buildTree, validateTodo } from '../src/model.mjs'
import { project } from '../src/planner.mjs'
import { todoChanges, readTodo } from '../src/records.mjs'

const day = '2026-12-30'
const now = new Date(day+'T10:00')
const blank = validateTodo({ lists:sampleTodo().lists,tasks:[] })
const habit = {id:'walk',name:'Walk',goal:5,dates:[],schedule:{from:day,days:[1,2,3,4,5],start:720,duration:30}}
function groups(state) {
  const { actions, simple } = workViews(buildTree(state.tasks),'inbox')
  return execution(project(actions,now,'normal',simple),state.habits,now)
}

it('selects the same interval in either direction and clamps clicks at midnight',()=>{
  assert.deepEqual(rangeBetween(day,710,660),rangeBetween(day,660,710))
  assert.deepEqual(rangeBetween(day,710,660),{day,start:660,duration:50})
  assert.equal(rangeBetween(day,1440,1440).duration,5)
  assert.deepEqual(timeRange('23:55','00:00'),{start:1435,duration:5})
  assert.throws(()=>timeRange('10:00','09:00'))
  assert.throws(()=>timeRange('','12:30'))
})

it('projects recurring habits without generating task records and tracks each day independently',()=>{
  const state = validateTodo({...blank,habits:[habit]})
  assert.equal(repeats(habit,'2026-12-29'),false)
  assert.equal(repeats(habit,'2027-01-02'),false)
  assert.equal(groups(state).later[0].slot.start,720)
  assert.equal(groups(state).ready.length,0)
  const done = toggleHabit(state,habit.id,day,day)
  assert.equal(groups(done).done[0].task.title,'Walk')
  assert.equal(habitEvents(done.habits,'2027-01-04')[0].task.done,false)
  assert.equal(done.tasks.length,0)
  assert.deepEqual(todoChanges(state,done).map(t=>t.path),['habits.json'])
  assert.deepEqual(readTodo({'lists.json':state.lists,'habits.json':done.habits}),done)
  assert.throws(()=>validateTodo({...blank,habits:[{...habit,schedule:{...habit.schedule,start:1435}}]}))
  assert.throws(()=>validateTodo({...blank,habits:[{...habit,schedule:{...habit.schedule,days:[1,1,1,2,3]}}]}))
})

it('puts active appointments before priority, defers future slots and ranks by effective priority',()=>{
  let state = capture(blank,{title:'Low p3',listId:everyday,today:day})
  state = capture(state,{title:'High p1',listId:everyday,today:day})
  state = capture(state,{title:'Later p1',listId:everyday,today:day,slot:{day,id:'future',start:690,duration:30}})
  assert.deepEqual(groups(state).ready.map(r=>r.task.title),['High','Low'])
  assert.equal(groups(state).later[0].task.title,'Later')
  state = capture(state,{title:'Now',listId:everyday,today:day,slot:{day,id:'now',start:595,duration:45}})
  assert.equal(groups(state).ready[0].task.title,'Now')
  const started = editTask(state,state.tasks[0].id,{doing:true,onBoard:true})
  const { board,projects } = workViews(buildTree(started.tasks),'inbox')
  assert.deepEqual(boardTasks(board).doing.map(t=>t.title),['Low'])
  assert.equal(projects.roots.length,0)
})

it('finds dated descendants once and keeps unscheduled project work and inbox notes out',()=>{
  const sample = sampleTodo()
  const state = {...sample,tasks:sample.tasks.map(t=>({...t,dueDate:null}))}
  const planned = editTask(state,'2',{today:day,slots:[{day,id:'slot',start:550,duration:65}]})
  const today = groups(planned)
  assert.deepEqual(today.ready.map(r=>r.task.id),['4'])
  assert.equal(today.ready[0].slot.id,'slot')
  assert.equal(today.ready[0].task.effective,1)
  const later = groups(editTask(planned,'4',{today:'2027-01-01'}))
  assert.equal(later.ready.length,0)
})
