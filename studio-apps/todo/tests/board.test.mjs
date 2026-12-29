import assert from 'node:assert/strict'
import { it } from 'node:test'
import { applyBoardMove, boardMove, boardRows, boardTasks, planBoardMove } from '../src/board.mjs'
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

it('groups nested tasks by lane, retaining the parent drag target when folded', () => {
  const tree = buildTree(sampleTodo().tasks)
  const lanes = boardTasks(tree, 'release')
  const visible = (lane, hidden = []) => boardRows(tree, lanes[lane], new Set(hidden)).map(t => t.id)
  assert.deepEqual(visible('todo'), ['1','2','4','5','6'])
  assert.deepEqual(visible('todo',['2']), ['1','2','5','6'])
  assert.deepEqual(visible('todo',['1']), ['1'])
  assert.deepEqual(visible('done'), ['1','2','3'])
})

it('moves a parent across nested levels in one patch and reopens only from Done', () => {
  const state = editTask(sampleTodo(), '5', { doing:true })
  const tree = buildTree(state.tasks)
  const plan = planBoardMove(tree.nodes.get('1'), 'todo', 'done')
  assert.equal(plan.otherLane, 1)
  const after = validateTodo(applyBoardMove(state, plan.changes))
  assert.deepEqual(todoChanges(state,after).map(c => c.path), ['tasks/4.json','tasks/5.json','tasks/6.json'])
  const complete = buildTree(after.tasks)
  assert.equal(complete.nodes.get('1').done, true)
  assert.equal(planBoardMove(complete.nodes.get('1'), 'todo', 'doing'), null)
  const reopen = planBoardMove(complete.nodes.get('2'), 'done', 'todo')
  assert.deepEqual([...reopen.changes.keys()], ['3','4'])
  const restart = planBoardMove(tree.nodes.get('1'), 'todo', 'doing')
  assert.deepEqual([...restart.changes.keys()], ['4','6'])
  assert.equal(planBoardMove(tree.nodes.get('1'), 'todo', 'todo'), null)
})

it('skips protected descendants and rejects an otherwise empty group update', () => {
  let state = editTask(sampleTodo(), '4', { stage:'waiting', waitingFor:'审核' })
  state = editTask(state, '5', { stage:'review' })
  const parent = () => buildTree(state.tasks).nodes.get('1')
  const plan = planBoardMove(parent(), 'todo', 'done')
  assert.equal(plan.skipped, 2)
  assert.deepEqual([...plan.changes.keys()], ['6'])
  state = editTask(state, '6', { dependsOn:['8'] })
  assert.equal(planBoardMove(parent(), 'todo', 'doing'), null)
  assert.equal(planBoardMove(parent(), 'todo', 'done'), null)
  state = editTask(state, '5', { stage:'ready', doing:true })
  assert.equal(planBoardMove(parent(), 'todo', 'done'), null)
  assert.equal(planBoardMove(parent(), 'doing', 'done').changes.size, 1)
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
