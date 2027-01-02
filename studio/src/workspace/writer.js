import {
  assertBucketScope,
  buildBucketURL,
  fetchBucketGraph,
  fetchBucketOpening,
  loadWriterBinding,
  preloadUnixFSWriterSession,
  writerBackendForRoot
} from '../lib/malt-client.mjs'
import { consoleReleaseChangedCode } from '../lib/console-release.mjs'
import { createBrowserMaltWriter } from '@dewebprotocol/malt'
import { ipaWriterPreferenceStorageKey } from '../lib/malt-writer-preference.mjs'
import { restoreUnixFSWriterSession, snapshotUnixFSWriterSession } from '../lib/unixfs-writer.mjs'
import { afterRender } from '../state/store.js'
import { resolveWriterBinding } from '../lib/writer-lookup.mjs'
import { appSelection, createAppGraph } from '../apps/graph.mjs'
import { getCatalog } from '../apps/packages.mjs'
import { createReleaseWriter } from '../apps/release-root.mjs'

export function createWriter(state, actions, lifetime, effects) {
  const {
    consoleBuildVersion,
    writerAssetVersion,
    writerSnapshotCache,
    apiKey,
    bucketID,
    bucketHead,
    localHead,
    bucketHeadScope,
    activeProfile,
    root,
    writerReadyState,
    writerSessionReadyState,
    ipaWriterPreference,
    uploadStatus,
    writeOperationPending,
    queuedWriteIntentCount,
    writerBackendReadyPromises,
    writerReleaseRecheckedErrors,
    signedIn,
    workspaceVerificationActive,
    selectedBucket,
    canWriteBucket
  } = state

  let opening
  const graphCache = createAppGraph({
    storage: writerSnapshotCache,
    fetchGraph(request) {
      if (opening?.bucketID === request.bucketID && opening.baseURL === request.baseURL &&
          opening.graph?.root === request.root) {
        const graph = opening.graph
        opening.graph = null
        return graph
      }
      return fetchBucketGraph(request)
    },
    createReader: createReleaseWriter
  })
  function graphIdentity(target) {
    const { tenant_id, principal_id } = state.identity.value
    return { ...browserWriterSnapshotIdentity(target),
      profile: JSON.stringify([target.profile, tenant_id, principal_id, 'app-graph']),
      backend: 'app-graph' }
  }
  async function fetchAppOpening(request) {
    const { bucketID, baseURL, profile, signal } = request
    const epoch = lifetime.workspaceEpoch
    const identity = graphIdentity({ bucketID, baseURL, profile, layout: selectedBucket.value.layout,
      writerRelease: writerAssetVersion, consoleRelease: consoleBuildVersion, ipaPreference: ipaWriterPreference.value })
    const prefetch = new AbortController()
    const catalog = getCatalog(AbortSignal.any([signal, prefetch.signal])).catch(() => null)
    const result = await fetchBucketOpening({ ...request, root: graphCache.hint(identity),
      select: appSelection, require: 'app.json', blocks: true }).catch(error => {
      prefetch.abort()
      throw error
    })
    signal.throwIfAborted()
    if (epoch !== lifetime.workspaceEpoch || !actions.bucketScopeIsCurrent(request)) throw writerSessionAbortError()
    opening = { bucketID, baseURL, root: result.main.root, graph: result.graph, catalog, started: performance.now() }
    return result
  }
  function takeOpeningCatalog(snapshot) {
    if (opening?.bucketID !== snapshot.bucketID || opening.root !== snapshot.root ||
        performance.now() - opening.started > 5000) return
    const catalog = opening.catalog
    opening.catalog = null
    return catalog
  }
  effects.observe([signedIn, activeProfile, apiKey], () => {
    opening = null
    graphCache.clear()
  })
  let writerLoaderPromise = null

  let writerRuntime = null

  let writerSessionGeneration = 0

  let writerSessionRetirement = Promise.resolve()

  let writerIdleWarmup = null

  let writerIdleWarmupGeneration = 0

  function setWriterBackendState(status = {}) {
    const backend = status.backend
    if (!['kzg', 'ipa'].includes(backend)) return
    writerReadyState.value = { ...writerReadyState.value, [backend]: status }
    if (['idle', 'failed', 'terminated'].includes(status.state)) {
      writerBackendReadyPromises.delete(backend)
    }
    if (['failed', 'terminated'].includes(status.state) && lifetime.writerSessionBinding?.backend === backend) {
      invalidateBrowserWriterSession(lifetime.writerSessionBinding)
    }
  }

  function reportWriterRootStateTiming(phase = {}) {
    if (['fetching-root-state', 'restoring-root-state'].includes(phase.phase)) {
      globalThis.console?.info?.('[malt-writer] candidate loading', {
        backend: phase.backend,
        root: String(phase.root || writerSessionReadyState.value.root || ''),
        source: phase.phase === 'restoring-root-state' ? 'authenticated-snapshot' : 'gateway-candidate'
      })
      return
    }
    if (phase.phase !== 'root-state-ready' || !phase.timing) return
    const detail = Object.freeze({
      backend: phase.backend,
      root: String(phase.root || writerSessionReadyState.value.root || ''),
      source: String(phase.source || 'gateway-candidate'),
      bytes: Number(phase.bytes || 0),
      objects: Number(phase.objects || 0),
      entries: Number(phase.entries || 0),
      fetchMs: Number(phase.timing.fetchMs || 0),
      decodeMs: Number(phase.timing.decodeMs || 0),
      writerLoadMs: Number(phase.timing.writerLoadMs || 0),
      cacheReadMs: Number(phase.timing.cacheReadMs || 0),
      writerRestoreMs: Number(phase.timing.writerRestoreMs || 0),
      snapshotBytes: Number(phase.snapshotBytes || 0),
      cacheHit: Boolean(phase.timing.cacheHit),
      totalMs: Number(phase.timing.totalMs || 0)
    })
    globalThis.console?.info?.('[malt-writer] candidate ready', detail)
    try {
      const end = globalThis.performance?.now?.()
      if (Number.isFinite(end) && typeof globalThis.performance?.measure === 'function') {
        globalThis.performance.measure('malt.writer.root-state', {
          start: Math.max(0, end - detail.totalMs),
          end,
          detail
        })
      }
    } catch {
      // PerformanceMeasure detail is diagnostic-only and browser-dependent.
    }
  }

  function reportWriterTransactionTiming(phase = {}) {
    if (!['write-paths-ready', 'root-plan-ready', 'root-computed'].includes(phase.phase) || !phase.timing) return
    const label =
      phase.phase === 'write-paths-ready'
        ? 'affected write paths ready'
        : phase.phase === 'root-plan-ready'
          ? 'root transaction planned'
          : 'root transaction computed'
    const detail = Object.freeze({
      backend: String(phase.backend || ''),
      directories: Number(phase.timing.directories || 0),
      entries: Number(phase.timing.entries || 0),
      transitions: Number(phase.transitions || 0),
      arcCount: Number(phase.arcCount || 0),
      ...phase.timing,
      ...(phase.writerTiming ? { writerTiming: phase.writerTiming } : {})
    })
    globalThis.console?.info?.(`[malt-writer] ${label}`, detail)
    try {
      const duration = Number(phase.timing.totalMs ?? phase.timing.planMs ?? 0)
      const end = globalThis.performance?.now?.()
      if (
        Number.isFinite(duration) &&
        Number.isFinite(end) &&
        typeof globalThis.performance?.measure === 'function'
      ) {
        globalThis.performance.measure(`malt.writer.${phase.phase}`, {
          start: Math.max(0, end - duration),
          end,
          detail
        })
      }
    } catch {
      // PerformanceMeasure detail is diagnostic-only and browser-dependent.
    }
  }

  function writerSessionAbortError(message = 'browser writer session was invalidated') {
    return new DOMException(message, 'AbortError')
  }

  function freezeBrowserWriterSessionTarget(target) {
    const identity = {
      profile: target.profile,
      baseURL: target.baseURL,
      bucketID: target.bucketID,
      layout: target.layout,
      root: target.root,
      backend: target.backend,
      apiKey: target.apiKey,
      writerRelease: target.writerRelease,
      consoleRelease: target.consoleRelease,
      ipaPreference: target.ipaPreference,
      headRoot: String(target.headRoot || ''),
      headCommitID: String(target.headCommitID || ''),
      headRevision: Number(target.headRevision || 0)
    }
    return Object.freeze({ ...identity, key: JSON.stringify(identity) })
  }

  function browserWriterSessionTarget(uploadContext = null) {
    if (!signedIn.value || !canWriteBucket.value || !selectedBucket.value) return null
    const selectedRoot = String(uploadContext?.root ?? root.value).trim()
    const selectedScope = uploadContext?.scope || actions.currentBucketScope()
    try {
      assertBucketScope({ scope: selectedScope }, actions.currentBucketScope())
      assertBucketScope({ scope: bucketHeadScope.value }, selectedScope)
    } catch {
      return null
    }
    const observed = uploadContext?.base ?? localHead.value
    if (
      !observed ||
      bucketHead.value?.bucket_id !== selectedScope.bucketID ||
      String(observed.root || '').trim() !== selectedRoot
    )
      return null
    if (uploadContext?.base) {
      try {
        assertBucketScope(uploadContext.base, selectedScope)
      } catch {
        return null
      }
    }
    let backend
    try {
      backend = writerBackendForRoot(selectedRoot)
    } catch {
      return null
    }
    if (!backend) return null
    const target = {
      profile: selectedScope.profile,
      baseURL: selectedScope.baseURL,
      bucketID: selectedScope.bucketID,
      layout: selectedBucket.value.layout,
      root: selectedRoot,
      backend,
      apiKey: apiKey.value,
      writerRelease: writerAssetVersion,
      consoleRelease: consoleBuildVersion,
      ipaPreference: ipaWriterPreference.value,
      headRoot: selectedRoot,
      headCommitID: String(observed.commit_id || ''),
      headRevision: Number(observed.revision || 0)
    }
    return freezeBrowserWriterSessionTarget(target)
  }

  function browserWriterSnapshotIdentity(target, root = target?.root) {
    if (!target) throw new Error('browser writer snapshot target is unavailable')
    return Object.freeze({
      profile: target.profile,
      baseURL: target.baseURL,
      bucketID: target.bucketID,
      layout: target.layout,
      root: String(root || '').trim(),
      backend: target.backend,
      writerRelease: target.writerRelease || 'development',
      consoleRelease: target.consoleRelease || 'development',
      ipaPreference: target.ipaPreference || ''
    })
  }

  async function persistBrowserWriterSnapshot(binding) {
    if (!writerSnapshotCache.available || !binding || !writerSessionStillCurrent(binding)) return false
    const expectedRoot = String(binding.session.root || '').trim()
    if (!expectedRoot || String(binding.target.root || '').trim() !== expectedRoot) return false
    const identity = browserWriterSnapshotIdentity(binding.target, expectedRoot)
    let secret
    try {
      secret = writerSnapshotCache.createSecret()
      const snapshot = await snapshotUnixFSWriterSession({
        writer: binding.runtime,
        writerSession: binding.session,
        secret
      })
      if (
        !writerSessionStillCurrent(binding) ||
        String(binding.session.root || '').trim() !== expectedRoot ||
        String(binding.target.root || '').trim() !== expectedRoot
      )
        return false
      await writerSnapshotCache.write(identity, { secret, snapshot })
      globalThis.console?.info?.('[malt-writer] authenticated snapshot stored', {
        backend: binding.backend,
        root: expectedRoot,
        bytes: new TextEncoder().encode(snapshot).byteLength
      })
      return true
    } catch (error) {
      globalThis.console?.warn?.('[malt-writer] authenticated snapshot was not stored', {
        backend: binding.backend,
        root: expectedRoot,
        error: error instanceof Error ? error.message : String(error)
      })
      return false
    } finally {
      secret?.fill?.(0)
    }
  }

  function retireBrowserWriterSession(binding) {
    if (!binding || binding.retiring) return binding?.retirement || writerSessionRetirement
    binding.retiring = true
    binding.controller.abort(writerSessionAbortError())
    const previousRetirement = writerSessionRetirement
    const retirement = (async () => {
      await Promise.allSettled([previousRetirement, binding.promise])
      try {
        if (binding.session.backend) {
          await binding.runtime?.closeAuthentication?.(binding.backend)
        }
      } catch {
        // A fatal or terminated Worker has already released its private session.
      }
    })()
    binding.retirement = retirement
    writerSessionRetirement = retirement.catch(() => {})
    return retirement
  }

  function invalidateBrowserWriterSession(expectedBinding = null) {
    if (expectedBinding && lifetime.writerSessionBinding !== expectedBinding) return writerSessionRetirement
    writerSessionGeneration += 1
    const binding = lifetime.writerSessionBinding
    lifetime.writerSessionBinding = null
    writerSessionReadyState.value = { state: 'idle', phase: '', root: '', timing: null }
    return retireBrowserWriterSession(binding)
  }

  function writerSessionStillCurrent(binding) {
    return (
      lifetime.componentActive &&
      lifetime.writerSessionBinding === binding &&
      binding.generation === writerSessionGeneration &&
      writerRuntime === binding.runtime
    )
  }

  function waitForWriterSessionWithSignal(promise, signal) {
    if (!signal) return promise
    if (signal.aborted) return Promise.reject(signal.reason || writerSessionAbortError())
    return new Promise((resolve, reject) => {
      const onAbort = () => {
        cleanup()
        reject(signal.reason || writerSessionAbortError())
      }
      const cleanup = () => signal.removeEventListener('abort', onAbort)
      signal.addEventListener('abort', onAbort, { once: true })
      Promise.resolve(promise).then(
        (value) => {
          cleanup()
          resolve(value)
        },
        (err) => {
          cleanup()
          reject(err)
        }
      )
    })
  }

  async function ensureBrowserWriterSession(uploadContext = null, { signal, onPhase } = {}) {
    const target = browserWriterSessionTarget(uploadContext)
    if (!target) {
      throw new Error('selected root is not the current observed Bucket head; writer state was not reused')
    }
    const runtime = await ensureBrowserWriterBackend(target.backend, { announce: Boolean(onPhase) })
    const matchesTarget = (candidate) =>
      Boolean(candidate && candidate.target.key === target.key && candidate.runtime === runtime)
    let binding = lifetime.writerSessionBinding
    if (binding?.updating) {
      // A cancelled follow can finish after an edit starts. Wait for the
      // Worker to settle, then reuse or rebuild the captured edit base.
      await waitForWriterSessionWithSignal(binding.promise, signal)
      if (browserWriterSessionTarget(uploadContext)?.key !== target.key) throw writerSessionAbortError()
      binding = lifetime.writerSessionBinding
    }
    if (!matchesTarget(binding)) {
      if (binding) invalidateBrowserWriterSession(binding)
      await writerSessionRetirement
      const currentTarget = browserWriterSessionTarget(uploadContext)
      if (!currentTarget || currentTarget.key !== target.key || writerRuntime !== runtime) {
        throw writerSessionAbortError()
      }
      // Several reactive changes can request the same session while an old one is
      // retiring. Reuse the first replacement instead of issuing concurrent load
      // calls against the single stateful writer Worker.
      binding = lifetime.writerSessionBinding
      if (binding && !matchesTarget(binding)) throw writerSessionAbortError()
    }
    if (!binding) {
      const generation = ++writerSessionGeneration
      binding = {
        generation,
        target,
        backend: target.backend,
        runtime,
        session: {},
        controller: new AbortController(),
        listeners: new Set(),
        lastPhase: null,
        snapshotRestored: false,
        ready: false,
        failure: null,
        promise: null,
        retiring: false
      }
      lifetime.writerSessionBinding = binding
      writerSessionReadyState.value = {
        state: target.root ? 'loading' : 'ready',
        phase: '',
        root: target.root,
        timing: null
      }
      binding.promise = (async () => {
        const handlePhase = (phase) => {
          binding.lastPhase = phase
          reportWriterRootStateTiming(phase)
          if (writerSessionStillCurrent(binding)) {
            writerSessionReadyState.value = {
              state: 'loading',
              phase: phase.phase,
              root: target.root,
              timing: phase.timing || null
            }
          }
          for (const listener of binding.listeners) listener(phase)
        }
        let restored = false
        if (target.root && writerSnapshotCache.available) {
          const cacheStartedAt = globalThis.performance?.now?.() ?? Date.now()
          let cached = null
          try {
            cached = await writerSnapshotCache.read(browserWriterSnapshotIdentity(target))
          } catch (error) {
            globalThis.console?.warn?.('[malt-writer] authenticated snapshot cache read failed', {
              backend: target.backend,
              root: target.root,
              error: error instanceof Error ? error.message : String(error)
            })
          }
          if (binding.controller.signal.aborted) {
            throw binding.controller.signal.reason || writerSessionAbortError()
          }
          const cacheReadMs = Math.max(0, (globalThis.performance?.now?.() ?? Date.now()) - cacheStartedAt)
          if (cached) {
            try {
              await restoreUnixFSWriterSession({
                lazy: true,
                root: target.root,
                layout: target.layout,
                writer: runtime,
                writerSession: binding.session,
                snapshot: cached.snapshot,
                secret: cached.secret,
                candidateURL: (selectedRoot) =>
                  buildBucketURL(target.baseURL, target.bucketID, [
                    'authentication',
                    'updates',
                    selectedRoot
                  ]).toString(),
                cacheReadMs,
                onPhase: handlePhase
              })
              restored = true
              binding.snapshotRestored = true
              globalThis.console?.info?.('[malt-writer] authenticated snapshot restored', {
                backend: target.backend,
                root: target.root,
                cacheReadMs,
                writerRestoreMs: Number(binding.session.timing?.writerRestoreMs || 0),
                totalMs: Number(binding.session.timing?.totalMs || 0)
              })
            } catch (error) {
              await writerSnapshotCache.remove(browserWriterSnapshotIdentity(target)).catch(() => {})
              globalThis.console?.warn?.('[malt-writer] authenticated snapshot rejected; fetching candidates', {
                backend: target.backend,
                root: target.root,
                error: error instanceof Error ? error.message : String(error)
              })
            } finally {
              cached.secret.fill(0)
            }
          }
        }
        if (target.root && !restored) {
          await preloadUnixFSWriterSession({
            verifiedGraph: selectedBucket.value?.graph_snapshot ? graphCache.get(graphIdentity(target)) : undefined,
            baseURL: target.baseURL,
            lazy: true,
            root: target.root,
            bucketID: target.bucketID,
            apiKey: target.apiKey,
            writer: runtime,
            writerSession: binding.session,
            layout: target.layout,
            signal: binding.controller.signal,
            onPhase: handlePhase
          })
        }
        if (!writerSessionStillCurrent(binding)) throw writerSessionAbortError()
        // Keep authenticated child inputs available for lazy imports on
        // the first edit. Handles still belong only to this Writer.
        if (binding.session.lazy && selectedBucket.value?.graph_snapshot && !target.apiKey) {
          const graph = graphCache.get(graphIdentity(target))
          for (const [cid, { candidate }] of graph?.objects ?? []) {
            if (!binding.session.objects.has(cid)) binding.session.objects.set(cid, { candidate, handle: '' })
          }
        }
        binding.ready = true
        writerSessionReadyState.value = {
          state: 'ready',
          phase: '',
          root: target.root,
          timing: binding.lastPhase?.timing || binding.session.timing || null
        }
        if (!binding.snapshotRestored) void persistBrowserWriterSnapshot(binding)
        return binding.session
      })().catch((err) => {
        binding.failure = err
        if (writerSessionStillCurrent(binding)) {
          writerSessionReadyState.value = {
            state: 'failed',
            phase: binding.lastPhase?.phase || '',
            root: target.root,
            timing: binding.lastPhase?.timing || null
          }
        }
        throw err
      })
    }
    if (onPhase) {
      binding.listeners.add(onPhase)
      if (!binding.ready && binding.lastPhase) onPhase(binding.lastPhase)
    }
    try {
      await waitForWriterSessionWithSignal(binding.promise, signal)
    } catch (err) {
      if (binding.failure) invalidateBrowserWriterSession(binding)
      throw err
    } finally {
      if (onPhase) binding.listeners.delete(onPhase)
    }
    if (!writerSessionStillCurrent(binding) || binding.target.key !== target.key) {
      throw writerSessionAbortError()
    }
    return { writer: runtime, writerSession: binding.session, binding }
  }

  async function readWriterBinding(request) {
    const target = browserWriterSessionTarget()
    if (!target || !request.root || request.bucketID !== target.bucketID || request.root !== target.root ||
        request.baseURL !== target.baseURL || request.layout !== target.layout ||
        (request.apiKey || '') !== (target.apiKey || '')) return
    const current = binding => writerSessionStillCurrent(binding) && binding.ready && !binding.updating &&
      binding.target.key === target.key && browserWriterSessionTarget()?.key === target.key
    const active = lifetime.writerSessionBinding
    if (active && current(active)) {
      const local = resolveWriterBinding(active.session, request)
      if (local || !active.session.lazy) return local
    }
    if (writeOperationPending.value || active?.updating) return
    // A verified graph can serve reads before the editable session is ready.
    if (selectedBucket.value?.graph_snapshot && !state.showFiles.value &&
        target.root === bucketHead.value?.root && !target.apiKey) {
      const identity = graphIdentity(target)
      let graph = graphCache.get(identity)
      if (graph === undefined && !request.path && !active?.ready) {
        const remember = state.verifiedContentCache.captureUploads(request)
        try {
          graph = await graphCache.load(identity, request)
          if (target.key !== browserWriterSessionTarget()?.key) throw writerSessionAbortError()
          if (graph) for (const [id, bytes] of graph.blocks) remember(id, bytes)
        } catch (error) {
          request.signal?.throwIfAborted()
          if (error?.name === 'AbortError' || [401, 403, 409, 410].includes(error?.status)) throw error
          // Fall through to independent, verified per-path reads.
        }
      }
      const binding = graph?.resolve(request)
      if (binding) return binding
    }
    try {
      const { binding, writer, writerSession } = await ensureBrowserWriterSession(null, { signal: request.signal })
      request.signal?.throwIfAborted()
      if (!current(binding) || writeOperationPending.value || writerSession.busy) return
      const loaded = resolveWriterBinding(writerSession, request)
      if (loaded || !writerSession.lazy) return loaded
      const signal = AbortSignal.any([binding.controller.signal, ...(request.signal ? [request.signal] : [])])
      const lookup = loadWriterBinding({ ...request, writer, writerSession, signal })
      // Edits and retirement must wait for any child imports on this Worker.
      binding.promise = lookup.catch(() => {})
      const local = await lookup
      if (current(binding)) return local
    } catch (err) {
      request.signal?.throwIfAborted()
      if (err?.name === 'AbortError' || err?.code === consoleReleaseChangedCode) throw err
      // Unavailable Writer data never authorizes a read. Require an independent
      // ProofList and local payload verification through the normal Reader.
      globalThis.console?.warn?.('[malt-writer] ArcSet unavailable, verifying a path proof')
    }
  }

  function advanceBrowserWriterSession(binding, uploadContext, nextRoot) {
    if (!binding || lifetime.writerSessionBinding !== binding) return false
    const selectedRoot = String(nextRoot || '').trim()
    if (
      binding.target.root !== String(uploadContext?.root || '').trim() ||
      String(binding.session.root || '').trim() !== selectedRoot
    ) {
      invalidateBrowserWriterSession(binding)
      return false
    }
    let backend
    try {
      backend = writerBackendForRoot(selectedRoot)
    } catch {
      backend = ''
    }
    if (!backend || backend !== binding.backend) {
      invalidateBrowserWriterSession(binding)
      return false
    }
    binding.target = freezeBrowserWriterSessionTarget({ ...binding.target, root: selectedRoot })
    writerSessionReadyState.value = {
      state: 'ready',
      phase: '',
      root: selectedRoot,
      timing: binding.session.timing || writerSessionReadyState.value.timing || null
    }
    return true
  }

  function acceptBrowserWriterSessionHead(binding, uploadContext, pushed) {
    if (!binding || lifetime.writerSessionBinding !== binding) return false
    const observed = pushed?.observedHead
    const sessionRoot = String(binding.session.root || '').trim()
    const base = uploadContext?.base
    if (
      !['fast_forward', 'merged'].includes(pushed?.status) ||
      !observed ||
      observed.bucket_id !== binding.target.bucketID ||
      String(observed.root || '').trim() !== sessionRoot ||
      binding.target.root !== sessionRoot ||
      !String(observed.commit_id || '').trim() ||
      !Number.isSafeInteger(Number(observed.revision)) ||
      Number(observed.revision) <= 0 ||
      binding.target.headRoot !== String(base?.root || '').trim() ||
      binding.target.headCommitID !== String(base?.commit_id || '') ||
      binding.target.headRevision !== Number(base?.revision || 0)
    ) {
      invalidateBrowserWriterSession(binding)
      return false
    }
    binding.target = freezeBrowserWriterSessionTarget({
      ...binding.target,
      root: sessionRoot,
      headRoot: sessionRoot,
      headCommitID: observed.commit_id,
      headRevision: observed.revision
    })
    writerSessionReadyState.value = {
      state: 'ready',
      phase: '',
      root: sessionRoot,
      timing: binding.session.timing || writerSessionReadyState.value.timing || null
    }
    binding.snapshotRestored = false
    if (selectedBucket.value?.graph_snapshot && !binding.target.apiKey && !state.showFiles.value) {
      try {
        graphCache.accept(graphIdentity(binding.target), binding.session,
          cid => state.verifiedContentCache.uploadedBlock({ ...binding.target, cid }))
      } catch {
        // Cache failure cannot invalidate an accepted publication.
        graphCache.clear()
      }
    }
    void persistBrowserWriterSnapshot(binding)
    return true
  }

  function confirmBrowserWriterSession(expectedBinding = null) {
    const target = browserWriterSessionTarget()
    const binding = lifetime.writerSessionBinding
    if (
      binding &&
      (!target || binding.target.key !== target.key || String(binding.session.root || '') !== target.root)
    ) {
      invalidateBrowserWriterSession(binding)
    }
    return Boolean(
      lifetime.writerSessionBinding && (!expectedBinding || lifetime.writerSessionBinding === expectedBinding)
    )
  }

  function reconcileBrowserWriterSession(expectedBinding = null) {
    if (writeOperationPending.value) return
    confirmBrowserWriterSession(expectedBinding)
    const target = browserWriterSessionTarget()
    if (expectedBinding && lifetime.writerSessionBinding !== expectedBinding) return
    if (target && !lifetime.writerSessionBinding) scheduleSelectedWriterSessionWarmup()
  }

  function recheckConsoleReleaseAfterAssetFailure(err) {
    if (!lifetime.componentActive || err?.name === 'AbortError' || err?.code === consoleReleaseChangedCode) {
      return
    }
    if (err && typeof err === 'object') {
      if (writerReleaseRecheckedErrors.has(err)) return
      writerReleaseRecheckedErrors.add(err)
    }
    void actions.ensureCurrentConsoleRelease().catch(() => {
      // A release mismatch already triggered a reload. Preserve the original
      // asset failure when the active release is unchanged.
    })
  }

  function warmBrowserWriter() {
    if (writerLoaderPromise) return writerLoaderPromise
    const initializing = (async () => {
      await actions.guardConsoleAssetStart()
      return createBrowserMaltWriter({
        ...actions.writerAssets(),
        // Application edits are small. A new app Writer uses direct KZG
        // instead of fetching the optional 8 MiB table before the first save.
        ...(state.appSession.value && !state.showFiles.value ? { kzgPrecompute: 'disabled' } : {}),
        browserOrigin: window.location.origin,
        ipaPreference: ipaWriterPreference.value,
        beforeWorkerStart: actions.guardConsoleAssetStart,
        onStatus: (status) => {
          if (!lifetime.componentActive) return
          setWriterBackendState(status)
          if (status.state === 'failed' && status.error) {
            recheckConsoleReleaseAfterAssetFailure(new Error(status.error))
          }
        }
      })
    })()
    writerLoaderPromise = initializing
    void initializing.then(
      (runtime) => {
        if (writerLoaderPromise !== initializing || !lifetime.componentActive) {
          runtime.terminate()
          return
        }
        writerRuntime = runtime
      },
      (err) => {
        if (writerLoaderPromise === initializing) {
          writerLoaderPromise = null
        }
        recheckConsoleReleaseAfterAssetFailure(err)
      }
    )
    return initializing
  }

  function updateIPAWriterPreference() {
    window.localStorage.setItem(ipaWriterPreferenceStorageKey, ipaWriterPreference.value)
    releaseBrowserWriter()
    scheduleSelectedWriterSessionWarmup()
  }

  function releaseBrowserWriter() {
    cancelSelectedWriterSessionWarmup()
    writerBackendReadyPromises.clear()
    invalidateBrowserWriterSession()
    writerRuntime?.terminate()
    writerRuntime = null
    writerLoaderPromise = null
    writerReadyState.value = {
      kzg: { state: 'idle', phase: '', elapsedMs: 0 },
      ipa: { state: 'idle', phase: '', elapsedMs: 0 }
    }
  }

  async function browserWriter() {
    return warmBrowserWriter()
  }

  async function ensureBrowserWriterBackend(backend, { announce = false } = {}) {
    if (!['kzg', 'ipa'].includes(backend)) {
      throw new Error('selected Bucket root uses an unsupported MALT commitment backend')
    }
    if (announce && writerReadyState.value[backend]?.state !== 'ready') {
      uploadStatus.value = { key: 'Preparing {backend} writer…', values: { backend: backend.toUpperCase() } }
    }
    const existing = writerBackendReadyPromises.get(backend)
    if (existing) return existing
    const preparing = (async () => {
      const runtime = await browserWriter()
      if (typeof runtime?.whenReady !== 'function') {
        throw new Error('MALT writer router cannot prepare a commitment backend')
      }
      await runtime.whenReady(backend)
      if (!lifetime.componentActive || writerRuntime !== runtime) throw writerSessionAbortError()
      return runtime
    })()
    writerBackendReadyPromises.set(backend, preparing)
    try {
      return await preparing
    } catch (err) {
      if (writerBackendReadyPromises.get(backend) === preparing) {
        writerBackendReadyPromises.delete(backend)
      }
      throw err
    }
  }

  function warmSelectedWriterSession() {
    const target = browserWriterSessionTarget()
    if (!lifetime.componentActive || !target) return
    if (selectedBucket.value?.graph_snapshot && !state.showFiles.value && !target.apiKey && target.root &&
        (state.appLoading.value || (!state.currentPath.value && graphCache.get(graphIdentity(target)) === undefined))) return
    void ensureBrowserWriterSession().catch((err) => {
      if (err?.name !== 'AbortError') {
        recheckConsoleReleaseAfterAssetFailure(err)
      }
    })
  }

  function cancelSelectedWriterSessionWarmup() {
    writerIdleWarmupGeneration += 1
    const scheduled = writerIdleWarmup
    writerIdleWarmup = null
    if (!scheduled) return
    if (scheduled.frame) globalThis.cancelAnimationFrame?.(scheduled.frame)
    if (scheduled.idle) globalThis.cancelIdleCallback?.(scheduled.idle)
    if (scheduled.timer) globalThis.clearTimeout?.(scheduled.timer)
  }

  function scheduleSelectedWriterSessionWarmup() {
    cancelSelectedWriterSessionWarmup()
    if (
      !lifetime.componentActive ||
      workspaceVerificationActive.value ||
      writeOperationPending.value ||
      !browserWriterSessionTarget()
    )
      return
    const generation = writerIdleWarmupGeneration
    const scheduled = { generation, frame: 0, idle: 0, timer: 0 }
    writerIdleWarmup = scheduled
    void afterRender().then(() => {
      if (writerIdleWarmup !== scheduled || generation !== writerIdleWarmupGeneration) return
      const afterFirstPaint = () => {
        if (writerIdleWarmup !== scheduled || generation !== writerIdleWarmupGeneration) return
        const run = () => {
          if (writerIdleWarmup !== scheduled || generation !== writerIdleWarmupGeneration) return
          writerIdleWarmup = null
          if (
            lifetime.componentActive &&
            !workspaceVerificationActive.value &&
            !writeOperationPending.value &&
            browserWriterSessionTarget()
          ) {
            if (!queuedWriteIntentCount.value) warmSelectedWriterSession()
          }
        }
        if (typeof globalThis.requestIdleCallback === 'function') {
          scheduled.idle = globalThis.requestIdleCallback(run, { timeout: 2000 })
        } else {
          scheduled.timer = globalThis.setTimeout(run, 0)
        }
      }
      if (typeof globalThis.requestAnimationFrame === 'function') {
        scheduled.frame = globalThis.requestAnimationFrame(afterFirstPaint)
      } else {
        scheduled.timer = globalThis.setTimeout(afterFirstPaint, 0)
      }
    })
  }

  effects.observe(
    [
      activeProfile,
      bucketID,
      selectedBucket,
      root,
      localHead,
      bucketHeadScope,
      apiKey,
      ipaWriterPreference,
      state.appLoading,
      workspaceVerificationActive
    ],
    () => {
      if (writeOperationPending.value) return
      reconcileBrowserWriterSession()
    }
  )
  return {
    reportWriterTransactionTiming,
    writerSessionAbortError,
    freezeBrowserWriterSessionTarget,
    browserWriterSessionTarget,
    persistBrowserWriterSnapshot,
    invalidateBrowserWriterSession,
    writerSessionStillCurrent,
    clearAppGraph() { opening = null; graphCache.leave() },
    fetchAppOpening,
    takeOpeningCatalog,
    ensureBrowserWriterBackend,
    ensureBrowserWriterSession,
    readWriterBinding,
    advanceBrowserWriterSession,
    acceptBrowserWriterSessionHead,
    confirmBrowserWriterSession,
    reconcileBrowserWriterSession,
    updateIPAWriterPreference,
    releaseBrowserWriter,
    cancelSelectedWriterSessionWarmup,
    scheduleSelectedWriterSessionWarmup
  }
}
