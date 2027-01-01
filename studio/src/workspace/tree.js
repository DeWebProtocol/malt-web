import { joinMaltPath } from '../lib/malt-client.mjs'

export function createTree(state, actions, lifetime) {
  const {
    currentPath,
    directoryCache,
    loadedTreeDirectories,
    treeExpanded,
    treeDirectoryLoading,
    treeDirectoryErrors,
    rootNavigationActive,
    directoryVerification,
    pathValidation,
    treeDirectoryLoadTasks,
    treeIndentBasePx,
    treeIndentStepPx
  } = state

  let treeDirectoryLoadSequence = 0

  function invalidateTreeDirectoryTransientState() {
    treeDirectoryLoadTasks.clear()
    treeDirectoryLoading.value = {}
    treeDirectoryErrors.value = {}
  }

  function advanceTreeNavigationGeneration() {
    lifetime.rootNavigationGeneration += 1
    invalidateTreeDirectoryTransientState()
    return lifetime.rootNavigationGeneration
  }

  function resetTreeState() {
    advanceTreeNavigationGeneration()
    rootNavigationActive.value = false
    lifetime.directoryVerificationSequence += 1
    directoryVerification.value = null
    pathValidation.value = null
    directoryCache.value = {}
    loadedTreeDirectories.value = {}
    treeExpanded.value = { '': true }
  }

  function cacheDirectoryEntries(path, nextEntries) {
    const cleanPath = actions.normalizeOptionalPath(path)
    directoryCache.value = {
      ...directoryCache.value,
      [cleanPath]: nextEntries
    }
    loadedTreeDirectories.value = {
      ...loadedTreeDirectories.value,
      [cleanPath]: true
    }
    if (!Object.prototype.hasOwnProperty.call(treeExpanded.value, cleanPath)) {
      treeExpanded.value = {
        ...treeExpanded.value,
        [cleanPath]: true
      }
    }
  }

  function explorerDirectoryPaths(path) {
    const paths = ['']
    const segments = actions.normalizeOptionalPath(path).split('/').filter(Boolean)
    let cursor = ''
    for (const segment of segments) {
      cursor = joinMaltPath(cursor, segment)
      paths.push(cursor)
    }
    return paths
  }

  function treeDirectoryTaskKey(path, snapshot) {
    return [
      snapshot.generation,
      snapshot.root,
      snapshot.bucketID,
      snapshot.path,
      actions.normalizeOptionalPath(path)
    ].join('\n')
  }

  function setTreeDirectoryLoading(path, token = '') {
    const directoryPath = actions.normalizeOptionalPath(path)
    const next = { ...treeDirectoryLoading.value }
    if (token) {
      next[directoryPath] = token
    } else {
      delete next[directoryPath]
    }
    treeDirectoryLoading.value = next
  }

  function setTreeDirectoryError(path, failure = null) {
    const directoryPath = actions.normalizeOptionalPath(path)
    const next = { ...treeDirectoryErrors.value }
    if (failure) {
      next[directoryPath] = failure instanceof Error ? failure.message : String(failure)
    } else {
      delete next[directoryPath]
    }
    treeDirectoryErrors.value = next
  }

  async function loadVerifiedTreeDirectory(path, snapshot) {
    const directoryPath = actions.normalizeOptionalPath(path)
    if (!actions.workspaceSnapshotMatches(snapshot)) {
      return false
    }
    if (loadedTreeDirectories.value[directoryPath]) {
      return true
    }
    const taskKey = treeDirectoryTaskKey(directoryPath, snapshot)
    const existingTask = treeDirectoryLoadTasks.get(taskKey)
    if (existingTask) {
      return existingTask
    }
    const token = String(++treeDirectoryLoadSequence)
    setTreeDirectoryLoading(directoryPath, token)
    setTreeDirectoryError(directoryPath)
    const task = (async () => {
      try {
        await actions.requireSession()
        const { manifest, loadedEntries } = await actions.loadDirectoryEntries(directoryPath, {
          snapshot
        })
        if (!actions.workspaceSnapshotMatches(snapshot)) {
          return false
        }
        if (!manifest.authentication) {
          throw new Error('directory response did not include ProofList material')
        }
        await actions.verifyContentAndMark(directoryPath, manifest, snapshot, null, actions.withExplorerVerifier)
        if (!actions.workspaceSnapshotMatches(snapshot)) {
          return false
        }
        cacheDirectoryEntries(directoryPath, loadedEntries)
        return true
      } catch (err) {
        if (actions.workspaceSnapshotMatches(snapshot) && treeDirectoryLoading.value[directoryPath] === token) {
          setTreeDirectoryError(directoryPath, err)
        }
        throw err
      } finally {
        if (treeDirectoryLoadTasks.get(taskKey) === task) {
          treeDirectoryLoadTasks.delete(taskKey)
        }
        if (treeDirectoryLoading.value[directoryPath] === token) {
          setTreeDirectoryLoading(directoryPath)
        }
      }
    })()
    treeDirectoryLoadTasks.set(taskKey, task)
    return task
  }

  async function hydrateExplorerRoute(path, snapshot) {
    for (const directoryPath of explorerDirectoryPaths(path)) {
      if (!actions.workspaceSnapshotMatches(snapshot)) {
        return
      }
      if (loadedTreeDirectories.value[directoryPath]) {
        continue
      }
      try {
        const loaded = await loadVerifiedTreeDirectory(directoryPath, snapshot)
        if (!loaded) {
          return
        }
      } catch {
        return
      }
    }
  }

  function seedTreePath(path) {
    const segments = actions.normalizeOptionalPath(path).split('/').filter(Boolean)
    if (segments.length === 0) {
      return
    }

    const nextCache = { ...directoryCache.value }
    let parentPath = ''
    let cursor = ''
    for (const segment of segments) {
      cursor = joinMaltPath(cursor, segment)
      const parentEntries = nextCache[parentPath] || []
      if (!loadedTreeDirectories.value[parentPath] && !parentEntries.some((entry) => entry.path === cursor)) {
        nextCache[parentPath] = [
          ...parentEntries,
          {
            name: segment,
            path: cursor,
            kind: 'dir',
            storageKind: '',
            key: '',
            payload: '',
            size: null,
            error: ''
          }
        ].sort(actions.compareEntries)
      }
      parentPath = cursor
    }
    directoryCache.value = nextCache
  }

  function expandTreeAncestors(path) {
    const next = { ...treeExpanded.value, '': true }
    const segments = actions.normalizeOptionalPath(path).split('/').filter(Boolean)
    let cursor = ''
    for (const segment of segments) {
      cursor = joinMaltPath(cursor, segment)
      next[cursor] = true
    }
    treeExpanded.value = next
  }

  function buildTreeRows(parentEntries, depth) {
    const rows = []
    for (const entry of parentEntries) {
      const expanded = Boolean(treeExpanded.value[entry.path])
      rows.push({
        entry,
        depth,
        expanded
      })
      if (entry.kind === 'dir' && expanded) {
        rows.push(...buildTreeRows(directoryCache.value[entry.path] || [], depth + 1))
      }
    }
    return rows
  }

  function treeRowStyle(depth) {
    const level = Number.isFinite(depth) ? Math.max(0, depth) : 0
    return {
      '--tree-indent': `${treeIndentBasePx + level * treeIndentStepPx}px`
    }
  }

  async function toggleTreeDirectory(entry) {
    if (!entry) {
      return
    }
    const path = actions.normalizeOptionalPath(entry.path)
    const snapshot = actions.captureWorkspaceSnapshot(currentPath.value)
    if (entry.kind === 'unknown') {
      const token = String(++treeDirectoryLoadSequence)
      setTreeDirectoryLoading(path, token)
      setTreeDirectoryError(path)
      try {
        entry = await actions.statEntry(entry, { silent: true, snapshot })
        if (!actions.workspaceSnapshotMatches(snapshot)) {
          return
        }
        if (!entry || entry.kind === 'unknown') {
          setTreeDirectoryError(path, entry?.error || 'path type could not be resolved')
          return
        }
      } finally {
        if (treeDirectoryLoading.value[path] === token) {
          setTreeDirectoryLoading(path)
        }
      }
    }
    if (!entry || entry.kind !== 'dir') {
      return
    }
    const expanded = Boolean(treeExpanded.value[path])
    const hasLoadError = Boolean(treeDirectoryErrors.value[path])
    if (expanded && !hasLoadError) {
      treeExpanded.value = {
        ...treeExpanded.value,
        [path]: false
      }
      return
    }
    treeExpanded.value = {
      ...treeExpanded.value,
      [path]: true
    }
    if (loadedTreeDirectories.value[path]) {
      return
    }
    try {
      await loadVerifiedTreeDirectory(path, snapshot)
      void hydrateExplorerRoute(currentPath.value, snapshot)
    } catch {
      // The row keeps its own retryable error state; current content remains usable.
    }
  }
  return {
    advanceTreeNavigationGeneration,
    resetTreeState,
    cacheDirectoryEntries,
    hydrateExplorerRoute,
    seedTreePath,
    expandTreeAncestors,
    buildTreeRows,
    treeRowStyle,
    toggleTreeDirectory
  }
}
