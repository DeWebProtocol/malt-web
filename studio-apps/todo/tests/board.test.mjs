import assert from 'node:assert/strict'
import { it } from 'node:test'
import { applyBoardMove, boardMove, checklist, boardTasks, planBoardMove } from '../src/board.mjs'
import { buildTree, editTask, validateTodo } from '../src/model.mjs'
import { sampleTodo } from '../src/sample.mjs'
import { todoChanges, readTodo } from '../src/records.mjs'
import { project } from '../src/planner.mjs'

it('moves several leaves independently and round trips them without writing aggregate parents', () => {
  const before = sampleTodo()
  const start = buildTree(before.tasks)
  assert.deepEqual(boardTasks(start).doing.map(t => t.id), ['2'])
  assert.equal(boardTasks(start, 'release').todo.length, 2)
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

it('shows exactly one card per direct project child and keeps independent tasks', () => {
  const state = sampleTodo()
  const tree = buildTree(state.tasks)
  const cards = boardTasks(tree)
  assert.deepEqual(cards.todo.map(t=>t.id), ['5','6','8','9','10'])
  assert.deepEqual(cards.doing.map(t=>t.id), ['2'])
  assert.deepEqual(cards.done, [])
  assert.deepEqual(boardTasks(tree, 'web').todo.map(t=>t.id), ['8','9'])
  const nested = editTask(state, '5', { parentId:'4' })
  const [card] = boardTasks(buildTree(nested.tasks)).doing
  assert.deepEqual(checklist(card, new Set()).map(t=>t.id), ['3','4'])
  assert.deepEqual(checklist(card, new Set(['4'])).map(t=>t.id), ['3','4','5'])
})

it('keeps partial work on the same card until its last checkbox is checked', () => {
  const before = editTask(sampleTodo(), '5', { parentId:'2' })
  const first = planBoardMove(buildTree(before.tasks).nodes.get('4'),'todo','done')
  const state = applyBoardMove(before,first.changes)
  const tree = buildTree(state.tasks)
  assert.equal(boardTasks(tree).doing[0].finished,2)
  assert.equal(boardTasks(tree).done.length,0)
  const last = planBoardMove(tree.nodes.get('5'),'todo','done')
  const after = applyBoardMove(state,last.changes)
  const result = boardTasks(buildTree(after.tasks))
  assert.equal(result.doing.length,0)
  assert.deepEqual(result.done.map(t=>t.id),['2'])
  assert.deepEqual(todoChanges(state,after).map(c=>c.path),['tasks/5.json'])
})

it('moves a nested card without touching its siblings or reopening completed work', () => {
  let state = editTask(sampleTodo(), '5', { parentId:'4' })
  const move = (from,to) => {
    const card = buildTree(state.tasks).nodes.get('2')
    const plan = planBoardMove(card, from, to)
    state = validateTodo(applyBoardMove(state, plan.changes))
    const groups = boardTasks(buildTree(state.tasks))
    assert.ok(groups[to].some(t=>t.id==='2'))
    assert.ok(!groups[from].some(t=>t.id==='2'))
  }
  move('doing','todo')
  assert.equal(buildTree(state.tasks).nodes.get('3').done,true)
  move('todo','doing')
  assert.equal(buildTree(state.tasks).nodes.get('5').inProgress,true)
  move('doing','done')
  assert.equal(buildTree(state.tasks).nodes.get('2').done,true)
  assert.equal(buildTree(state.tasks).nodes.get('6').done,false)
  move('done','todo')
  assert.equal(buildTree(state.tasks).nodes.get('2').finished,0)
})

it('does not partially complete cards containing protected work', () => {
  for (const patch of [{stage:'waiting'}, {stage:'review'}, {dependsOn:['8']}]) {
    let state = editTask(sampleTodo(),'4',patch)
    state = editTask(state,'5',{parentId:'2'})
    const card = buildTree(state.tasks).nodes.get('2')
    assert.equal(planBoardMove(card, 'doing', 'done'),null)
    assert.equal(planBoardMove(card, 'todo', 'doing'),null)
    assert.equal(planBoardMove(card, 'doing', 'doing'),null)
  }
})

it('cannot start a parked card that has no actionable children', () => {
  const state = editTask(editTask(sampleTodo(),'2',{doing:false}),'4',{stage:'waiting'})
  const card = buildTree(state.tasks).nodes.get('2')
  assert.equal(planBoardMove(card,'todo','doing'),null)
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
