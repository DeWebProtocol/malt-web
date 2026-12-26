import assert from 'node:assert/strict'
import { it } from 'node:test'
import { addTasks, buildTree, editTask, eligibleParents, removeSubtree, validateTodo } from '../src/model.mjs'
import { sampleTodo } from '../src/sample.mjs'
import { readTodo, todoChanges } from '../src/records.mjs'
import initial from '../initial.json' with { type: 'json' }

it('counts only actionable leaves, rolls up completion and supports reopening', () => {
  const state = sampleTodo()
  const tree = buildTree(state.tasks)
  const { total, finished, urgent } = tree.nodes.get('1')
  assert.deepEqual({ total, finished, urgent }, { total: 4, finished: 1, urgent: 1 })
  assert.deepEqual(tree.next.map(t => t.id), ['4', '8', '5', '6', '9', '10'])
  const done = editTask(state, '4', { completed: true })
  assert.equal(buildTree(done.tasks).nodes.get('2').done, true)
  assert.equal(buildTree(editTask(done, '3', { completed: false }).tasks).nodes.get('2').done, false)
})

it('splits multiple lines and follows the new parent except for explicit priorities', () => {
  const added = validateTodo(addTasks(sampleTodo(), {
    title: 'One\n\nTwo p1\nThree P2', listId: 'release', parentId: '5', dueDate: null, priority: 'inherit'
  }))
  const moved = editTask(added, '5', { parentId: '6' })
  const tree = buildTree(moved.tasks)
  const tasks = tree.nodes.get('5').children
  assert.deepEqual(tasks.map(t => [t.title, t.effective]), [['One', 3], ['Two', 1], ['Three', 2]])
  assert.deepEqual(tasks[0].path, ['1', '6', '5'])
  assert.ok(!eligibleParents(tree, tree.nodes.get('5')).some(t => t.id === tasks[0].id))
})

it('rejects cycles, missing parents, cross-list links, invalid dates, unsafe IDs and a sixth level', () => {
  const state = sampleTodo()
  for (const patch of [{ parentId: '3' }, { parentId: 'no-parent' }, { parentId: '7' },
    { dueDate: '2026-02-29' }, { id: '../outside' }, { id: '3' }, { priority: 4 }]) {
    assert.throws(() => validateTodo(editTask(state, '2', patch)))
  }
  const five = editTask(editTask(state, '5', { parentId: '4' }), '6', { parentId: '5' })
  assert.deepEqual(validateTodo(five), five)
  assert.throws(() => validateTodo(editTask(five, '3', { parentId: '6' })), /五层/)
})

it('starts with an empty inbox and sends one batch of changed records for deletion and undo', () => {
  const blank = readTodo(initial)
  assert.equal(blank.lists.length, 1)
  assert.deepEqual(blank.tasks, [])
  const before = sampleTodo()
  const changed = editTask(before, '1', { priority: 1 })
  assert.deepEqual(todoChanges(before, changed), [{ path: 'tasks/1.json', value: changed.tasks[0] }])
  assert.deepEqual(todoChanges(before, before), [])
  const removed = removeSubtree(before, '2')
  const paths = ['2', '3', '4'].map(id => 'tasks/' + id + '.json')
  assert.deepEqual(todoChanges(before, removed), paths.map(path => ({ path, delete: true })))
  assert.deepEqual(todoChanges(removed, before).map(c => c.path), paths)
})

it('restores a whole tree from relative paths and rejects inconsistent IDs', () => {
  const state = sampleTodo()
  const writes = todoChanges(readTodo(initial), state)
  const records = Object.fromEntries(writes.reverse().map(({ path, value }) => [path, value]))
  assert.deepEqual(readTodo(records), state)
  records['tasks/2.json'] = records['tasks/1.json']
  assert.throws(() => readTodo(records), /ID/)
})
