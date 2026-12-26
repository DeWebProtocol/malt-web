import assert from 'node:assert/strict'
import { it } from 'node:test'
import { nextTick, shallowReactive } from 'vue'
import { useTodoEdits } from '../src/edits.mjs'
import { addTasks, editTask } from '../src/model.mjs'
import { sampleTodo } from '../src/sample.mjs'

function fixture() {
  const props = shallowReactive({ state: sampleTodo(), writable: true, busy: false, save: async () => {} })
  const events = []
  const edits = useTodoEdits(props, focus => events.push(['confirmed', focus]), () => events.push(['reset']))
  return { props, events, ...edits }
}

it('retains the draft on rejection and only closes it on a matching verified snapshot', async () => {
  const { props, events, change, undo, error } = fixture()
  const before = props.state
  const split = addTasks(before, {
    listId: 'release', parentId: '5', title: 'First\nSecond', priority: 'inherit', dueDate: null
  })
  const focus = split.tasks.at(-2).id
  props.save = async () => { throw new Error('Upload failed') }
  await change(split, focus)
  assert.equal(error.value, 'Upload failed')
  assert.equal(undo.value, null)
  assert.deepEqual(events, [])

  let submitted
  props.save = async state => {
    props.busy = true
    submitted = state
  }
  await change(split, focus)
  assert.equal(error.value, '')
  props.state = structuredClone(before)
  await nextTick()
  assert.equal(undo.value, null)
  assert.deepEqual(events, [])
  props.state = structuredClone(submitted)
  await nextTick()
  assert.deepEqual(undo.value, before)
  assert.deepEqual(events, [['confirmed', focus]])
})

it('keeps the previous undo after a failed save, a no-op or a rejected undo', async () => {
  const { props, change, undo } = fixture()
  const before = props.state
  props.save = async state => { props.state = state }
  await change(editTask(before, '4', { completed: true }))
  assert.equal(undo.value, before)
  let attempts = 0
  props.save = async () => {
    attempts++
    throw new Error('Rejected')
  }
  await change(props.state)
  assert.equal(attempts, 0)
  await change(editTask(props.state, '5', { priority: 1 }))
  assert.equal(undo.value, before)
  await change(undo.value, null, true)
  assert.equal(undo.value, before)
  assert.equal(attempts, 2)
  props.save = async state => { props.state = state }
  await change(undo.value, null, true)
  assert.equal(undo.value, null)
  assert.deepEqual(props.state, before)
})

it('never treats a different snapshot as the submitted edit or keeps a stale undo', async () => {
  const { props, events, change, undo } = fixture()
  await change(editTask(props.state, '4', { completed: true }), '4')
  props.state = editTask(props.state, '4', { completed: true })
  await nextTick()
  assert.ok(undo.value)
  await change(editTask(props.state, '6', { priority: 2 }), '6')
  props.state = editTask(props.state, '5', { title: 'Remote change' })
  await nextTick()
  assert.equal(undo.value, null)
  assert.deepEqual(events, [['confirmed', '4'], ['reset']])
})
