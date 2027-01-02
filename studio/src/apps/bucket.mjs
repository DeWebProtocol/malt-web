import { migrationPlan } from './migration.mjs'
import { inspectPackage, resolveBinding } from './packages.mjs'
import {
  dataLimit, encodeRecord, hasFields, recordCount, recordLimit,
  validateEmbeddedLock, validateLock, validatePath, validateRecords
} from '../../../studio-apps/format.mjs'

const packagePath = 'app/package.json'
const directoryLimit = 3 * recordCount
const decoder = new TextDecoder('utf-8', { fatal: true })

export function hasAppLayout(entries) {
  return entries.some(e => e.name === 'app.json' && e.kind === 'file')
}

const detachedPath = 'app.uninstalled.json'

// Both names are user-visible. Never replace an existing file or directory.
export function canMoveBinding(entries, restore) {
  const source = restore ? detachedPath : 'app.json'
  const target = restore ? 'app.json' : detachedPath
  const inputs = entries.filter(e => e.name === source)
  return inputs.length === 1 && inputs[0].kind === 'file' && !entries.some(e => e.name === target)
}

function upload(path, text) {
  return { path, file: new Blob([text], { type: 'application/json' }) }
}

// Keep the exact publisher and digest alongside the lock while detached.
// Restoring must never replay initial records or a migration.
export async function bindingMove(reader, current) {
  const restore = !current
  if (!canMoveBinding(reader.entries, restore)) throw new Error('Binding path unavailable')
  let release = current
  if (restore) {
    const bytes = await reader.readFile(detachedPath)
    if (bytes.byteLength > 2048) throw new Error('Invalid saved binding')
    const text = decoder.decode(bytes)
    const saved = JSON.parse(text)
    if (!hasFields(saved, ['lock', 'publisherId', 'sha256']) || text !== JSON.stringify(saved))
      throw new Error('Invalid saved binding')
    release = await resolveBinding(validateLock(saved.lock), reader.signal)
    if (release.publisherId !== saved.publisherId || release.sha256 !== saved.sha256)
      throw new Error('Saved release identity changed')
    await readRecords(reader)
  }
  if (release.source !== 'store') throw new Error('Only store installations have bindings')
  const { id, version } = release.pkg.manifest
  const lock = validateLock({ id, version, root: release.release })
  const saved = { lock, publisherId: release.publisherId, sha256: release.sha256 }
  return {
    release,
    files: [upload(restore ? 'app.json' : detachedPath, JSON.stringify(restore ? lock : saved))],
    deletions: [{ kind: 'delete-path', path: restore ? detachedPath : 'app.json', expectedKind: 'file' }]
  }
}

// Install and edit transactions use signed preserve. An update never replays
// first-install data, copies executable assets or grants rights to a new app.
export function installation(app, current, migration) {
  if (app.source !== 'store') throw new Error('Only catalog releases can be installed')
  const { id, version, dataVersion } = app.pkg.manifest
  const lock = validateLock({ id, version, root: app.release })
  if (current && (current.source !== 'store' || current.pkg.manifest.id !== id ||
      current.publisherId !== app.publisherId || current.release === app.release)) {
    throw new Error('Choose a different release of the same application and publisher.')
  }
  const files = [upload('app.json', JSON.stringify(lock))]
  if (current && current.pkg.manifest.dataVersion !== dataVersion) {
    migrationPlan(current, app)
    if (!migration || migration.root !== current.root || migration.from !== current.release || migration.to !== app.release) {
      throw new Error('The data migration does not match this version or snapshot.')
    }
    if (migration.changes.length) {
      const updates = dataChanges(current, { type: 'commit', id: 'migration', root: current.root, changes: migration.changes })
      return { files: files.concat(updates.files), deletions: updates.deletions }
    }
  }
  if (!current) {
    validateRecords(app.pkg.initial)
    for (const [path, value] of Object.entries(app.pkg.initial)) files.push(upload('data/' + path, encodeRecord(value)))
  }
  return { files, deletions: [] }
}

async function binding({ entries, readFile, signal, local, catalog }, loadRecords) {
  if (!hasAppLayout(entries)) return null
  const bytes = await readFile('app.json')
  if (bytes.byteLength > 1024) return null
  let lock
  try { lock = JSON.parse(decoder.decode(bytes)) } catch { return null }
  if (lock?.root && lock?.id && lock?.version) {
    const release = resolveBinding(validateLock(lock), signal, catalog)
    if (local) return release
    // After verifying the store lock, the host can verify this snapshot's
    // data while checking the catalog and package. Neither reaches an app
    // until both succeed. Keep preview compatibility checks ahead of reads.
    const [installed] = await Promise.all([release, loadRecords()])
    return installed
  }
  // Keep pre-store installations self-contained and explicitly separate from
  // store identity. Never infer a trusted Root from a package digest or ID.
  if (!lock?.sha256 || !entries.some(e => e.name === 'app' && e.kind === 'dir')) return null
  validateEmbeddedLock(lock)
  const app = await inspectPackage(await readFile(packagePath), lock.sha256)
  if (app.pkg.manifest.id !== lock.id || app.pkg.manifest.version !== lock.version) {
    throw new Error('Installed application differs from its lock.')
  }
  return { ...app, source: 'embedded' }
}

