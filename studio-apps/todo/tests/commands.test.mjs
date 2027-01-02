import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, writeFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { spawnSync } from 'node:child_process'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import manifest from '../manifest.json' with {type:'json'}

test('the portable adapter resolves projects and scopes the report and approval', {timeout:60000}, t=>{
  const dir = mkdtempSync(join(tmpdir(),'malt-command-'))
  t.after(()=>rmSync(dir,{recursive:true,force:true}))
  const build = spawnSync(process.execPath,[fileURLToPath(new URL('../bundle-agent.mjs',import.meta.url)),dir],
    {encoding:'utf8',cwd:dir})
  assert.equal(build.status,0,build.stderr)
  const root = 'b'+'a'.repeat(50)
  const lock = {id:manifest.id,version:manifest.version,root}
  const release = {root,manifest,sha256:'0'.repeat(64),file:root+'.studio.json',
    publisherId:'studio',tagIds:[],releaseNotes:'',status:'published'}
  const records = {'lists.json':[{id:'inbox',name:'Inbox'},{id:'work',name:'Work'}]}
  function task(id,title,parentId=null,patch={}) {
    records['tasks/'+id+'.json'] = {id,listId:'work',title,parentId,order:Object.keys(records).length,
      description:'note-'+id,priority:parentId?'inherit':1,completed:false,dueDate:null,...patch}
  }
  task('root','MALT')
  task('a','Verify integration','root',{doing:true})
  task('b','Release','root',{dependsOn:['a']})
  task('hidden','Other project')
  const input = {root:'b'+'c'.repeat(60),lock,bucket_id:'test',complete:true,records}
  function run(args,ok=true) {
    writeFileSync(join(dir,'catalog.json'),JSON.stringify({api:1,apps:[release]}))
    const result = spawnSync(process.execPath,['malt-todo.mjs','--catalog','catalog.json',...args],
      {cwd:dir,encoding:'utf8',input:JSON.stringify(input)})
    if (ok) {
      assert.equal(result.status,0,result.stderr)
      return JSON.parse(result.stdout)
    }
    assert.equal(result.status,1)
    assert.equal(result.stdout,'')
    assert.equal(result.stderr,'{"code":"INVALID_TODO_VIEW"}\n')
  }
  assert.deepEqual(run(['projects']).projects.map(p=>p.id),['root','hidden'])
  const tree = run(['tree','--project','malt'])
  assert.equal(tree.project,'root')
  assert.deepEqual(tree.blocked,[{id:'b',by:['a']}])
  assert.doesNotMatch(JSON.stringify(tree),/note-|hidden/)
  const notes = run(['tree','--project','id:root','--details'])
  assert.equal(notes.tasks.find(t=>t.id==='a').description,'note-a')
  assert.doesNotMatch(JSON.stringify(notes),/note-hidden/)
  const board = run(['board','--project','root'])
  assert.equal(board.columns.doing[0].id,'a')
  assert.equal(board.columns.todo[0].id,'b')
  const request = '93be0b20-e130-4438-80bb-f5383de7293a'
  const complete = ['propose','complete','a','--project','root','--request',request]
  assert.deepEqual(run(complete),{app:manifest.id,bucket_id:'test',root:input.root,
    request,action:'complete',project:'root',task:'a',expected:false})
  for (const args of [['tree'],['projects','--details'],['tree','--project','a'],
    ['propose','delete','a','--project','root'],['propose','complete','b','--project','root'],
    [...complete,'--project','hidden'],[...complete,'--details']]) run(args,false)
  task('-leaf','Leading dash','root')
  assert.equal(run(['propose','complete','--project','id:root','--','-leaf']).task,'-leaf')
  task('ambiguous','MaLt')
  run(['tree','--project','MALT'],false)
  assert.equal(run(['tree','--project','id:root']).project,'root')
  release.publisherId='different'
  run(['projects'],false)
})
