import { it } from 'node:test'
import assert from 'node:assert/strict'
import { execution, todaySections } from '../src/execution.mjs'
import { calendarBlocks, calendarPeriod, shiftMonth, clockInput, timeline, habitEvents, rangeBetween, repeats, timeRange } from '../src/schedule.mjs'
import { capture, classify, everyday, inboxItems, toggleHabit, workViews } from '../src/daily.mjs'
import { boardTasks } from '../src/board.mjs'
import { sampleTodo } from '../src/sample.mjs'
import { editTask, buildTree, validateTodo } from '../src/model.mjs'
import { project } from '../src/planner.mjs'
import { todoChanges, readTodo } from '../src/records.mjs'

const day = '2026-12-30'

it('uses Monday weeks across year boundaries and calendar months of varying lengths',()=>{
  assert.deepEqual(calendarPeriod(day,'day'),{ first:day, count:1 })
  assert.deepEqual(calendarPeriod('2027-01-03','week'),{ first:'2026-12-28', count:7 })
  assert.deepEqual(calendarPeriod('2027-01-04','week'),{ first:'2027-01-04', count:7 })
  assert.deepEqual(calendarPeriod('2024-02-29','month'),{ first:'2024-02-01', offset:3, count:29 })
  assert.deepEqual(calendarPeriod('2026-12-31','month'),{ first:'2026-12-01', offset:1, count:31 })
})

it('keeps the cursor inside the chosen month, including leap years and the supported date bounds',()=>{
  assert.equal(shiftMonth('2026-12-31',1),'2027-01-31')
  assert.equal(shiftMonth('2024-03-31',-1),'2024-02-29')
  assert.equal(shiftMonth('2024-02-29',12),'2025-02-28')
  assert.equal(shiftMonth('0001-01-01',-1),'0001-01-01')
  assert.equal(shiftMonth('9999-12-31',1),'9999-12-31')
})

it('fits the visible schedule, preserving five-minute pointer positions and day boundaries',()=>{
  const events = [{start:505,duration:20},{start:1050,duration:40}]
  const axis = timeline(events,356)
  assert.deepEqual([axis.start,axis.end],[480,1140])
  for (let m=480; m<=1140; m+=5) assert.equal(axis.at(axis.y(m)),m)
  assert.equal(axis.at(-50),480)
  assert.equal(axis.at(400),1140)
  const bounds = (events,full=false)=>{
    const {start,end}=timeline(events,220,full)
    return [start,end]
  }
  assert.deepEqual(bounds(events,true),[0,1440])
  assert.deepEqual(bounds([]),[480,1200])
  assert.deepEqual(bounds([{start:0,duration:5}]),[0,180])
  assert.deepEqual(bounds([{start:1435,duration:5}]),[1260,1440])
})

it('keeps short events readable and in separate lanes when their labels overlap',()=>{
  const events = [{start:0,duration:5},{start:1430,duration:5},{start:1435,duration:5}]
  const axis = timeline(events,210)
  const blocks = calendarBlocks(events,axis)
  assert.deepEqual(blocks.map(b=>[b.start,b.col,b.width]),[[0,0,1],[1430,0,2],[1435,1,2]])
  assert.ok(blocks.every(b=>b.height>=40 && b.top>=0 && b.top+b.height<=axis.height))
})
const now = new Date(day+'T10:00')
const blank = validateTodo({ lists:sampleTodo().lists,tasks:[] })
const habit = {id:'walk',name:'Walk',goal:5,dates:[],schedule:{from:day,days:[1,2,3,4,5],start:720,duration:30}}
function groups(state) {
  const { actions, simple } = workViews(buildTree(state.tasks),'inbox')
  return execution(project(actions,now,'normal',simple),state.habits,now)
}

it('normalizes concise clock input and rejects values outside a local day',()=>{
  for (const input of ['930','0930','9:30','09：30',' 09:30 ']) assert.equal(clockInput(input),'09:30')
  assert.equal(clockInput('0'),'00:00')
  assert.equal(clockInput('23'),'23:00')
  for (const input of ['','24','24:00','23:60','9:3','10060','noon']) assert.equal(clockInput(input),'')
  assert.deepEqual(timeRange(clockInput('2345'),clockInput('0000')),{start:1425,duration:15})
})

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

it('shows scheduled work and habits chronologically across priority and availability groups',()=>{
  let state = capture({...blank,habits:[habit]},{title:'High p1',today:day})
  state = capture(state,{title:'Later',slot:{day,id:'later',start:950,duration:60}})
  state = capture(state,{title:'Blocked',slot:{day,id:'blocked',start:550,duration:30}})
  state = editTask(state,state.tasks.at(-1).id,{dependsOn:[state.tasks[0].id]})
  state = capture(state,{title:'Current',slot:{day,id:'now',start:590,duration:20}})
  state = capture(state,{title:'Low p3',today:day})
  const list = todaySections(groups(state))
  assert.deepEqual(list.scheduled.map(r=>r.task.title),['Blocked','Current','Walk','Later'])
  assert.deepEqual(list.untimed.map(r=>r.task.title),['High','Low'])
  assert.equal(list.scheduled[1].active,true)
  const finished = todaySections(groups(toggleHabit(state,habit.id,day,day)))
  assert.deepEqual(finished.done.map(r=>r.task.title),['Walk'])
  assert.equal(finished.scheduled.length,3)
})

it('keeps inbox items outside the today count until assigned and shows a multi-slot task once',()=>{
  let state = capture(blank,{title:'Plan'})
  const [pending] = inboxItems(buildTree(state.tasks),'inbox')
  assert.deepEqual(todaySections(groups(state)),{scheduled:[],untimed:[],done:[]})
  state = classify(state,pending,everyday,day)
  assert.equal(inboxItems(buildTree(state.tasks),'inbox').length,0)
  assert.deepEqual(todaySections(groups(state)).untimed.map(r=>r.task.id),[pending.id])
  state = editTask(state,pending.id,{slots:[
    {day,id:'earlier',start:500,duration:25},{day,id:'next',start:640,duration:25}
  ]})
  const list = todaySections(groups(state))
  assert.deepEqual(list.scheduled.map(r=>r.slot.id),['next'])
  assert.equal(list.untimed.length,0)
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