export async function readApplication(reader) {
  const { entries, local } = reader
  let pending
  const loadRecords = () => pending ??= readRecords(reader)
  const installed = await binding(reader, loadRecords)
  if (!installed && !local) return null
  if (local) {
    if (installed ? installed.release !== local.boundRoot || installed.source !== 'store' ||
      installed.pkg.manifest.id !== local.pkg.manifest.id ||
      installed.pkg.manifest.dataVersion !== local.pkg.manifest.dataVersion
      : local.boundRoot || entries.some(e => e.name !== 'data' || e.kind !== 'dir')) {
      throw new Error('The local preview no longer matches this Bucket. Close it to continue.')
    }
  }
  return { ...(local || installed), ...await loadRecords() }
}

async function readRecords({ entries, readFile, readDirectory, signal }) {
  const records = Object.create(null)
  const queue = []
  if (entries.some(e => e.name === 'data')) queue.push('')
  let files = 0
  let total = 0
  const directories = new Set()
  for (const prefix of queue) {
    signal?.throwIfAborted()
    const items = await readDirectory(prefix ? 'data/' + prefix : 'data')
    const paths = []
    for (const { kind, name } of items) {
      const path = prefix ? prefix + '/' + name : name
      if (kind === 'dir') {
        validatePath(path + '/record.json')
        directories.add(path)
        if (directories.size > directoryLimit) throw new Error('Too many app directories')
        queue.push(path)
      } else {
        validatePath(path)
        if (kind !== 'file' || ++files > recordCount) throw new Error('Invalid app directory')
        paths.push(path)
      }
    }
    let index = 0
    async function worker() {
      while (index < paths.length) {
        signal?.throwIfAborted()
        const path = paths[index++]
        const bytes = await readFile('data/' + path)
        total += bytes.byteLength
        if (bytes.byteLength > recordLimit || total > dataLimit) throw new Error('App data exceeds limits')
        records[path] = JSON.parse(decoder.decode(bytes))
      }
    }
    await Promise.all(Array.from({ length: Math.min(4, paths.length) }, worker))
  }
  validateRecords(records)
  return { records, directories }
}

export function dataChanges(session, message) {
  if (session.source === 'embedded' && !session.pkg.manifest.permissions.includes('data.write')) throw new Error('Read-only application')
  if (!hasFields(message, ['type', 'root', 'id', 'changes']) || message.type !== 'commit' ||
      message.root !== session.root || typeof message.id !== 'string' || !message.id || message.id.length > 64 ||
      !Array.isArray(message.changes) || !message.changes.length || message.changes.length > recordCount) {
    throw new Error('Invalid edit or stale application snapshot')
  }
  const files = []
  const deletions = []
  const touched = new Set()
  // UnixFS retains empty parent directories after deleting their last record.
  // A successful commit must still fit the next verified read.
  const directories = new Set(session.directories)
  const next = { ...session.records }
  for (const item of message.changes) {
    const path = item?.path
    validatePath(path)
    if (touched.has(path)) throw new Error('Duplicate app edit')
    touched.add(path)
    const target = 'data/' + path
    if (hasFields(item, ['path', 'delete']) && item.delete === true) {
      if (Object.hasOwn(next, path)) deletions.push({ kind: 'delete-path', path: target, expectedKind: 'file' })
      delete next[path]
    } else if (hasFields(item, ['path', 'value'])) {
      for (let i = path.indexOf('/'); i !== -1; i = path.indexOf('/', i + 1)) directories.add(path.slice(0, i))
      if (directories.size > directoryLimit) throw new Error('Too many app directories')
      const text = encodeRecord(item.value)
      if (JSON.stringify(next[path]) !== text) files.push(upload(target, text))
      next[path] = item.value
    } else throw new Error('Unknown app edit')
  }
  validateRecords(next)
  // Older clients rely on their shared revision marker. Never add one to a store instance.
  if (session.source === 'embedded' && (files.length || deletions.length)) {
    files.push(upload('app/revision.json', JSON.stringify(crypto.randomUUID())))
  }
  return { files, deletions }
}
