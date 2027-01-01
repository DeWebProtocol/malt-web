import assert from 'node:assert/strict'
import { it } from 'node:test'
import { nextTick, shallowReactive } from 'vue'
import { useTodoEdits } from '../src/edits.mjs'
import { addTasks, editTask } from '../src/model.mjs'
import { todoChanges } from '../src/records.mjs'
import { sampleTodo } from '../src/sample.mjs'

function fixture(editing) {
  const saves = []
  const events = []
  const props = shallowReactive({
    state: sampleTodo(), writable: true, busy: false,
    save: async next => { saves.push(next) }
  })
  const edits = useTodoEdits(props, focus => events.push(['applied', focus]), () => events.push(['reset']), editing)
  return { props, events, saves, ...edits }
}

it('shows each edit immediately and batches only the remaining changes after verification', async () => {
  const { props, state, events, change, saves, dirty, undo, failure } = fixture()
  const before = props.state
  await change(editTask(before, '4', { priority: 3 }))
  assert.equal(state.value.tasks[3].priority, 3)
  assert.equal(dirty.value, true)
  assert.equal(undo.value, before)
  props.busy = true
  await change(editTask(state.value, '4', { priority: 2 }))
  await change(editTask(state.value, '5', { completed: true }))
  const split = addTasks(state.value, {
    listId: 'release', parentId: '5', title: 'First\nSecond', priority: 'inherit', dueDate: null
  })
  const focus = split.tasks.at(-2).id
  await change(split, focus)
  assert.deepEqual(events.at(-1), ['applied', focus])
  assert.equal(state.value.tasks.length, before.tasks.length + 2)
  assert.equal(state.value.tasks[3].priority, 2)
  assert.equal(state.value.tasks[4].completed, true)
  props.state = structuredClone(before)
  await nextTick()
  assert.equal(saves.length, 1)
  props.state = structuredClone(saves[0])
  await nextTick()
  assert.equal(saves.length, 1)
  assert.equal(state.value.tasks[3].priority, 2)
  props.busy = false
  await nextTick()
  assert.equal(saves.length, 2)
  assert.deepEqual(saves[1], state.value)
  assert.equal(todoChanges(props.state, saves[1]).length, 4)
  props.state = structuredClone(saves[1])
  await nextTick()
  assert.equal(events.length, 4)
  assert.equal(dirty.value, false)
  assert.equal(failure.value, '')
})

it('waits for admission and verification in either order, including an undo while saving', async () => {
  const { props, state, change, saves, dirty, undo } = fixture()
  const before = props.state
  const gate = Promise.withResolvers()
  props.save = next => { saves.push(next); return gate.promise }
  const first = change(editTask(before, '4', { completed: true }))
  await change(undo.value, null, true)
  assert.equal(undo.value, null)
  assert.deepEqual(state.value, before)
  assert.ok(dirty.value)
  props.state = saves[0]
  await nextTick()
  assert.equal(saves.length, 1)
  gate.resolve()
  await first
  assert.deepEqual(saves[1], before)
  props.state = saves[1]
  await nextTick()
  assert.equal(dirty.value, false)
})

it('keeps edits after rejection and retries the latest state only on request', async () => {
  const { props, change, state, dirty, saves, failure, retry } = fixture()
  const gate = Promise.withResolvers()
  props.save = next => { saves.push(next); return gate.promise }
  const first = change(editTask(state.value, '4', { completed: true }))
  await change(editTask(state.value, '5', { priority: 1 }))
  gate.reject(new Error('Upload failed'))
  await first
  assert.equal(failure.value, 'Upload failed')
  assert.ok(dirty.value)
  await change(editTask(state.value, '5', { priority: 2 }))
  assert.equal(saves.length, 1)
  props.save = async next => { saves.push(next); props.state = next }
  await retry()
  assert.equal(failure.value, '')
  assert.equal(saves.length, 2)
  assert.equal(props.state.tasks[3].completed, true)
  assert.equal(props.state.tasks[4].priority, 2)
  assert.equal(dirty.value, false)
})

