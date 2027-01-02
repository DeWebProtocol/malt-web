import { open } from 'node:fs/promises'
import { randomUUID } from 'node:crypto'
import { parseArgs } from 'node:util'
import { validateCatalog, validateLock, validateRecords, catalogLimit } from '../format.mjs'
import { readTodo } from './src/records.mjs'
import { projectReport } from './src/agent.mjs'

async function readJSON(stream, limit) {
  let size = 0
  const chunks = []
  for await (const chunk of stream) {
    size += chunk.length
    if (size > limit) throw new Error('Limit')
    chunks.push(chunk)
  }
  return JSON.parse(new TextDecoder('utf-8', {fatal:true}).decode(Buffer.concat(chunks)))
}

async function main() {
  const {values} = parseArgs({options:{
    catalog:{type:'string'}, 'root-task':{type:'string'}, complete:{type:'string'}, request:{type:'string'}
  }})
  if (values.request !== undefined && (values.complete === undefined ||
      !/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/.test(values.request))) throw new Error('Request')
  const catalog = await open(values.catalog, 'r')
  let releases
  try {
    releases = validateCatalog(await readJSON(catalog.createReadStream(), catalogLimit)).apps
  } finally { await catalog.close() }
  // Go JSON escapes HTML characters. Allow expansion on the pipe, then
  // enforce the SDK limits on the decoded records.
  const input = await readJSON(process.stdin, 26 * 1024 * 1024)
  const {id, version, root} = validateLock(input.lock)
  const release = releases.find(r => r.root === root && r.manifest.id === id && r.manifest.version === version)
  if (id !== 'studio.todo' || release?.status !== 'published' || release.manifest.dataVersion !== 2 ||
      input.complete !== true || typeof input.root !== 'string' || !/^b[a-z2-7]{15,255}$/.test(input.root) ||
      typeof input.bucket_id !== 'string' || !/^[a-zA-Z0-9_-]{1,128}$/.test(input.bucket_id)) throw new Error('Binding')
  const state = readTodo(validateRecords(input.records))
  const report = projectReport(state, values['root-task'], values.complete)
  const target = {app:id, bucket_id:input.bucket_id, root:input.root}
  return values.complete !== undefined
    ? {...target, request:values.request ?? randomUUID(), action:'complete', project:report.project, task:values.complete, expected:false}
    : {...target, version, releaseRoot:root, dataVersion:2, scope:'manifest', complete:true, ...report}
}

try {
  process.stdout.write(JSON.stringify(await main()) + '\n')
} catch {
  process.stderr.write('{"code":"INVALID_TODO_VIEW"}\n')
  process.exitCode = 1
}
