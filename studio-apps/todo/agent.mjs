import { open } from 'node:fs/promises'
import { randomUUID } from 'node:crypto'
import { parseArgs } from 'node:util'
import { validateCatalog, validateLock, validateRecords, catalogLimit } from '../format.mjs'
import { readTodo } from './src/records.mjs'
import { projectReport } from './src/agent.mjs'
import { completionPlan } from './src/completion.mjs'
import { buildTree } from './src/model.mjs'
import { inboxOf, workViews } from './src/daily.mjs'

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

function options() {
  const {values, positionals, tokens} = parseArgs({allowPositionals:true,tokens:true,options:{
    catalog:{type:'string'}, 'root-task':{type:'string'}, complete:{type:'string'}, request:{type:'string'},
    project:{type:'string'}, details:{type:'boolean'}
  }})
  const seen = new Set()
  for (const {type,name} of tokens) if (type === 'option') {
    if (seen.has(name)) throw new Error('Duplicate option')
    seen.add(name)
  }
  const [mode, action, task] = positionals
  if (!positionals.length) {
    if (!values['root-task'] || values.project !== undefined || values.details) throw new Error('Root')
  } else {
    if (values['root-task'] !== undefined || values.complete !== undefined ||
        !['projects','tree','board','propose'].includes(mode) ||
        (mode === 'projects' ? values.project !== undefined : !values.project?.trim()) ||
        (values.details && mode !== 'tree')) throw new Error('Usage')
    if (mode === 'propose') {
      if (positionals.length !== 3 || action !== 'complete' || !task) throw new Error('Action')
      values.complete = task
    } else if (positionals.length !== 1) throw new Error('Arguments')
  }
  return {...values,mode}
}

function projectID(projects, selector) {
  // Titles (including those resembling IDs) are untrusted. Never pick the
  // first of several matches. An explicit ID always selects by identity.
  const fold = s => s.trim().normalize('NFC').toLowerCase()
  const matches = projects.filter(p=>selector.startsWith('id:') ? p.id === selector.slice(3)
    : p.id === selector || fold(p.title) === fold(selector))
  if (matches.length !== 1) throw new Error('Project')
  return matches[0].id
}

async function main() {
  const values = options()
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
  if (id !== 'studio.todo' || release?.status !== 'published' || release.publisherId !== 'studio' || release.manifest.dataVersion !== 2 ||
      input.complete !== true || typeof input.root !== 'string' || !/^b[a-z2-7]{15,255}$/.test(input.root) ||
      typeof input.bucket_id !== 'string' || !/^[a-zA-Z0-9_-]{1,128}$/.test(input.bucket_id)) throw new Error('Binding')
  const state = readTodo(validateRecords(input.records))
  const target = {app:id, bucket_id:input.bucket_id, root:input.root}
  const snapshot = {...target, version, releaseRoot:root, dataVersion:2, scope:'manifest', complete:true}
  const {roots} = workViews(buildTree(state.tasks),inboxOf(state).id).projects
  if (values.mode === 'projects') return {...snapshot,projects:roots.map(({id,title,finished,total})=>
    ({id,title,finished,total}))}
  const project = values['root-task'] ?? projectID(roots,values.project)
  const report = projectReport(state, project, values.complete)
  if (values.complete !== undefined) {
    const intent = {...target, request:values.request ?? randomUUID(), action:'complete',
      project, task:values.complete, expected:false}
    if (values.request) completionPlan(input.records,intent)
    return intent
  }
  if (values.mode === 'board') {
    const byID = new Map(report.tasks.map(t=>[t.id,t]))
    const columns = Object.fromEntries(Object.entries(report.cards).map(([id,cards])=>
      [id,cards.map(key=>byID.get(key))]))
    return {...snapshot,project,columns,blocked:report.blocked}
  }
  if (values.details) {
    for (const task of report.tasks) {
      const {description,dueDate} = input.records['tasks/'+task.id+'.json']
      Object.assign(task,{description,dueDate})
    }
  }
  return {...snapshot,...report}
}

try {
  process.stdout.write(JSON.stringify(await main()) + '\n')
} catch {
  process.stderr.write('{"code":"INVALID_TODO_VIEW"}\n')
  process.exitCode = 1
}
