import {
  appFallbackStorageKey,
  bucketCanOpen,
  joinMaltPath,
  pathBasename,
  pathParent,
  parseAppFallbackRoute,
  readContentBlob,
  readDirectory,
  resolveUnixFSPathType
} from '../lib/malt-client.mjs'
import { readStudioRoute, signInTarget, studioPath } from '../lib/studio-routes.mjs'
import { afterRender } from '../state/store.js'

export function createNavigation(state, actions, lifetime) {
  const {
    verifiedContentCache,
    baseURL,
    apiKey,
    buckets,
    bucketID,
    bucketHead,
    localHead,
    bucketStatus,
    root,
    currentPath,
    entries,
    directoryCache,
    loadedTreeDirectories,
    treeExpanded,
    busy,
    error,
    uploadResult,
    proofView,
    verifiedPaths,
    bucketPickerOpen,
    routeNavigationActive,
    rootNavigationActive,
    directoryVerification,
    pathValidation,
    openMenuPath,
    signedIn,
    navigationBusy,
    selectedBucket,
    displayPath,
    accountMenuOpen,
    accountPanel,
    isAdmin,
    authView,
    showFiles
  } = state

  async function loadRoot(nextPath = '', options = {}) {
    if (!root.value.trim()) {
      error.value = 'root is required'
      return
    }
    actions.closeFolderCreate()
    actions.closeEntryDelete()
    if (!options.preservePendingTree && pathValidation.value?.treeState) {
      restoreTreeState(pathValidation.value.treeState)
    }
    const routePath = actions.normalizeOptionalPath(nextPath)
    const verificationTiming =
      options.verificationTiming ||
      actions.startDirectoryVerificationTiming(
        routePath,
        options.content ? 'prefetched-content' : 'directory-request'
      )
    const generation = actions.advanceTreeNavigationGeneration()
    lifetime.directoryVerificationSequence += 1
    directoryVerification.value = null
    const previousTreeState = captureTreeState()
    currentPath.value = routePath
    const snapshot = captureWorkspaceSnapshot(routePath, generation, previousTreeState)
    pathValidation.value = {
      generation,
      path: routePath,
      root: snapshot.root,
      status: 'pending',
      treeState: previousTreeState
    }
    rootNavigationActive.value = true
    try {
      if (options.routeValidationContext) {
        options.routeValidationContext.snapshot = snapshot
        cacheVerifiedRouteDirectories(options.routeValidationContext.directories, snapshot)
      }
      openMenuPath.value = ''
      if (!options.deferExplorerHydration) {
        actions.seedTreePath(currentPath.value)
      }
      actions.expandTreeAncestors(currentPath.value)
      if (options.syncURL !== false) {
        syncBrowserLocation(options.history || 'push')
      }
      const targetResult = await refreshDirectory(snapshot, options.content, {
        suppressError: Boolean(options.routeValidationFactory),
        verificationTiming
      })
      if (!workspaceSnapshotMatches(snapshot)) {
        return null
      }
      // A verified target ProofList binds the complete path to the selected root,
      // and refreshDirectory also verifies the current manifest payload bytes.
      // Do not re-read ancestor manifests for a directory that already passed that
      // target-local gate. The route fallback is only needed to distinguish a file
      // deep link after directory parsing fails.
      let routeValidationTask = null
      if (!targetResult.loaded && !targetResult.directoryParsed && options.routeValidationFactory) {
        routeValidationTask = settleAsync(Promise.resolve().then(() => options.routeValidationFactory()))
      }
      void finalizeDirectoryNavigation(snapshot, targetResult, routeValidationTask, options)
      return targetResult.loaded ? snapshot : null
    } catch (err) {
      if (workspaceSnapshotMatches(snapshot)) {
        failDirectoryNavigation(snapshot, err)
      }
      return null
    } finally {
      if (generation === lifetime.rootNavigationGeneration) {
        rootNavigationActive.value = false
      }
    }
  }

  function settleAsync(task) {
    return Promise.resolve(task).then(
      (value) => ({ status: 'fulfilled', value }),
      (reason) => ({ status: 'rejected', reason })
    )
  }

  async function finalizeDirectoryNavigation(snapshot, targetResult, routeValidationTask, options) {
    try {
      if (!workspaceSnapshotMatches(snapshot)) {
        return
      }
      if (!targetResult.loaded && routeValidationTask) {
        const routeValidationResult = await routeValidationTask
        if (!workspaceSnapshotMatches(snapshot)) {
          return
        }
        if (routeValidationResult.status === 'rejected') {
          failDirectoryNavigation(snapshot, routeValidationResult.reason)
          return
        }
        const routeValidation = routeValidationResult.value
        cacheVerifiedRouteDirectories(routeValidation.directories, snapshot)
        if (!workspaceSnapshotMatches(snapshot)) {
          return
        }
        if (routeValidation.routeType === 'file') {
          invalidateCachedDirectory(snapshot.path)
          entries.value = []
          proofView.value = null
          await openVerifiedFileRoute(snapshot, routeValidation, options.routeContent)
          return
        }
      }

      if (!targetResult.loaded) {
        failDirectoryNavigation(
          snapshot,
          targetResult.error || new Error('current directory verification did not complete')
        )
        return
      }
      actions.cacheDirectoryEntries(snapshot.path, targetResult.loadedEntries)
      pathValidation.value = null
      void actions.hydrateExplorerRoute(snapshot.path, snapshot)
      actions.persistProfile()
      actions.scheduleSelectedWriterSessionWarmup()
    } catch (err) {
      if (workspaceSnapshotMatches(snapshot)) {
        failDirectoryNavigation(snapshot, err)
      }
    }
  }

  function cacheVerifiedRouteDirectories(directories, snapshot) {
    for (const directory of directories || []) {
      if (!workspaceSnapshotMatches(snapshot)) {
        return
      }
      const directoryPath = actions.normalizeOptionalPath(directory.path)
      const loadedEntries = directory.manifest.entries
        .map((entry) => lazyDirectoryEntry(directoryPath, entry))
        .sort(actions.compareEntries)
      actions.cacheDirectoryEntries(directoryPath, loadedEntries)
      actions.markVerification(directoryPath, true, snapshot.root)
    }
  }

  function invalidateCachedDirectory(path) {
    const directoryPath = actions.normalizeOptionalPath(path)
    const nextCache = { ...directoryCache.value }
    const nextLoaded = { ...loadedTreeDirectories.value }
    delete nextCache[directoryPath]
    delete nextLoaded[directoryPath]
    directoryCache.value = nextCache
    loadedTreeDirectories.value = nextLoaded
  }

  function failDirectoryNavigation(snapshot, failure) {
    if (!workspaceSnapshotMatches(snapshot)) {
      return
    }
    restoreTreeState(snapshot.treeState)
    entries.value = []
    proofView.value = null
    error.value = failure instanceof Error ? failure.message : String(failure || 'UnixFS path validation failed')
    pathValidation.value = {
      generation: snapshot.generation,
      path: snapshot.path,
      root: snapshot.root,
      status: 'failed',
      treeState: snapshot.treeState
    }
  }

  async function openVerifiedFileRoute(snapshot, routeValidation, content) {
    if (!workspaceSnapshotMatches(snapshot)) {
      return
    }
    const routePath = snapshot.path
    const parentPath = pathParent(routePath)
    const parentDirectory = (routeValidation.directories || []).find(
      (directory) => actions.normalizeOptionalPath(directory.path) === parentPath
    )
    const parentSnapshot = await loadRoot(parentPath, {
      syncURL: false,
      content: parentDirectory?.manifest,
      preservePendingTree: true
    })
    if (!parentSnapshot || !workspaceSnapshotMatches(parentSnapshot)) {
      return
    }
    await actions.previewFile(
      {
        name: pathBasename(routePath),
        path: routePath,
        kind: 'file',
        storageKind: content.storageKind,
        key: content.key,
        payload: content.payload,
        size: content.bytes.byteLength,
        error: ''
      },
      { syncURL: false, content }
    )
  }

  function captureTreeState() {
    return Object.freeze({
      directoryCache: { ...directoryCache.value },
      loadedTreeDirectories: { ...loadedTreeDirectories.value },
      treeExpanded: { ...treeExpanded.value }
    })
  }

  function restoreTreeState(state) {
    if (!state) {
      return
    }
    directoryCache.value = { ...state.directoryCache }
    loadedTreeDirectories.value = { ...state.loadedTreeDirectories }
    treeExpanded.value = { ...state.treeExpanded }
  }

  function captureWorkspaceSnapshot(path, generation = lifetime.rootNavigationGeneration, treeState = null) {
    const scope = actions.currentBucketScope()
    return Object.freeze({
      generation,
      baseURL: scope.baseURL,
      bucketID: scope.bucketID,
      apiKey: apiKey.value,
      layout: selectedBucket.value?.layout,
      root: root.value.trim(),
      path: actions.normalizeOptionalPath(path),
      treeState,
      scope
    })
  }

  function workspaceSnapshotMatches(snapshot) {
    if (
      !lifetime.componentActive ||
      !snapshot ||
      snapshot.generation !== lifetime.rootNavigationGeneration ||
      snapshot.root !== root.value.trim() ||
      snapshot.path !== currentPath.value ||
      snapshot.apiKey !== apiKey.value ||
      snapshot.layout !== selectedBucket.value?.layout
    ) {
      return false
    }
    return actions.bucketScopeIsCurrent(snapshot.scope)
  }

  async function openWorkspacePath(nextPath = '', options = {}) {
    const routePath = actions.normalizeOptionalPath(nextPath)
    if (!routePath) {
      await loadRoot('', options)
      return
    }
    await openAppRouteState(
      {
        bucketID: bucketID.value,
        path: routePath
      },
      options
    )
  }

  async function openAppRouteState(routeState, options = {}) {
    if (!routeState) {
      return
    }
    const routePath = actions.normalizeOptionalPath(routeState.path)
    if (!routeState.bucketID) {
      bucketPickerOpen.value = true
      if (options.syncURL !== false) {
        syncBrowserLocation(options.history || 'replace')
      }
      return
    }
    const routeBucket = buckets.value.find(
      (candidate) => candidate.id === routeState.bucketID && bucketCanOpen(candidate)
    )
    if (!routeBucket) {
      bucketPickerOpen.value = true
      bucketStatus.value = 'The Bucket in this URL is not available to the current account.'
      syncBrowserLocation('replace')
      return
    }
    bucketPickerOpen.value = false
    if (routeBucket.id !== bucketID.value) {
      await actions.openBucketWorkspace(routeBucket, routePath, {
        root: options.root,
        files: routeState.files,
        syncURL: false
      })
      if (options.syncURL !== false) {
        syncBrowserLocation(options.history || 'replace', routePath)
      }
      return
    }
    const restoredRoot = String(options.root || '').trim()
    if (restoredRoot && restoredRoot !== root.value.trim()) {
      localHead.value = restoredRoot === bucketHead.value?.root ? bucketHead.value : null
      root.value = restoredRoot
      verifiedPaths.value = {}
      entries.value = []
      actions.resetTreeState()
      actions.clearPreview()
      proofView.value = null
      bucketStatus.value = 'Using the version restored from this tab history.'
      actions.persistProfile()
    }
    if (!root.value) {
      currentPath.value = ''
      entries.value = []
      actions.resetTreeState()
      actions.clearPreview()
      proofView.value = null
      if (options.syncURL !== false) {
        syncBrowserLocation(options.history || 'replace')
      }
      actions.persistProfile()
      return
    }
    if (!routePath) {
      await loadRoot('', { syncURL: false })
      if (options.syncURL !== false) {
        syncBrowserLocation(options.history || 'replace')
      }
      return
    }
    busy.value = true
    state.readStatus.value = 'Loading item…'
    let verificationTiming = null
    try {
      const request = {
        baseURL: baseURL.value,
        root: root.value,
        path: routePath,
        ...actions.gatewayAccess()
      }
      await actions.requireSession()
      verificationTiming = actions.startDirectoryVerificationTiming(routePath, 'route-content-request')
      const contentResult = await settleAsync(
        actions.withDaemonTimeout('read route path', (signal) => readContentBlob({ ...request, signal }))
      )
      if (contentResult.status === 'rejected') {
        throw contentResult.reason
      }
      actions.markVerificationTiming(verificationTiming, 'requestCompletedAt')
      const routeValidationContext = { snapshot: null, directories: [] }
      const routeValidationFactory = () =>
        actions.withDaemonTimeout('resolve UnixFS route type', async (signal) => {
          const routeType = await resolveUnixFSPathType({
            ...request,
            signal,
            verifyDirectory: async (path, manifest) => {
              await actions.verifyContentAndMark(path, manifest, { root: request.root })
              const directory = { path, manifest }
              routeValidationContext.directories.push(directory)
              if (routeValidationContext.snapshot && workspaceSnapshotMatches(routeValidationContext.snapshot)) {
                cacheVerifiedRouteDirectories([directory], routeValidationContext.snapshot)
              }
            }
          })
          return { routeType, directories: routeValidationContext.directories }
        })
      busy.value = false
      state.readStatus.value = ''
      await loadRoot(routePath, {
        syncURL: false,
        content: contentResult.value,
        deferExplorerHydration: true,
        routeContent: contentResult.value,
        routeValidationContext,
        routeValidationFactory,
        verificationTiming
      })
      if (options.syncURL !== false) {
        syncBrowserLocation(options.history || 'replace', routePath)
      }
      return
    } catch (err) {
      actions.finishDirectoryVerificationTiming(verificationTiming, 'failed', err)
      busy.value = false
      state.readStatus.value = ''
      error.value = err instanceof Error ? err.message : String(err)
      if (options.syncURL !== false) {
        syncBrowserLocation(options.history || 'replace', routePath)
      }
      return
    }
  }

  async function refreshDirectory(
    snapshot = captureWorkspaceSnapshot(currentPath.value),
    prefetchedContent = null,
    options = {}
  ) {
    if (!workspaceSnapshotMatches(snapshot)) {
      return { loaded: false, loadedEntries: [] }
    }
    const directoryPath = snapshot.path
    const verificationID = ++lifetime.directoryVerificationSequence
    let directoryParsed = false
    directoryVerification.value = null
    error.value = ''
    actions.clearPreview()
    proofView.value = null
    try {
      await actions.requireSession()
      const { manifest, loadedEntries } = await loadDirectoryEntries(directoryPath, {
        snapshot,
        content: prefetchedContent
      })
      actions.markVerificationTiming(options.verificationTiming, 'requestCompletedAt')
      directoryParsed = true
      if (!manifest.authentication) {
        throw new Error('directory response did not include ProofList material')
      }
      if (!workspaceSnapshotMatches(snapshot)) {
        return { loaded: false, loadedEntries: [] }
      }
      // Render the untrusted directory names immediately, but keep the workspace
      // locked and uncached until local proof and payload verification succeeds.
      entries.value = loadedEntries
      directoryVerification.value = {
        id: verificationID,
        path: directoryPath,
        root: snapshot.root
      }
      proofView.value = {
        path: directoryPath,
        kind: 'dir',

        authentication: manifest.authentication,
        pending: true,
        verification: null
      }
      await afterRender()
      if (!workspaceSnapshotMatches(snapshot)) {
        return { loaded: false, loadedEntries: [] }
      }
      const verification = await actions.verifyContentAndMark(
        directoryPath,
        manifest,
        snapshot,
        options.verificationTiming
      )
      if (!workspaceSnapshotMatches(snapshot)) {
        return { loaded: false, loadedEntries: [] }
      }
      proofView.value = {
        path: directoryPath,
        kind: 'dir',

        authentication: manifest.authentication,
        pending: false,
        verification
      }
      return { loaded: true, loadedEntries, directoryParsed }
    } catch (err) {
      if (workspaceSnapshotMatches(snapshot)) {
        entries.value = []
        proofView.value = null
        if (!options.suppressError) {
          error.value = err instanceof Error ? err.message : String(err)
        }
      }
      return { loaded: false, loadedEntries: [], directoryParsed, error: err }
    } finally {
      if (directoryVerification.value?.id === verificationID) {
        directoryVerification.value = null
      }
    }
  }

  async function loadDirectoryEntries(path, options = {}) {
    const directoryPath = actions.normalizeOptionalPath(path)
    const request = options.snapshot
      ? {
          baseURL: options.snapshot.baseURL,
          bucketID: options.snapshot.bucketID,
          apiKey: options.snapshot.apiKey,
          layout: options.snapshot.layout,
          contentCache: verifiedContentCache,
          root: options.snapshot.root
        }
      : {
          baseURL: baseURL.value,
          ...actions.gatewayAccess(),
          root: root.value
        }
    const manifest = await actions.withDaemonTimeout('read directory', (signal) =>
      readDirectory({
        ...request,
        path: directoryPath,
        signal,
        content: options.content
      })
    )
    const loadedEntries = manifest.entries.map((entry) => lazyDirectoryEntry(directoryPath, entry))
    return {
      manifest,
      loadedEntries: loadedEntries.sort(actions.compareEntries)
    }
  }

  function lazyDirectoryEntry(directoryPath, manifestEntry) {
    const name = manifestEntry.name
    const path = joinMaltPath(directoryPath, name)
    return {
      name,
      path,
      kind: manifestEntry.type || knownWriteKind(path),
      storageKind: '',
      key: '',
      payload: '',
      size: null,
      error: ''
    }
  }

  function knownWriteKind(path) {
    const result = uploadResult.value
    const selectedRoot = String(root.value || '').trim()
    const resultRoot = String(result?.mainRoot || result?.candidateRoot || '').trim()
    if (!result?.selected || !selectedRoot || selectedRoot !== resultRoot) {
      return 'unknown'
    }
    const cleanPath = actions.normalizeOptionalPath(path)
    const write = (result.files || []).find((item) => actions.normalizeOptionalPath(item?.path) === cleanPath)
    if (write?.kind === 'directory' || write?.kind === 'dir') {
      return 'dir'
    }
    if (write?.kind === 'file') {
      return 'file'
    }
    return 'unknown'
  }

  async function openRootDirectory() {
    if (!displayPath.value) {
      return
    }
    await loadRoot('')
  }

  async function openParentDirectory() {
    if (!currentPath.value) {
      return
    }
    await loadRoot(pathParent(currentPath.value))
  }

  async function openBreadcrumbPath(crumb) {
    if (crumb.path === displayPath.value) {
      return
    }
    await loadRoot(crumb.path)
  }

  function currentAppRouteState() {
    const base = actions.withBase('/')
    const route = readStudioRoute(base, window.location)
    if (['signin', 'register'].includes(route.page)) {
      return signInTarget(base, window.history.state) || route
    }
    if (route.page === 'buckets') {
      const fallback = consumeAppFallbackRoute(base)
      if (fallback?.bucketID) return fallback
    }
    return route
  }

  function consumeAppFallbackRoute(base) {
    try {
      const raw = window.sessionStorage.getItem(appFallbackStorageKey)
      if (!raw) return null
      window.sessionStorage.removeItem(appFallbackStorageKey)
      return parseAppFallbackRoute(base, raw)
    } catch {
      return null
    }
  }

  function switchAuthView() {
    authView.value = authView.value === 'login' ? 'register' : 'login'
    error.value = ''
    syncBrowserLocation()
  }

  function switchWorkspaceView(files) {
    if (navigationBusy.value || !actions.canLeaveApp()) return
    showFiles.value = files
    syncBrowserLocation()
  }

  function syncBrowserLocation(mode = 'push', pathOverride = displayPath.value) {
    if (!lifetime.componentActive || typeof window === 'undefined') return
    const base = actions.withBase('/')
    const workspace = signedIn.value && selectedBucket.value && !bucketPickerOpen.value && !accountPanel.value
    const entry = workspace
      ? { bucketID: bucketID.value.trim(), root: root.value.trim(), path: actions.normalizeOptionalPath(pathOverride) }
      : { bucketID: '', root: '', path: '' }
    // Ordinary app visits follow main. Only an explicit saved copy pins
    // an app root when returning from Files or another Bucket.
    if (workspace && !showFiles.value && !entry.path && state.appSession.value && localHead.value) {
      entry.followMain = true
    }
    let page = 'buckets'
    if (!signedIn.value) {
      page = authView.value === 'register' ? 'register' : 'signin'
      const requested = mode === 'signout' ? {} : currentAppRouteState()
      if (requested.bucketID || ['app-store', 'profile', 'administration'].includes(requested.page)) {
        entry.destination = studioPath(base, requested)
      }
    } else if (accountPanel.value) {
      page = accountPanel.value === 'console' ? 'administration' : accountPanel.value
    }
    const path = studioPath(base, { ...entry, page, files: showFiles.value })
    const here = window.location.pathname + window.location.search + window.location.hash
    if (mode !== 'push' || here === path) window.history.replaceState(entry, '', path)
    else window.history.pushState(entry, '', path)
  }

  // The sandbox owns its fragment history. Only Studio document entries
  // reach this handler. Never mirror an app's Back action in the parent.
  async function handleAppPopState(event) {
    const route = readStudioRoute(actions.withBase('/'), window.location)
    if (!signedIn.value) {
      authView.value = route.page === 'register' ? 'register' : 'login'
      error.value = ''
      syncBrowserLocation('replace')
      return
    }
    if (navigationBusy.value || !actions.canLeaveApp()) {
      syncBrowserLocation('replace')
      return
    }
    routeNavigationActive.value = true
    accountMenuOpen.value = false
    accountPanel.value = ''
    actions.closeBucketEditor()
    actions.closeFolderCreate()
    actions.closeEntryDelete()
    try {
      if (route.page === 'app-store') return actions.openAppStore('replace')
      if (route.page === 'profile') return await actions.openProfile('replace')
      if (route.page === 'administration' && isAdmin.value) return await actions.openConsole('replace')
      if (!route.bucketID) {
        bucketPickerOpen.value = true
        syncBrowserLocation('replace')
        return
      }
      const prior = event?.state
      const matches = prior?.bucketID === route.bucketID && prior.path === route.path
      const follow = matches && prior.followMain && !route.path && !route.files
      const restoredRoot = matches && !follow ? String(prior.root || '').trim() : ''
      if (route.bucketID === bucketID.value) showFiles.value = route.files
      if (follow && route.bucketID === bucketID.value && !localHead.value && !state.hasLocalChanges.value) {
        await actions.useObservedBucketHead('', { syncURL: false })
        return
      }
      await openAppRouteState(route, { syncURL: false, root: restoredRoot })
    } catch (err) {
      bucketPickerOpen.value = true
      error.value = err instanceof Error ? err.message : String(err)
      syncBrowserLocation('replace')
    } finally {
      routeNavigationActive.value = false
    }
  }
  return {
    loadRoot,
    captureWorkspaceSnapshot,
    workspaceSnapshotMatches,
    openWorkspacePath,
    loadDirectoryEntries,
    openRootDirectory,
    openParentDirectory,
    openBreadcrumbPath,
    currentAppRouteState,
    switchWorkspaceView,
    switchAuthView,
    syncBrowserLocation,
    handleAppPopState
  }
}
