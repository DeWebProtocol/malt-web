export function createTiming(actions) {
  function verificationClockNow() {
    const clock = globalThis.performance
    return typeof clock?.now === 'function' ? clock.now() : Date.now()
  }

  function startDirectoryVerificationTiming(path, source) {
    return {
      path: actions.normalizeOptionalPath(path),
      source,
      requestStartedAt: verificationClockNow(),
      requestCompletedAt: null,
      localVerificationStartedAt: null,
      verifierStartedAt: null,
      payloadStartedAt: null,
      completedAt: null
    }
  }

  function markVerificationTiming(timing, field) {
    if (timing && timing[field] === null) {
      timing[field] = verificationClockNow()
    }
  }

  function verificationDuration(startedAt, completedAt) {
    if (!Number.isFinite(startedAt) || !Number.isFinite(completedAt)) return null
    return Math.round(Math.max(0, completedAt - startedAt) * 10) / 10
  }

  function finishDirectoryVerificationTiming(timing, outcome, failure = null) {
    if (!timing || timing.completedAt !== null) return
    timing.completedAt = verificationClockNow()
    const details = {
      path: timing.path,
      source: timing.source,
      outcome,
      requestMs: verificationDuration(timing.requestStartedAt, timing.requestCompletedAt),
      handoffMs: verificationDuration(timing.requestCompletedAt, timing.localVerificationStartedAt),
      verifierQueueMs: verificationDuration(timing.localVerificationStartedAt, timing.verifierStartedAt),
      proofMs: verificationDuration(timing.verifierStartedAt, timing.payloadStartedAt),
      payloadMs: verificationDuration(timing.payloadStartedAt, timing.completedAt),
      localVerifyMs: verificationDuration(timing.localVerificationStartedAt, timing.completedAt),
      totalMs: verificationDuration(timing.requestStartedAt, timing.completedAt)
    }
    if (failure) {
      details.error = failure instanceof Error ? failure.message : String(failure)
    }
    const pathLabel = timing.path ? `/${timing.path}` : '/'
    const durationLabel = details.totalMs === null ? 'unknown duration' : `${details.totalMs} ms total`
    console.info(`[MALT verifier] ${pathLabel} ${outcome} in ${durationLabel}`, details)
  }
  return { startDirectoryVerificationTiming, markVerificationTiming, finishDirectoryVerificationTiming }
}
