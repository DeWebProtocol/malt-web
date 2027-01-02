// Package only local, reviewed files. Never ship a Reader or user catalog.
import { createHash } from 'node:crypto'
import { execFileSync } from 'node:child_process'
import { mkdir, copyFile, writeFile, readFile, lstat } from 'node:fs/promises'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { parseArgs } from 'node:util'

const {values} = parseArgs({options:{runtime:{type:'string'},out:{type:'string'}}})
if (!values.runtime || !values.out) throw new Error('Expected --runtime PATH --out NEW_DIRECTORY')
const here = fileURLToPath(new URL('.',import.meta.url))
const runtime = resolve(values.runtime)
const kit = resolve(values.out)
const name = process.platform === 'win32' ? 'malt.exe' : 'malt'
if (!(await lstat(runtime)).isFile()) throw new Error('Invalid runtime')
const help = execFileSync(runtime,['todo','tree','--help'],{encoding:'utf8'})
if (!help.includes('--project') || !help.includes('--details')) throw new Error('Build a Todo-enabled runtime')
await mkdir(kit,{mode:0o755})
await mkdir(join(kit,'malt-todo','agents'),{recursive:true})
execFileSync(process.execPath,[join(here,'bundle-agent.mjs'),kit],{stdio:'inherit'})
const sources = {
  [name]:runtime,
  'install.mjs':join(here,'install-agent.mjs'),
  'malt-todo/SKILL.md':join(here,'skills/malt-todo/SKILL.md'),
  'malt-todo/agents/openai.yaml':join(here,'skills/malt-todo/agents/openai.yaml')
}
const files = {}
for (const [file,source] of Object.entries(sources)) await copyFile(source,join(kit,file))
for (const file of [...Object.keys(sources),'malt-todo.mjs']) {
  files[file] = createHash('sha256').update(await readFile(join(kit,file))).digest('hex')
}
const info = {platform:process.platform,arch:process.arch,files}
await writeFile(join(kit,'kit.json'), JSON.stringify(info,null,2)+'\n')
console.log('Install with node '+join(kit,'install.mjs'))
