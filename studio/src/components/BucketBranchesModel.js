import { createBucketBranch, fetchBranchCommit } from '../lib/malt-client.mjs'
import { deviceSource } from '../lib/commit-signing.mjs'
import { branchChanges } from '../lib/branch-changes.mjs'
import { cell, derived, bindings } from '../state/store.js'
export function createBucketBranchesModel(props, effects) {
  const dialog = cell(null)
  const branches = cell([])
  const selected = cell(null)
  const commit = cell(null)
  const changes = cell([])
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
    return text ? changes.value.filter((row) => row.path.toLowerCase().includes(text)) : changes.value
  })
  effects.observe(query, () => {
    limit.value = pageSize
  })

  let request
  function cancel() {
    request?.abort()
    request = null
    busy.value = false
    saving.value = false
  }
  function reset() {
    branches.value = []
    selected.value = null
    commit.value = null
    changes.value = []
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
        busy.value = false
        saving.value = false
      }
    }
  }

  async function inspect(access, branch) {
    selected.value = branch
    commit.value = null
    changes.value = []
    query.value = ''
    limit.value = pageSize
    if (!branch?.commit_id) return
    const result = await fetchBranchCommit(access, branch)
    access.signal.throwIfAborted()
    commit.value = result
    const before = compareMain.value ? main.value.root : result.base_root
    const rows = await props.verify(access.signal, (provider) =>
      branchChanges(access, before, result.root, provider)
    )
    access.signal.throwIfAborted()
    changes.value = rows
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
    run((access) => refresh(access, props.conflict))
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
      changes,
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
    { pageSize, cancel, run, inspect, select, refresh, open, create, deviceSource },
    ['dialog']
  )
}
