// Ship a single local Node module. No code is read from a user Bucket.
import { build } from 'vite'
import { fileURLToPath } from 'node:url'
import { resolve } from 'node:path'
import { mkdir, writeFile } from 'node:fs/promises'
import { createHash } from 'node:crypto'

const here = fileURLToPath(new URL('.',import.meta.url))
const out = resolve(process.argv[2] || resolve(here,'../../dist/agent'))
const buildResult = await build({
  root:here, configFile:false, publicDir:false, logLevel:'error',
  build:{ write:false, target:'esnext', minify:false, ssr:resolve(here,'agent.mjs'),
    rolldownOptions:{output:{format:'es'}} }
})
const {output} = Array.isArray(buildResult) ? buildResult[0] : buildResult
if (output.length !== 1 || !output[0].isEntry ||
    output[0].imports.some(id=>!id.startsWith('node:')) || output[0].dynamicImports.length) {
  throw new Error('The agent bundle must run with Node built-ins alone.')
}
const file = 'malt-todo.mjs'
const code = output[0].code
const checksum = createHash('sha256').update(code).digest('hex')
await mkdir(out,{recursive:true})
await writeFile(resolve(out,file),code)
await writeFile(resolve(out,file+'.sha256'),checksum+'  '+file+'\n')
console.log(checksum+'  '+file)
