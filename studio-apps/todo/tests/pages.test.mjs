import { it } from 'node:test'
import assert from 'node:assert/strict'
import { buildTree, moveTask, editTask } from '../src/model.mjs'
import { sampleTodo } from '../src/sample.mjs'
import { createPages, readPage } from '../src/routes.mjs'
import { renderNote, summary } from '../src/markdown.mjs'
import { todoChanges } from '../src/records.mjs'

it('moves a subtree between lists, preserves Markdown and promotes inherited priorities', () => {
  const state = editTask(sampleTodo(), '2', { description: '# Plan' })
  const moved = moveTask(state, '2', '7')
  const tree = buildTree(moved.tasks)
  assert.deepEqual(tree.nodes.get('4').path, ['7', '2'])
  assert.equal(tree.nodes.get('3').listId, 'web')
  assert.equal(tree.nodes.get('2').description, '# Plan')
  assert.equal(tree.nodes.get('2').effective, 3)
  assert.equal(todoChanges(state, moved).length, 3)
  assert.equal(buildTree(moveTask(moved, '2', null).tasks).nodes.get('2').priority, 3)
  assert.deepEqual(moveTask(state, '2', '1'), state)
  assert.throws(() => moveTask(state, '2', '4'))
  assert.throws(() => moveTask(state, '2', '2'))
  assert.throws(() => moveTask(state, '5', 'missing'))
  const deep = moveTask(state, '5', '3')
  assert.throws(() => moveTask(deep, '7', '5'), /五层/)
})

it('routes tasks, lists and next actions independently', () => {
  assert.deepEqual(readPage('#/task/13-a'), { view: 'task', id: '13-a' })
  assert.equal(readPage('#/list/release').id, 'release')
  assert.equal(readPage('#/next').view, 'next')
  assert.equal(readPage('#/task/../x').view, 'tree')
})

function navigation(hash = '') {
  const entries = [{ hash }]
  let index = 0
  const editing = { value:false }, renders = []
  const location = { get hash() { return entries[index].hash } }
  const history = {
    get state() { return entries[index].state },
    replaceState(state, _, hash) { entries[index] = { state, hash } },
    pushState(state, _, hash) { entries.splice(++index, Infinity, { state, hash }) },
    back() { assert.ok(index > 0); index--; pages.restore() },
    forward() { assert.ok(index+1 < entries.length); index++; pages.restore() }
  }
  const pages = createPages({ location, history }, editing, () => renders.push('blocked'),
    () => ({ top:540, tab:'planned' }), position => renders.push(position))
  return { ...pages, entries, history, location, editing, renders }
}

it('uses one detail layer and restores its own original list on Back and Forward', () => {
  const p = navigation()
  p.navigate('list','release')
  p.navigate('task','2')
  p.navigate('task','4')
  assert.equal(p.entries.length,3)
  assert.equal(p.location.hash,'#/task/4')
  p.backToSource()
  assert.equal(p.listId.value,'release')
  assert.deepEqual(p.renders.at(-1),{top:540,tab:'planned'})
  p.history.back()
  assert.equal(p.view.value,'today')
  p.history.forward()
  p.history.forward()
  assert.equal(p.taskId.value,'4')
  p.navigate('board')
  p.navigate('task','5')
  p.history.back()
  p.history.back()
  assert.equal(p.source.value.id,'release')
  p.navigate('list','release')
  assert.equal(p.listId.value,'release')
  p.history.back()
  assert.equal(p.view.value,'today')
})

it('keeps a draft and its source on blocked Back, and never backs out of a direct link', () => {
  const p = navigation('#/inbox')
  p.navigate('task','10')
  p.editing.value = true
  p.history.back()
  assert.equal(p.renders.at(-1),'blocked')
  assert.equal(p.location.hash,'#/task/10')
  p.editing.value = false
  p.backToSource()
  assert.equal(p.location.hash,'#/inbox')
  const direct = navigation('#/task/10')
  direct.backToSource()
  assert.equal(direct.location.hash,'#/tree')
  assert.equal(direct.entries.length,1)
})

it('renders headings and lists without executable content, embeds or navigation', () => {
  const note = '# Plan\n\n- **Ship**\n\n<script>bad()</script> ![img](https://example.org/x) [bad](javascript:bad)'
  assert.equal(summary(note), 'Plan')
  const html = renderNote(note)
  assert.match(html, /<h1>Plan<\/h1>/)
  assert.match(html, /<strong>Ship<\/strong>/)
  assert.doesNotMatch(html, /<script|<img|href=/)
})
