import { it } from 'node:test'
import assert from 'node:assert/strict'
import { recordTickets, settleTickets, summarize, ticketHistory } from '../src/history.mjs'
import { editTask, validateTodo } from '../src/model.mjs'
import { readTodo, todoChanges } from '../src/records.mjs'
import { completedGroups } from '../src/completed.mjs'
import { capture, everyday } from '../src/daily.mjs'
import { shift } from '../src/planner.mjs'
import { sampleTodo } from '../src/sample.mjs'
import { toggleHabit } from '../src/daily.mjs'
import { validateRecords } from '../../dev/records.js'

const day = '2026-12-31'
const tomorrow = shift(day,1)
const base = { ...sampleTodo(), habits:[{id:'walk',name:'Walk',goal:3,dates:[]}] }
const picked = recordTickets(base,editTask(base,'4',{today:day}),day)
const blank = validateTodo({ lists:base.lists, tasks:[] })
function roundtrip(state) {
  const records = Object.fromEntries(todoChanges(blank,state).map(c => [c.path,c.value]))
  records['lists.json'] ??= base.lists
  validateRecords(records)
  assert.deepEqual(readTodo(records),validateTodo(state))
  return records
}

it('archives the last saved day without an end action, a midnight write or empty days', () => {
  const next = editTask(picked,'8',{ completed:true,completedOn:day })
  const marked = recordTickets(picked,toggleHabit(next,'walk',day,day),day)
  const saved = readTodo(roundtrip(marked))
  assert.deepEqual(ticketHistory(saved,day),[])
  const later = shift(day,5)
  const past = ticketHistory(saved,later)
  assert.equal(past.length,1)
  const t = summarize(past[0])
  assert.equal(t.checked,1)
  assert.equal(t.extra[0].id,'8')
  assert.equal(t.tasks[0].status,'open')
  const changed = recordTickets(saved,{ ...saved, tasks:[],habits:[] },later)
  assert.deepEqual(ticketHistory(changed,later),past)
  assert.equal(changed.tickets.length,1)
  roundtrip(changed)
})

it('keeps a single daily ticket through manual end, rescheduling, additional edits and undo', () => {
  const ended = recordTickets(picked,picked,day,true)
  assert.deepEqual(ended,picked)
  const moved = recordTickets(ended,editTask(ended,'4',{today:tomorrow}),day)
  const saved = recordTickets(moved,moved,day,true)
  assert.equal(saved.tickets.length,1)
  assert.equal(saved.tickets[0].rows[0].status,'moved')
  const restored = recordTickets(saved,editTask(saved,'4',{today:day}),day)
  assert.deepEqual(restored.tickets,picked.tickets)
  const finished = recordTickets(saved,editTask(saved,'4',{title:'Updated',completed:true,completedOn:tomorrow}),tomorrow)
  assert.equal(finished.tickets[1].rows[0].status,'done')
  assert.deepEqual(finished.tickets[0],{ ...saved.tickets[0], sealed:true })
  const docs = roundtrip(finished)
  for (const {path,value} of todoChanges(finished,saved)) docs[path]=value
  assert.deepEqual(readTodo(docs),validateTodo(saved))
  assert.equal(recordTickets(blank,blank,day,true).tickets.length,1)
})

it('reconstructs missing dates before edits without assuming a later completion happened earlier', () => {
  const old = editTask(base,'4',{today:day,completed:true,completedOn:tomorrow})
  const later = shift(day,4)
  const past = ticketHistory(old,later)
  assert.deepEqual(past.map(t=>t.day),[tomorrow,day])
  assert.ok(past.every(t=>t.partial))
  assert.equal(past[1].rows[0].status,'unknown')
  assert.equal(past[0].rows[0].status,'extra')
  assert.deepEqual(ticketHistory(recordTickets(old,blank,later),later),past)
  assert.deepEqual(old.tickets,[])
})

it('only counts confirmed focus time when the last timer ran past midnight', () => {
  const timed = recordTickets(picked,editTask(picked,'4',{ticketFocus:{day,elapsed:60000,start:+new Date(day+'T15:00')}}),day)
  const [ticket] = ticketHistory(timed,tomorrow)
  assert.equal(ticket.focus,60000)
  assert.equal(ticket.interrupted,true)
  assert.equal(timed.tasks.find(t=>t.id==='4').completed,false)
})

it('corrects an explicit backdated habit check without rewriting the rest of the slip', () => {
  const changed = recordTickets(picked,toggleHabit(picked,'walk',day,tomorrow),tomorrow)
  assert.equal(changed.tickets[0].habits[0].checked,true)
  assert.deepEqual(changed.tickets[0].rows,picked.tickets[0].rows)
  const back = recordTickets(changed,toggleHabit(changed,'walk',day,tomorrow),tomorrow)
  assert.deepEqual(back.tickets,settleTickets(picked,tomorrow).tickets)
})

