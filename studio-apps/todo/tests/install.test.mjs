import test from 'node:test'
import assert from 'node:assert/strict'
import { chmodSync, copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { spawnSync } from 'node:child_process'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createHash } from 'node:crypto'

test('the kit only reuses matching, safe, usable files', {skip:process.platform==='win32'}, t=>{
  const dir = mkdtempSync(join(tmpdir(),'malt-kit-'))
  t.after(()=>rmSync(dir,{recursive:true,force:true}))
  mkdirSync(join(dir,'malt-todo/agents'),{recursive:true})
  copyFileSync(new URL('../install-agent.mjs',import.meta.url),join(dir,'install.mjs'))
  const files = {}
  for (const file of ['malt','malt-todo.mjs','malt-todo/agents/openai.yaml','malt-todo/SKILL.md']) {
    writeFileSync(join(dir,file),file)
    files[file] = createHash('sha256').update(file).digest('hex')
  }
  writeFileSync(join(dir,'kit.json'),JSON.stringify({platform:process.platform,arch:process.arch,files}))
  function run(ok) {
    const p = spawnSync(process.execPath,['install.mjs','--bin','bin','--skills','skills'],{cwd:dir,encoding:'utf8'})
    assert.equal(p.status,ok ? 0 : 1,p.stderr)
  }
  run(true)
  run(true)
  for (const [name,mode] of [['bin/malt',0o644],['bin/malt-todo.mjs',0o666],['skills/malt-todo/SKILL.md',0o664]]) {
    chmodSync(join(dir,name),mode)
    run(false)
    chmodSync(join(dir,name),0o755)
  }
  run(true)
  const exe = join(dir,'bin/malt')
  writeFileSync(exe,'unrelated')
  run(false)
  assert.equal(readFileSync(exe,'utf8'),'unrelated')
  rmSync(exe)
  symlinkSync(join(dir,'malt'),exe)
  run(false)
})
