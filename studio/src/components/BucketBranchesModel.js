import { accountRequest } from '../lib/account-access.mjs'
import { createBucketBranch, createBranchCommitReader } from '../lib/malt-client.mjs'
import { deviceSource } from '../lib/commit-signing.mjs'
import { branchChanges } from '../lib/branch-changes.mjs'
import { cell, derived, bindings } from '../state/store.js'
export function createBucketBranchesModel(props, effects) {
  const dialog = cell(null)
  const branches = cell([])
  const selected = cell(null)
  const latest = cell(false)
  const versions = cell([])
  const commit = derived(() => versions.value[0])
  const expanded = cell(null)
  const hasPrevious = derived(() => Boolean(versions.value.at(-1)?.parents?.[0]))
  // null means no verified comparison has completed for this selection.
  const changes = cell(null)
  const progress = cell(null)
  const compareMain = cell(false)
  const name = cell('')
  const failure = cell('')
  const created = cell('')
  const busy = cell(false)
  const saving = cell(false)
  const main = derived(() => branches.value.find((item) => item.kind === 'main'))
  const query = cell('')
  const pageSize = 60
  const limit = cell(pageSize)
  const filtered = derived(() => {
    const text = query.value.trim().toLowerCase()
    const rows = changes.value ?? []
    return text ? rows.filter((row) => row.path.toLowerCase().includes(text)) : rows
  })
  effects.observe(query, () => {
    limit.value = pageSize
  })

  let request
  function cancel() {
    request?.abort()
    request = null
    progress.value = null
    busy.value = false
    saving.value = false
  }
  function reset() {
    branches.value = []
    selected.value = null
    versions.value = []
    expanded.value = null
    changes.value = null
    name.value = ''
    failure.value = ''
    created.value = ''
  }
  effects.stop(cancel)
  effects.observe(
    [
      () => props.access.bucketID,
      () => props.access.baseURL,
      () => props.access.apiKey,
      () => props.access.layout
    ],
    () => {
      cancel()
      dialog.value?.close()
      reset()
    }
  )

  async function run(operation, permission = 'read') {
    cancel()
    request = new AbortController()
    const { signal } = request
    failure.value = ''
    created.value = ''
    busy.value = true
    saving.value = permission === 'write'
    try {
      await props.authorize(permission)
      signal.throwIfAborted()
      await operation({ ...props.access, signal })
    } catch (err) {
      if (!signal.aborted) failure.value = err.message || String(err)
    } finally {
      if (!signal.aborted) {
        progress.value = null
        busy.value = false
        saving.value = false
      }
    }
  }

  const versionsPerPage = 5
  async function loadPage(access, branch) {
    const signal = AbortSignal.any([access.signal, AbortSignal.timeout(30_000)])
    const read = createBranchCommitReader({ ...access, signal })
    const seen = new Set(versions.value.map(item => item.id))
    for (let i = 0; i < (latest.value ? 1 : versionsPerPage); i++) {
      const tail = versions.value.at(-1)
      // Merge commits sign the original branch head as their first parent.
      const next = tail ? { commit_id: tail.parents?.[0], root: tail.base_root } : branch
      if (!next?.commit_id) break
      if (!next.root || seen.has(next.commit_id)) throw new Error('Invalid version history')
      const commit = await read(next)
      signal.throwIfAborted()
      seen.add(commit.id)
      versions.value = [...versions.value, commit]
    }
  }

  function previous() {
    if (!hasPrevious.value || busy.value) return
    latest.value = false
    return run(loadPage)
  }

  async function inspect(access, branch) {
    selected.value = branch
    versions.value = []
    expanded.value = null
    changes.value = null
    query.value = ''
    limit.value = pageSize
    if (!branch?.commit_id) return
    await loadPage(access, branch)
  }

  function toggleVersion(result, againstMain = false) {
    if (saving.value || !versions.value.includes(result)) return
    const collapse = result === expanded.value && againstMain === compareMain.value
    cancel()
    expanded.value = collapse ? null : result
    compareMain.value = againstMain
    changes.value = null
    failure.value = ''
    query.value = ''
    limit.value = pageSize
    if (collapse || !props.writable) return
    const before = againstMain ? main.value.root : result.base_root
    return run(async (access) => {
      if (before === result.root) {
        changes.value = []
        return
      }
      progress.value = 'Loading version delta…'
      const writer = await props.createWriter()
      const stop = () => writer.terminate()
      access.signal.addEventListener('abort', stop, { once: true })
      try {
        access.signal.throwIfAborted()
        const rows = await branchChanges(access, before, result.root, writer, (message) => {
          if (!access.signal.aborted) progress.value = message
        })
        access.signal.throwIfAborted()
        changes.value = rows
      } finally {
        access.signal.removeEventListener('abort', stop)
        stop()
      }
    })
  }

  function select(branch) {
    if (!branch || saving.value || branch === selected.value) return
    name.value = ''
    compareMain.value = false
    run((access) => inspect(access, branch))
  }

  async function refresh(access, preferred) {
    const refs = await props.loadBranches(access.signal)
    access.signal.throwIfAborted()
    branches.value = refs
    compareMain.value = false
    const branch =
      refs.find((item) => item.name === preferred) || refs.find((item) => item.root === props.root) || refs[0]
    name.value = ''
    await inspect(access, branch)
  }

  function open() {
    reset()
    dialog.value.showModal()
    latest.value = false
    run(async access => {
      try {
        const pref = await accountRequest(['buckets', access.bucketID, 'preferences'],
          AbortSignal.any([access.signal, AbortSignal.timeout(3000)]))
        access.signal.throwIfAborted()
        latest.value = pref?.bucket_id === access.bucketID && pref.history === 'latest'
      } catch {
        // Older Gateways have no display preference. Keep full history.
        access.signal.throwIfAborted()
      }
      await refresh(access, props.conflict)
    })
  }

  function create() {
    const source = selected.value
    const draft = name.value.trim()
    if (!props.writable || busy.value || !draft || !commit.value || commit.value.id !== source?.commit_id) return
    run(async (access) => {
      const branch = await createBucketBranch(access, source, draft)
      access.signal.throwIfAborted()
      created.value = branch.name
      name.value = ''
      await refresh(access, branch.name)
    }, 'write')
  }
  return bindings(
    {
      dialog,
      branches,
      selected,
      commit,
      versions,
      latest,
      expanded,
      hasPrevious,
      changes,
      progress,
      compareMain,
      name,
      failure,
      created,
      busy,
      saving,
      main,
      query,
      limit,
      filtered
    },
    { pageSize, versionsPerPage, cancel, run, toggleVersion, previous, select, refresh, open, create, deviceSource },
    ['dialog']
  )
}
