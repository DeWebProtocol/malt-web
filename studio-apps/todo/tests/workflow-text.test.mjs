import assert from 'node:assert/strict'
import { readFileSync, readdirSync } from 'node:fs'
import test from 'node:test'
import { parse } from 'vue/compiler-sfc'
import { everyday } from '../src/daily.mjs'
import { dateLabel } from '../src/planner.mjs'
import { sampleTodo } from '../src/sample.mjs'
import { scheduleLabel } from '../src/schedule.mjs'
import { duration, ticketTime, ticketSummary } from '../src/ticket.mjs'
import { errorKey, listName, taskDate, taskLabel, ticketProjects, translations } from '../src/task-text.mjs'

const languages = ['zh-CN','en','ja','ko']
const translate = locale => (key, params) => taskLabel(locale,key,params)

test('every display message has all translations with the same interpolation arguments', () => {
  const args = s => [...s.matchAll(/\{\w+\}/g)].map(m => m[0]).sort()
  for (const [key,row] of Object.entries(translations)) {
    assert.equal(row.length,3,key)
    for (const translation of row) {
      assert.ok(translation.trim(),key)
      assert.deepEqual(args(translation),args(key),key)
    }
  }
  assert.equal(taskLabel('fr','保存习惯'),'Save habit')
  assert.equal(taskLabel('en','constructor'),'constructor')
  assert.equal(taskLabel('en','已添加 {n} 项至「{target}」',{n:3,target:'$& {n} 习惯'}),
    'Added to “$& {n} 习惯” · 3')
})

test('Vue controls and error messages use the catalog, including accessibility text', () => {
  const root = new URL('../src/',import.meta.url)
  for (const name of readdirSync(root)) {
    if (!name.endsWith('.vue') && !name.endsWith('.mjs')) continue
    if (['agent.mjs','AgentReview.vue'].includes(name)) continue // Separate CLI and review copy.
    const source = readFileSync(new URL(name,root),'utf8')
    for (const [,key] of source.matchAll(/\b(?:tr|new Error)\('([^']+)'/g)) {
      if (/\p{Script=Han}/u.test(key)) assert.ok(Object.hasOwn(translations,key),name+' · '+key)
    }
    if (!name.endsWith('.vue')) continue
    const { descriptor, errors } = parse(source,{filename:name})
    assert.deepEqual(errors,[],name)
    function check(node) {
      if (node.type === 2) assert.doesNotMatch(node.content,/\p{Script=Han}/u,name)
      for (const attr of node.props ?? []) {
        if (attr.type === 6 && ['aria-label','title','placeholder','label'].includes(attr.name)) {
          assert.doesNotMatch(attr.value.content,/\p{Script=Han}/u,name)
        }
      }
      for (const child of node.children ?? []) check(child)
    }
    check(descriptor.template.ast)
  }
})

test('time, weekdays, ticket totals and status labels follow the locale without changing stored times', () => {
  const habit = { schedule:{days:[1,3],start:1380,duration:60} }
  const expected = [
    ['每周一、三','1 小时 30 分','1 项待验收 · 1 项待跟进'],
    ['Weekly · Mon, Wed','1 hr 30 min','In review · 1 · Follow-ups · 1'],
    ['毎週月、水','1 時間 30 分','確認待ち 1 件 · フォロー待ち 1 件'],
    ['매주 월, 수','1시간 30분','검토 중 1개 · 후속 확인 1개']
  ]
  const model = {day:'2027-01-04', waiting:[{stage:'review'},{stage:'waiting',followUp:'2027-01-04T08:00'}]}
  for (const [i,locale] of languages.entries()) {
    const tr = translate(locale)
    const format = (d,opt) => taskDate(locale,d,opt)
    const [days,elapsed,alerts] = expected[i]
    assert.equal(scheduleLabel(habit,tr),days+' · 23:00–00:00')
    assert.equal(duration(90,tr),elapsed)
    assert.equal(ticketSummary({leaves:[]},model,new Date('2027-01-04T12:00'),tr).alert,alerts)
    assert.equal(ticketTime({done:true},{events:[]},tr),tr('已完成'))
    assert.equal(format('2027-01-04T01:30'),format('2027-01-04')+' 01:30')
    assert.equal(dateLabel('2027-01-07',model.day,format),format('2027-01-07',{month:'numeric',day:'numeric'}))
  }
})

test('only application labels are translated and SDK errors do not leak raw details', () => {
  const tr = translate('en')
  const reserved = {id:everyday, name:'普通事项'}
  const project = {id:'custom', name:'普通事项'}
  assert.equal(listName(project,tr),'普通事项')
  assert.equal(listName(reserved,tr),'Other tasks')
  const state = {lists:[reserved,project]}
  const ticket = {rows:[{id:'a',project:'普通事项',title:'保存习惯'}]}
  const original = structuredClone(ticket)
  const nodes = new Map()
  assert.equal(ticketProjects(ticket,state,{nodes},tr).get('普通事项'),'普通事项')
  nodes.set('a',{listId:everyday})
  assert.equal(ticketProjects(ticket,state,{nodes},tr).get('普通事项'),'Other tasks')
  nodes.set('a',{listId:'custom'})
  assert.equal(ticketProjects(ticket,state,{nodes},tr).get('普通事项'),'普通事项')
  assert.deepEqual(ticket,original)
  assert.equal(sampleTodo(tr).tasks[0].title,'Release a new version of Studio')
  for (const locale of languages) {
    for (const code of ['READ_ONLY','DISCONNECTED','STALE_SNAPSHOT','INVALID_CHANGE','BUSY','LIMIT_EXCEEDED','UNKNOWN']) {
      const key = errorKey({code,message:'raw detail'},'保存失败。')
      assert.ok(Object.hasOwn(translations,key))
      assert.doesNotMatch(taskLabel(locale,key),/raw detail/)
    }
  }
})