it('never replays queued edits or stale undo over an unrelated verified snapshot', async () => {
  const { props, state, change, undo, saves, conflict, retry, discard, dirty } = fixture()
  await change(editTask(state.value, '4', { completed: true }))
  await change(editTask(state.value, '6', { priority: 2 }))
  props.state = editTask(props.state, '5', { title: 'Remote change' })
  await nextTick()
  assert.ok(conflict.value)
  assert.equal(undo.value, null)
  assert.equal(state.value.tasks[5].priority, 2)
  await retry()
  assert.equal(saves.length, 1)
  discard()
  assert.equal(state.value.tasks[4].title, 'Remote change')
  assert.equal(dirty.value, false)
  assert.equal(conflict.value, false)
})

it('does not treat a return to idle without a new snapshot as success', async () => {
  const { props, state, change, dirty, saves, failure, discard } = fixture()
  await change(editTask(state.value, '4', { completed: true }))
  props.busy = true
  await nextTick()
  props.busy = false
  await nextTick()
  assert.ok(failure.value)
  assert.ok(dirty.value)
  assert.equal(saves.length, 1)
  discard()
  assert.equal(state.value, props.state)
  assert.equal(dirty.value, false)
})

it('skips no-ops, invalid edits and read-only writes', async () => {
  const { props, change, state, saves, error, dirty } = fixture()
  await change(structuredClone(state.value))
  await change(editTask(state.value, '4', { priority: 9 }))
  assert.ok(error.value)
  props.writable = false
  await change(editTask(state.value, '4', { priority: 2 }))
  assert.equal(saves.length, 0)
  assert.equal(dirty.value, false)
})

it('keeps queued edits local if the confirming snapshot revokes writes', async () => {
  const { props, change, state, saves, failure, dirty, retry } = fixture()
  await change(editTask(state.value, '4', { priority: 2 }))
  props.busy = true
  await change(editTask(state.value, '5', { completed: true }))
  props.busy = false
  props.writable = false
  props.state = saves[0]
  await nextTick()
  await retry()
  assert.equal(saves.length, 1)
  assert.ok(failure.value)
  assert.ok(dirty.value)
  assert.equal(state.value.tasks[4].completed, true)
})

it('does not retry an edit undone before admission failed', async () => {
  const { props, change, state, undo, failure, dirty } = fixture()
  const gate = Promise.withResolvers()
  props.save = () => gate.promise
  const first = change(editTask(state.value, '4', { priority: 2 }))
  await change(undo.value, null, true)
  gate.reject(new Error('Rejected'))
  await first
  assert.equal(dirty.value, false)
  assert.equal(failure.value, '')
})

it('preserves an open draft on a concurrent update and refuses to submit stale fields', async () => {
  const { props, state, conflict, events, saves, change, discard } = fixture(() => true)
  const old = state.value
  props.state = editTask(old, '4', { title: 'Changed elsewhere' })
  await nextTick()
  assert.ok(conflict.value)
  assert.equal(state.value, old)
  assert.deepEqual(events, [])
  await change(editTask(old, '4', { title: 'Stale' }))
  assert.equal(saves.length, 0)
  discard()
  assert.equal(state.value, props.state)
})

it('recognizes a confirmed snapshot even if the host reordered object keys', async () => {
  const { props, state, conflict, change, dirty } = fixture()
  await change(editTask(state.value, '4', { dependsOn: ['5'] }))
  props.state = Object.fromEntries(Object.entries({
    ...state.value, tasks: state.value.tasks.map(t => Object.fromEntries(Object.entries(t).reverse()))
  }).reverse())
  await nextTick()
  assert.equal(conflict.value, false)
  assert.equal(dirty.value, false)
})

it('queues archive maintenance only when idle and never applies UI actions or undo', async () => {
  let draft = true
  const { props, state, maintain, events, undo, saves, dirty, conflict } = fixture(()=>draft)
  const update = s => ({ ...s, habits:[{ id:'a',name:'Walk',goal:3,dates:[] }] })
  await maintain(update)
  draft = false
  props.busy = true
  await maintain(update)
  props.busy = false
  props.writable = false
  await maintain(update)
  props.writable = true
  await maintain(s=>structuredClone(s))
  assert.equal(saves.length,0)
  await maintain(update)
  await maintain(update)
  assert.equal(saves.length,1)
  assert.ok(dirty.value)
  assert.equal(undo.value,null)
  assert.deepEqual(events,[])
  props.state = structuredClone(saves[0])
  await nextTick()
  await maintain(update)
  assert.equal(saves.length,1)
  assert.equal(conflict.value,false)
  assert.equal(dirty.value,false)
  assert.deepEqual(state.value,props.state)
})