it('bounds archive pages even with 500 tasks, splits large days and rejects bad pages', () => {
  const tasks = Array.from({length:500},(_,i)=>({ ...base.tasks[7],id:String(i),parentId:null,title:'写'.repeat(140),today:day }))
  const large = recordTickets(blank,{ ...base,tasks },day)
  const next = recordTickets(large,{ ...large,tasks:tasks.map(t=>({...t,today:tomorrow})) },tomorrow)
  const later = shift(tomorrow,1)
  const full = recordTickets(next,{ ...next,tasks:tasks.map(t=>({...t,today:later})) },later)
  const docs = roundtrip(full)
  assert.ok(docs['tickets/1.json'])
  assert.ok(Object.keys(docs).length<=511)
  assert.ok(full.tickets.length<3)
  assert.equal(full.tickets.at(-1).rows.length,500)
  assert.throws(()=>readTodo({...docs,'tickets/0.json':null}),/小票/)
  assert.throws(()=>validateTodo({...full,tickets:[...full.tickets,...full.tickets]}),/小票/)
})

it('creates one pending ticket for unplanned completions and seals once on the next local day', () => {
  const first = recordTickets(base,editTask(base,'8',{completed:true,completedOn:day}),day)
  const next = recordTickets(first,editTask(first,'4',{completed:true,completedOn:day}),day)
  assert.equal(next.tickets.length,1)
  assert.equal(next.tickets[0].timeZone,Intl.DateTimeFormat().resolvedOptions().timeZone)
  assert.equal(next.tickets[0].sealed,false)
  assert.equal(summarize(next.tickets[0]).extra.length,2)
  assert.deepEqual(todoChanges(next,settleTickets(next,day)),[])
  const sealed = settleTickets(next,tomorrow)
  assert.equal(sealed.tickets[0].sealed,true)
  assert.deepEqual(todoChanges(next,sealed).map(c=>c.path),['tickets/0.json'])
  const reloaded = readTodo(roundtrip(sealed))
  assert.deepEqual(todoChanges(reloaded,settleTickets(reloaded,shift(day,15))),[])
  assert.deepEqual(reloaded.tasks,validateTodo(next).tasks)
})

it('seals older snapshots and recovers missing dates in one pass, including other writers', () => {
  const old = structuredClone(picked)
  delete old.tickets[0].sealed
  delete old.tickets[0].timeZone
  old.habits[0].dates = [shift(day,-7),tomorrow]
  const changed = editTask(old,'4',{title:'New',completed:true,completedOn:day})
  const saved = settleTickets(changed,shift(day,8))
  assert.deepEqual(saved.tickets.map(t=>t.day),[shift(day,-7),day,tomorrow])
  assert.ok(saved.tickets.every(t=>t.sealed))
  assert.equal(saved.tickets[1].rows[0].status,'done')
  assert.equal(saved.tickets[1].rows[0].title,picked.tickets[0].rows[0].title)
  assert.equal(todoChanges(changed,saved).length,1)
  assert.deepEqual(settleTickets(saved,shift(day,9)),saved)
  assert.deepEqual(settleTickets(blank,day),blank)
  roundtrip(saved)
})

it('preserves a sealed date during a clock rollback, appending only new completions', () => {
  const sealed = settleTickets(picked,tomorrow)
  const renamed = recordTickets(sealed,editTask(sealed,'4',{title:'Other'}),day)
  assert.deepEqual(renamed.tickets,sealed.tickets)
  const added = recordTickets(renamed,editTask(renamed,'8',{completed:true,completedOn:day}),day)
  assert.equal(added.tickets.length,1)
  assert.equal(added.tickets[0].sealed,true)
  assert.equal(added.tickets[0].rows.length,2)
  assert.deepEqual(added.tickets[0].rows[0],sealed.tickets[0].rows[0])
  assert.deepEqual(settleTickets(added,tomorrow),added)
})

it('groups planned, unplanned and ordinary completions once and keeps their original hierarchy', () => {
  const first = capture(picked,{title:'Charge',listId:everyday})
  let next = first
  for (const id of ['4','5','6',first.tasks.at(-1).id]) {
    next = editTask(next,id,{completed:true,completedOn:day})
  }
  const saved = recordTickets(picked,next,day)
  const {lines,count} = completedGroups(saved.tickets[0])
  assert.equal(count,4)
  assert.deepEqual(lines.map(t=>t.group || t.name || t.title),
    ['版本发布','发布 Studio 新版本','完善登录流程','验证手机登录','测试窄屏布局','整理发布说明','普通事项','Charge'])
  assert.equal(lines[1].done,true)
  assert.equal(lines[3].status,'done')
  assert.equal(lines[4].status,'extra')
  const later = recordTickets(saved,editTask(saved,'1',{title:'Changed'}),tomorrow)
  const reopened = readTodo(roundtrip(later))
  assert.deepEqual(completedGroups(reopened.tickets[0]),{lines,count})
  const deleted = recordTickets(reopened,blank,shift(day,3))
  assert.deepEqual(completedGroups(deleted.tickets[0]),{lines,count})
})

it('counts an early completion only on the actual day even with a later execution date', () => {
  const planned = capture(blank,{title:'Charge',listId:everyday,today:tomorrow})
  const done = recordTickets(planned,editTask(planned,planned.tasks[0].id,{completed:true,completedOn:day}),day)
  const reopened = settleTickets(done,tomorrow)
  assert.equal(reopened.tickets.length,1)
  assert.equal(reopened.tickets[0].day,day)
  assert.equal(completedGroups(reopened.tickets[0]).count,1)
})
