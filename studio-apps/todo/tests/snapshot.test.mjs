import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readSnapshot, hintPath } from '../src/snapshot.mjs'
import { todoChanges } from '../src/records.mjs'
import { sampleTodo } from '../src/sample.mjs'

test('query the model at one root without interpreting omitted records as deletes', async () => {
  const initial = sampleTodo()
  const page = { day: '2027-01-01', focus: 0, partial: false, interrupted: false }
  const items = [
    { path: 'lists.json', value: initial.lists },
    ...initial.tasks.map(value => ({ path: 'tasks/' + value.id + '.json', value })),
    { path: 'habits.json', value: [{ id: 'walk', name: 'Walk', goal: 2, dates: [] }] },
    { path: 'tickets/0.json', value: [page] },
    { path: hintPath, value: true },
    { path: 'unrelated.json', value: 9 }
  ]
  const data = {
    async query({ root, paths, subtrees }) {
      assert.equal(root, 'R')
      return { root, items: items.filter(item => paths.includes(item.path) ||
        subtrees.some(({ prefix }) => item.path.startsWith(prefix))) }
    }
  }
  const { state, hint } = await readSnapshot(data, 'R')
  assert.equal(hint, true)
  assert.equal(state.tickets.length, 1)
  assert.equal(state.habits.length, 1)
  assert.deepEqual(state.tasks, initial.tasks)
  const next = structuredClone(state)
  next.tasks[0].title = 'One edit'
  assert.deepEqual(todoChanges(state, next).map(c => c.path), ['tasks/' + next.tasks[0].id + '.json'])
  await assert.rejects(readSnapshot({ query: () => ({ root: 'other', items }) }, 'R'), /版本/)
})
