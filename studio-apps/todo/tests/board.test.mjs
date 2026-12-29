import assert from 'node:assert/strict'
import { it } from 'node:test'
import { boardMove, boardTasks } from '../src/board.mjs'
import { buildTree, editTask, validateTodo } from '../src/model.mjs'
import { sampleTodo } from '../src/sample.mjs'
import { todoChanges, readTodo } from '../src/records.mjs'
import { project } from '../src/planner.mjs'

it('moves several leaves independently and round trips them without writing aggregate parents', () => {
  const before = sampleTodo()
  const start = buildTree(before.tasks)
  assert.equal(boardTasks(start).doing.length, 0)
  assert.equal(boardTasks(start, 'release').todo.length, 3)
  assert.equal(boardMove(start.nodes.get('2'),'doing'), null)
  let state = before
  for (const id of ['4','5']) state = editTask(state, id, boardMove(start.nodes.get(id), 'doing'))
  assert.deepEqual(todoChanges(before,state).map(c => c.path),['tasks/4.json','tasks/5.json'])
  const records = { 'lists.json':state.lists, ...Object.fromEntries(state.tasks.map(t => ['tasks/'+t.id+'.json', t])) }
  const tree = buildTree(readTodo(records).tasks)
  assert.equal(tree.nodes.get('2').inProgress, true)
  assert.equal(boardTasks(tree).doing.length, 2)
  assert.equal(boardMove(tree.nodes.get('4'),'doing'), null)
  const after = buildTree(editTask(state, '4', boardMove(tree.nodes.get('4'),'done')).tasks)
  assert.equal(after.nodes.get('2').done, true)
  assert.equal(after.nodes.get('2').inProgress, false)
  assert.equal(boardTasks(after).doing[0].id,'5')
  assert.equal(boardMove(after.nodes.get('4'),'todo').completed,false)
  assert.equal(boardMove(after.nodes.get('4'),'doing').doing,true)
})

it('respects blockers and the waiting and acceptance workflow', () => {
  let state = editTask(sampleTodo(),'1',{dependsOn:['8']})
  state = editTask(state,'9',{stage:'waiting'})
  state = editTask(state,'10',{stage:'review'})
  const tree = buildTree(state.tasks)
  assert.deepEqual(boardTasks(tree).waiting.map(t=>t.id),['9','10'])
  for (const id of ['4','9','10']) {
    for (const dest of ['doing','done']) assert.equal(boardMove(tree.nodes.get(id),dest),null)
  }
  assert.throws(() => validateTodo(editTask(state,'5',{doing:'yes'})))
})

it('includes an active task scheduled for later in Now without changing its schedule', () => {
  const slot = { day:'2030-03-10', start:640, duration:25, id:'next' }
  const state = editTask(sampleTodo(),'10',{slots:[slot], deferred:'2030-03-10T09:00'})
  const now = new Date(2030,2,10,8,0)
  const choice = state => project(buildTree(state.tasks),now).picks.find(p => p.task.id === '10')
  assert.equal(choice(state),undefined)
  const active = editTask(state,'10',boardMove(buildTree(state.tasks).nodes.get('10'),'doing'))
  assert.match(choice(active).reason,/进行中/)
  assert.deepEqual(choice(active).task.slots,[slot])
})
