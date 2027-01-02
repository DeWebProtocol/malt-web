import { test } from 'node:test'
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { projectReport, reviewTask } from '../src/agent.mjs'
import { readTodo } from '../src/records.mjs'
import manifest from '../manifest.json' with {type:'json'}

const records = {'lists.json':[{id:'inbox',name:'收集箱'},{id:'demo',name:'演示'}]}
for (const [order,[id,parentId,patch]] of [
  ['root',null,{priority:2}], ['group','root',{priority:1}], ['a','group',{doing:true}],
  ['b','group',{completed:true}], ['c','root',{dependsOn:['a']}], ['other',null,{title:'PRIVATE',priority:2}]
].entries()) records['tasks/'+id+'.json'] = {id,parentId,listId:'demo',title:id,description:'PRIVATE',
  priority:'inherit',completed:false,dueDate:null,order,...patch}
const state = readTodo(records)
test('share tree and card semantics without disclosing other projects', () => {
  const view = projectReport(state,'root')
  assert.deepEqual(view.leaves,{total:3, completed:1, inProgress:1, pending:1})
  assert.deepEqual(view.cards,{todo:['c'],doing:['group'],done:[]})
  assert.deepEqual(view.blocked,[{id:'c',by:['a']}])
  assert.equal(view.tasks.find(t=>t.id==='a').priority,1)
  assert.doesNotMatch(JSON.stringify(view),/PRIVATE/)
  for (const id of ['b','c','other','group']) assert.throws(()=>projectReport(state,'root',id))
  assert.throws(()=>projectReport(state,'demo'))
})
test('numeric ticket pages, gaps and malformed task paths', () => {
  const pages = Object.fromEntries(Array.from({length:12},(_,i)=>['tickets/'+i+'.json',[]]))
  assert.deepEqual(readTodo({...records,...pages}),state)
  delete pages['tickets/8.json']
  assert.throws(()=>readTodo({...records,...pages}))
  assert.throws(()=>readTodo({...records,'tasks/q.json':records['tasks/a.json']}))
})
test('local catalog and one-way navigation intent', t => {
  const dir = mkdtempSync(join(tmpdir(),'todo-view-'))
  t.after(()=>rmSync(dir,{force:true,recursive:true}))
  const catalog = join(dir,'catalog.json')
  const root = 'b'+'a'.repeat(48)
  const lock = {id:manifest.id,version:manifest.version,root}
  const data = {bucket_id:'sample',root:'b'+'b'.repeat(63),lock,records,complete:true}
  const entry = {root,manifest,sha256:'0'.repeat(64),file:root+'.studio.json',
    publisherId:'studio',tagIds:[],releaseNotes:'',status:'published'}
  function run(patch, input = data, args = []) {
    writeFileSync(catalog, JSON.stringify({api:1, apps:[{...entry,...patch}]}))
    return spawnSync(process.execPath,[fileURLToPath(new URL('../agent.mjs',import.meta.url)),
      '--catalog',catalog,'--root-task','root','--complete','a', ...args],{encoding:'utf-8',input:JSON.stringify(input)})
  }
  const result = run({})
  assert.equal(result.status,0,result.stderr)
  const id = '2e1f64ce-63d6-477a-9a83-3d8992dd1cc2'
  assert.equal(JSON.parse(run({}, data, ['--request',id]).stdout).request,id)
  assert.equal(run({}, data, ['--request',id+'!']).status,1)
  const proposal = JSON.parse(result.stdout)
  assert.equal(reviewTask(state,data.root,proposal).id,'a')
  assert.throws(()=>reviewTask(state,root,proposal))
  for (const patch of [{task:'c'},{action:'delete'},{task:'other'},{command:'anything'}])
    assert.throws(()=>reviewTask(state,data.root,{...proposal,...patch}))
  for (const response of [run({status:'revoked'}), run({manifest:{...manifest,dataVersion:3}}),
    run({},{...data,complete:false}),run({},{...data,lock:{...lock,version:'9.9.9'}})]) {
    assert.equal(response.status,1)
    assert.equal(response.stdout,'')
    assert.doesNotMatch(response.stderr,/PRIVATE/)
  }
})
