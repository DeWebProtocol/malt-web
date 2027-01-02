// This installer ships in the local kit. It runs on Node without npm.
import { constants } from 'node:fs'
import { copyFile, chmod, lstat, mkdir, readFile } from 'node:fs/promises'
import { createHash } from 'node:crypto'
import { homedir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { parseArgs } from 'node:util'

const kit = dirname(fileURLToPath(import.meta.url))
const {values} = parseArgs({options:{bin:{type:'string'},skills:{type:'string'}}})
const bin = resolve(values.bin || join(homedir(),'.local','bin'))
const skills = resolve(values.skills || join(process.env.CODEX_HOME || join(homedir(),'.codex'),'skills'))
const exe = process.platform === 'win32' ? 'malt.exe' : 'malt'
const digest = async path => createHash('sha256').update(await readFile(path)).digest('hex')
const identity = JSON.parse(await readFile(join(kit,'kit.json'),'utf8'))
if (identity.platform !== process.platform || identity.arch !== process.arch || +process.versions.node.split('.')[0] < 24) {
  throw new Error('Use Node 24 and the correct platform and architecture.')
}
const files = [
  ['malt-todo.mjs',bin,0o644], [exe,bin,0o755],
  ['malt-todo/agents/openai.yaml',skills,0o644], ['malt-todo/SKILL.md',skills,0o644]
]
function unsuitable(stat, mode) {
  return process.platform !== 'win32' &&
    (stat.uid !== process.getuid() || (stat.mode & 0o022) !== 0 || (stat.mode & mode & 0o700) !== (mode & 0o700))
}
const pending = []
for (const [file,base,mode] of files) {
  const from = join(kit,file)
  const to = join(base,file)
  if (!(await lstat(from)).isFile() || await digest(from) !== identity.files[file]) {
    throw new Error('Kit checksum mismatch for '+file)
  }
  for (const path of [base,...(base === skills ? [join(base,'malt-todo'),dirname(to)] : [])]) {
    const stat = await lstat(path).catch(missing)
    if (stat && (!stat.isDirectory() || unsuitable(stat,0o700))) {
      throw new Error('Choose a private installation directory: '+path)
    }
  }
  const existing = await lstat(to).catch(missing)
  if (!existing) pending.push({from,to,mode})
  else if (!existing.isFile() || unsuitable(existing,mode) || await digest(to) !== identity.files[file]) {
    throw new Error('An existing file differs or has unsafe permissions. Choose a new --bin or --skills directory: '+to)
  }
}
function missing(error) {
  if (error.code !== 'ENOENT') throw error
}
for (const {from,to,mode} of pending) {
  await mkdir(dirname(to),{recursive:true,mode:0o755})
  await copyFile(from,to,constants.COPYFILE_EXCL)
  await chmod(to,mode)
}
console.log('MALT CLI and adapter installed in '+bin)
console.log('Skill installed in '+join(skills,'malt-todo'))
console.log('Use a new Agent session. Run malt app list to inspect local connections.')
