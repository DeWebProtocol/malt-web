import { it } from 'node:test'
import assert from 'node:assert/strict'
import { sampleTodo } from '../src/sample.mjs'
import { buildTree, editTask, validateTodo } from '../src/model.mjs'
import { capture, everyday, workViews } from '../src/daily.mjs'
import { boardTasks } from '../src/board.mjs'
import { ordinary, projectOptions, projectScope, shortcut } from '../src/projects.mjs'

const views = state => workViews(buildTree(state.tasks),'inbox')

it('scopes board cards and graph roots by task within a list, keeping external prerequisites',()=>{
  let state = editTask(sampleTodo(),'7',{listId:'release'})
  for (const id of ['8','9']) state=editTask(state,id,{listId:'release'})
  state = validateTodo(editTask(state,'5',{dependsOn:['8']}))
  const work = views(state)
  const scoped = projectScope(work,'1')
  assert.deepEqual(scoped.roots.map(t=>t.id),['1'])
  assert.deepEqual(scoped.leaves.map(t=>t.id),['3','4','5','6'])
  assert.deepEqual(boardTasks(scoped).todo.map(t=>t.id),['5','6'])
  assert.equal(scoped.nodes.get('8').title,'修正下载链接')
  assert.deepEqual(projectScope(work,'7').roots.map(t=>t.id),['7'])
  assert.equal(projectScope(work,''),work.board)
})

it('separates ordinary board items from parent choices, including projects originally in the inbox',()=>{
  let state = capture(sampleTodo(),{listId:everyday,title:'Charge'})
  state = editTask(state,state.tasks.at(-1).id,{onBoard:true})
  state = validateTodo(capture(state,{listId:'inbox',parentId:'10',title:'Discuss'}))
  const work = views(state)
  assert.deepEqual(projectScope(work,ordinary).roots.map(t=>t.title),['Charge'])
  const options = projectOptions(work.projects.roots,state.lists)
  assert.deepEqual(options.map(o=>o.id),['1','7','10'])
  const { id, listId } = options.at(-1)
  const added = validateTodo(capture(state,{listId,parentId:id,title:'Write summary'})).tasks.at(-1)
  assert.equal(added.parentId,'10')
  assert.equal(added.priority,'inherit')
  assert.equal(added.listId,'inbox')
})

it('disambiguates root titles and prevents choosing waiting tasks as parents',()=>{
  let state = editTask(sampleTodo(),'7',{title:'发布 Studio 新版本'})
  state = capture(state,{listId:'web',title:'Review'})
  state = editTask(state,state.tasks.at(-1).id,{stage:'waiting'})
  const options = projectOptions(views(state).projects.roots,state.lists)
  assert.notEqual(options[0].label, options[1].label)
  assert.equal(options.at(-1).available,false)
})

it('handles leading capture commands and pasted titles without interpreting embedded slashes',()=>{
  assert.deepEqual(shortcut('/n'),{kind:'simple',title:''})
  assert.deepEqual(shortcut('/p  提交材料 p1'),{kind:'project',title:'提交材料 p1'})
  assert.deepEqual(shortcut('/c 整理资料'),{kind:'inbox',title:'整理资料'})
  assert.deepEqual(shortcut('/t'),{kind:'time',title:''})
  assert.deepEqual(shortcut('/d'),{kind:'date',title:''})
  assert.deepEqual(shortcut('/h 晨跑'),{kind:'habit',title:'晨跑'})
  assert.equal(shortcut('/'),null)
  assert.equal(shortcut('打开 /p'),null)
  assert.equal(shortcut('/project'),null)
  assert.equal(shortcut('https://site/path'),null)
})
