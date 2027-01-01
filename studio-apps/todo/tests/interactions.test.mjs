import assert from 'node:assert/strict'
import { it } from 'node:test'
import { changedFields, commandKey, deletionImpact, openBackground } from '../src/interactions.mjs'
import { buildTree, editTask, removeSubtree, validateTodo } from '../src/model.mjs'
import { sampleTodo } from '../src/sample.mjs'
import { todoChanges } from '../src/records.mjs'

it('opens quick capture for English and Chinese backquote keys without interrupting text input',()=>{
  const key = {code:'Backquote',key:'`'}
  assert.equal(commandKey(key),true)
  assert.equal(commandKey({key:'·'}),true)
  assert.equal(commandKey({code:'Backquote',key:'Process',keyCode:229}),true)
  assert.equal(commandKey({key:'/'}),false)
  for (const flag of ['ctrlKey','metaKey','altKey','shiftKey','repeat','defaultPrevented','isComposing']) {
    assert.equal(commandKey({...key,[flag]:true}),false)
  }
  const input = {tagName:'INPUT',type:'text',value:'',closest:()=>true}
  assert.equal(commandKey({...key,target:input}),true)
  for (const target of [{...input,value:'draft'},{...input,closest:()=>null},{tagName:'TEXTAREA'},{isContentEditable:true}]) {
    assert.equal(commandKey({...key,target}),false)
  }
})

it('opens the row background but leaves action controls and cancelled clicks alone', () => {
  const opened = []
  const click = (tag, defaultPrevented = false) => {
    const target = { closest: selector => selector.split(', ').includes(tag) }
    openBackground({target, defaultPrevented}, id => opened.push(id), tag)
  }
  for (const tag of ['div','time','span','button','label','input','select','textarea','summary','a']) click(tag)
  click('div', true)
  assert.deepEqual(opened, ['div','time','span'])
})

it('leaves optional fields absent on a clean visit or a title-only edit', () => {
  const before = sampleTodo()
  const task = before.tasks[0]
  const initial = { title:task.title, slots:[], dependsOn:[], stage:'ready', minutes:0 }
  const draft = structuredClone(initial)
  const changes = () => todoChanges(before,editTask(before,task.id,changedFields(initial,draft)))
  assert.deepEqual(changes(),[])
  draft.title = 'Updated'
  assert.deepEqual(changes(),[{path:'tasks/1.json',value:{...task,title:'Updated'}}])
  draft.title = task.title
  draft.dependsOn.push('8')
  assert.deepEqual(changedFields(initial,draft),{dependsOn:['8']})
  draft.dependsOn.pop()
  assert.deepEqual(changes(),[])
})

it('counts nested descendants and only blocks deletion for references outside the subtree', () => {
  const state = validateTodo(editTask(sampleTodo(),'5',{dependsOn:['4']}))
  const tree = buildTree(state.tasks)
  assert.deepEqual(deletionImpact(tree,tree.nodes.get('1')),{descendants:5,references:[]})
  const impact = deletionImpact(tree,tree.nodes.get('2'))
  assert.equal(impact.descendants,2)
  assert.deepEqual(impact.references.map(t=>t.id),['5'])
  assert.throws(()=>validateTodo(removeSubtree(state,'2')),/前置/)
  const removed = validateTodo(removeSubtree(state,'1'))
  assert.equal(todoChanges(state,removed).length,6)
  assert.equal(todoChanges(removed,state).length,6)
})
