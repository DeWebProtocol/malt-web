import assert from 'node:assert/strict'
import { it } from 'node:test'
import { nextTick, shallowReactive } from 'vue'
import { useTodoEdits } from '../src/edits.mjs'
import { addTasks, editTask } from '../src/model.mjs'
import { todoChanges } from '../src/records.mjs'
import { sampleTodo } from '../src/sample.mjs'

function fixture(editing) {
  const saves = []
  const bases = []
  const events = []
  const props = shallowReactive({
    state: sampleTodo(), writable: true, busy: false, root: 'r1', baseId: 'one',
    save: async (next, base) => { saves.push(next); bases.push(base) }
  })
  const edits = useTodoEdits(props, focus => events.push(['applied', focus]), () => events.push(['reset']), editing)
  return { props, events, saves, bases, ...edits }
}

for (const root of ['r1', 'r2']) {
  it('preserves the draft without retry when only the write base changes to ' + root, async () => {
    let editor = true
    const { props, state, conflict, change, bases, retry, discard } = fixture(() => editor)
    const original = state.value
    Object.assign(props, { root, baseId: 'two', state: structuredClone(original) })
    await nextTick()
    assert.ok(conflict.value)
    assert.equal(state.value, original)
    await change(editTask(original, '4', { title: 'Stale' }))
    await retry()
    assert.deepEqual(bases, [])
    editor = false
    discard()
    await change(editTask(state.value, '4', { title: 'Fresh' }))
    assert.deepEqual(bases, [{ expectedRoot: root, expectedBaseId: 'two' }])
  })
}

it('holds a queued edit until both admission and a matching verified snapshot', async () => {
  const { props, state, change, bases, saves, conflict, dirty } = fixture()
  const gate = Promise.withResolvers()
  const save = props.save
  props.save = (...args) => { save(...args); return gate.promise }
  const first = change(editTask(state.value, '4', { title: 'First' }))
  await change(editTask(state.value, '4', { title: 'Second' }))
  Object.assign(props, { root: 'r2', baseId: 'two', state: structuredClone(saves[0]) })
  await nextTick()
  assert.deepEqual(bases, [{ expectedRoot: 'r1', expectedBaseId: 'one' }])
  props.save = save
  gate.resolve()
  await first
  assert.deepEqual(bases[1], { expectedRoot: 'r2', expectedBaseId: 'two' })
  assert.equal(saves[1].tasks[3].title, 'Second')
  Object.assign(props, { root: 'r3', baseId: 'three', state: structuredClone(saves[1]) })
  await nextTick()
  assert.equal(conflict.value, false)
  assert.equal(dirty.value, false)
})

it('never treats unsent changes as evidence for the in-flight batch', async () => {
  const { props, state, change, saves, conflict } = fixture()
  await change(editTask(state.value, '4', { title: 'First' }))
  await change(editTask(state.value, '4', { title: 'Second' }))
  Object.assign(props, { root: 'r2', baseId: 'two', state: structuredClone(state.value) })
  await nextTick()
  assert.ok(conflict.value)
  assert.equal(saves.length, 1)
})

it('does not advance the queue if the matching snapshot preceded a rejected admission', async () => {
  const { props, state, change, conflict, retry, saves } = fixture()
  const gate = Promise.withResolvers()
  props.save = next => { saves.push(next); return gate.promise }
  const first = change(editTask(state.value, '4', { title: 'First' }))
  await change(editTask(state.value, '4', { title: 'Second' }))
  Object.assign(props, { root: 'r2', baseId: 'two', state: structuredClone(saves[0]) })
  await nextTick()
  gate.reject(new Error('Rejected'))
  await first
  await retry()
  assert.ok(conflict.value)
  assert.equal(saves.length, 1)
})

it('keeps the captured base on transient retries and stops retrying a stale snapshot', async () => {
  const { props, state, change, conflict, retry, discard, bases } = fixture()
  const save = props.save
  props.save = async (...args) => {
    await save(...args)
    throw Object.assign(new Error('Rejected'), { code: bases.length === 1 ? 'BUSY' : 'STALE_SNAPSHOT' })
  }
  await change(editTask(state.value, '4', { title: 'Draft' }))
  await retry()
  await retry()
  assert.ok(conflict.value)
  assert.equal(bases.length, 2)
  assert.equal(bases[0], bases[1])
  props.baseId = 'two'
  await nextTick()
  discard()
  props.save = save
  await change(editTask(state.value, '4', { title: 'Fresh' }))
  assert.deepEqual(bases[2], { expectedRoot: 'r1', expectedBaseId: 'two' })
})

it('shows each edit immediately and batches only the remaining changes after verification', async () => {
  const { props, state, events, change, bases, saves, dirty, undo, failure } = fixture()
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
  Object.assign(props, { root: 'r2', baseId: 'two', state: structuredClone(saves[0]) })
  await nextTick()
  assert.equal(saves.length, 1)
  assert.equal(state.value.tasks[3].priority, 2)
  props.busy = false
  await nextTick()
  assert.equal(saves.length, 2)
  assert.deepEqual(bases[1], { expectedRoot: 'r2', expectedBaseId: 'two' })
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
