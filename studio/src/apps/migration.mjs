import { validateRecords, compareVersions } from '../../../studio-apps/format.mjs'

export function migrationPlan(current, target) {
  const from = current.pkg.manifest.dataVersion
  const to = target.pkg.manifest.dataVersion
  if (from === to) return []
  if (current.source !== 'store' || target.source !== 'store' || current.publisherId !== target.publisherId ||
      target.pkg.manifest.id !== current.pkg.manifest.id || to < from ||
      compareVersions(target.pkg.manifest.version, current.pkg.manifest.version) <= 0) {
    throw new Error('Unsupported data format or downgrade. Keep the installed version.')
  }
  const scripts = target.pkg.migrations ?? {}
  const step = (start, end) => ({ from: start, to: end, code: scripts[start + '-' + end] })
  const direct = step(from, to)
  if (direct.code) return [direct]
  const steps = []
  for (let n = from; n < to; n++) {
    const next = step(n, n + 1)
    if (!next.code) throw new Error('Missing data migration from ' + n + ' to ' + (n + 1))
    steps.push(next)
  }
  return steps
}

// Only this fixed bootstrap runs in the isolated frame. Reviewed application
// code runs in a disposable worker with no DOM, network or Studio port.
const host = `<!doctype html><meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'unsafe-inline'; worker-src blob:; connect-src 'none'">
<script>
addEventListener('message', event => {
  if (event.source !== parent || !event.ports.length) return
  const port = event.ports[0]
  const { code, ...input } = event.data
  const worker = new Worker(URL.createObjectURL(new Blob([code,
    '\\nself.onmessage = async ({data}) => { try { await migrate(data.draft, data.from, data.to); self.postMessage(data.draft) } catch { self.postMessage(null) } }'
  ], { type: 'text/javascript' })))
  worker.onerror = () => port.postMessage(null)
  worker.onmessage = ({data}) => { worker.terminate(); port.postMessage(data) }
  worker.postMessage(input)
}, {once:true})
</script>`

function runStep(input) {
  return new Promise((resolve, reject) => {
    const frame = document.createElement('iframe')
    frame.hidden = true
    frame.setAttribute('sandbox', 'allow-scripts')
    const { port1, port2 } = new MessageChannel()
    const timeout = setTimeout(() => finish(null), 10000)
    function finish(result) {
      clearTimeout(timeout)
      frame.remove()
      port1.close()
      if (result == null) reject(new Error('Migration failed or timed out. No changes sent.'))
      else resolve(result)
    }
    port1.onmessage = ({ data }) => finish(data)
    frame.onload = () => {
      try { frame.contentWindow.postMessage(input, '*', [port2]) }
      catch { finish(null) }
    }
    frame.srcdoc = host
    document.body.append(frame)
  })
}

// Keep intermediate changes private. Validate every step before passing the
// draft forward. The host computes the complete change set against one base.
export async function prepareMigration(current, target, run = runStep) {
  const steps = migrationPlan(current, target)
  if (!steps.length) return
  let draft = structuredClone(current.records)
  for (const step of steps) draft = validateRecords(await run({ ...step, draft }))
  const changes = []
  for (const [path, value] of Object.entries(draft)) {
    if (JSON.stringify(current.records[path]) !== JSON.stringify(value)) changes.push({ path, value })
  }
  for (const path of Object.keys(current.records)) {
    if (!Object.hasOwn(draft, path)) changes.push({ path, delete: true })
  }
  return { root: current.root, from: current.release, to: target.release, changes }
}
