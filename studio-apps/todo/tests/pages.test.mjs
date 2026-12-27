import { it } from 'node:test'
import assert from 'node:assert/strict'
import { buildTree, moveTask, editTask } from '../src/model.mjs'
import { sampleTodo } from '../src/sample.mjs'
import { readPage } from '../src/routes.mjs'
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

it('renders headings and lists without executable content, embeds or navigation', () => {
  const note = '# Plan\n\n- **Ship**\n\n<script>bad()</script> ![img](https://example.org/x) [bad](javascript:bad)'
  assert.equal(summary(note), 'Plan')
  const html = renderNote(note)
  assert.match(html, /<h1>Plan<\/h1>/)
  assert.match(html, /<strong>Ship<\/strong>/)
  assert.doesNotMatch(html, /<script|<img|href=/)
})
