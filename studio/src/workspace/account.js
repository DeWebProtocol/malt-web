import {
  bucketCanOpen,
  GatewayAPIError,
  GatewayIdentityError,
  fetchAccountProfile,
  fetchAdminOverview,
  fetchAdminUsers,
  fetchBuckets,
  fetchGatewayIdentity,
  fetchPasskeys,
  loginAccount,
  logoutAccount,
  profileStorageKey,
  registerAccount,
  updateAccountProfile,
  updateAdminUserTier,
  updatePlanCapacity,
  deletePasskey
} from '../lib/malt-client.mjs'
import { createPasskey, loginWithPasskey } from '../lib/webauthn.mjs'
import { formatTier } from '../lib/bucket-display.mjs'
import { runInAction } from 'mobx'

const googleMessages = new Map([
  ['cancelled', 'Google sign-in was cancelled.'],
  ['expired', 'Google sign-in expired. Please try again.'],
  ['link', 'Sign in with your password or passkey first. Then choose Link Google account in Profile.'],
  ['conflict', 'This Google account cannot be linked. Check the email in your MALT profile.'],
  ['limited', 'Too many sign-in attempts. Please try again later.'],
  ['failed', 'Google sign-in failed. Please try again.']
])

export function createAccount(state, actions, lifetime) {
  const {
    baseURL,
    apiKey,
    loginInput,
    passwordInput,
    registrationEmail,
    registrationUsername,
    registrationDisplayName,
    registrationPassword,
    account,
    sessionAuthenticated,
    accountMenuOpen,
    accountPanel,
    profileDraft,
    passkeys,
    passkeyName,
    adminOverview,
    adminUsers,
    tierDrafts,
    adminStatus,
    identity,
    buckets,
    bucketListNotice,
    writeQueues,
    pendingPushes,
    activeProfile,
    providerChoice,
    busy,
    logoutPending,
    error,
    bucketPickerOpen,
    daemonRequestTimeoutMs,
    authProbeTimeoutMs,
    authView,
    isAdmin,
    SessionIntegrityError
  } = state

  async function restoreInitialSession() {
    const generation = ++lifetime.accountAccessGeneration
    const url = new URL(window.location.href)
    authView.value = url.pathname === actions.withBase('/register') ? 'register' : 'login'
    const result = url.searchParams.get('google')
    if (result === 'linked' || googleMessages.has(result)) {
      url.searchParams.delete('google')
      window.history.replaceState(window.history.state, '', url)
    }
    await restoreCookieSession(authProbeTimeoutMs, generation)
    if (result !== 'linked' && !googleMessages.has(result)) return
    if (!actions.accountAccessIsCurrent(generation) || error.value) return
    if (sessionAuthenticated.value) await openProfile('replace')
    if (!actions.accountAccessIsCurrent(generation)) return
    if (googleMessages.has(result)) error.value = googleMessages.get(result)
  }

  async function restoreCookieSession(
    timeoutMs = daemonRequestTimeoutMs,
    generation = lifetime.accountAccessGeneration,
    expectedAccount = null
  ) {
    let accountConfirmed = false
    try {
      baseURL.value = actions.browserGatewayBaseURL()
      const directBucket = !expectedAccount && actions.currentAppRouteState()?.bucketID
      const [user, access] = await actions.withDaemonTimeout(
        'restore account session',
        async (signal) => {
          // Keep profile failures distinct from an authenticated account
          // whose Bucket list failed, regardless of response order.
          const profile = fetchAccountProfile({ baseURL: baseURL.value, signal })
          const access = directBucket ? loadAccountAccess(signal) : null
          void access?.catch(() => {})
          const user = await profile
          accountConfirmed = true
          return [user, await access]
        },
        timeoutMs
      )
      if (!actions.accountAccessIsCurrent(generation)) return
      if (
        expectedAccount &&
        (expectedAccount.tenant_id !== user.tenant_id || expectedAccount.principal_id !== user.principal_id)
      ) {
        throw new SessionIntegrityError('Gateway cookie session changed identity; sign in again')
      }
      await establishAccountSession(user, timeoutMs, () => actions.accountAccessIsCurrent(generation), access)
    } catch (err) {
      if (!actions.accountAccessIsCurrent(generation)) return
      clearAuthentication({ preserveAuthDrafts: true })
      actions.resetBucketWorkspace()
      bucketPickerOpen.value = false
      actions.syncBrowserLocation('replace')
      if (accountConfirmed) {
        error.value = err instanceof Error ? err.message : String(err)
      }
    }
  }

  function accountSessionMustFailClosed(err) {
    return (
      err instanceof SessionIntegrityError ||
      err instanceof GatewayIdentityError ||
      (err instanceof GatewayAPIError && err.status === 401)
    )
  }

  async function retryConfirmedAccountSession(expectedAccount) {
    const generation = ++lifetime.accountAccessGeneration
    await restoreCookieSession(authProbeTimeoutMs, generation, expectedAccount)
  }

  function recoverAccountAccessAfterFailure(generation, err, confirmedAccount) {
    if (!actions.accountAccessIsCurrent(generation)) return
    clearAuthentication({ preserveAuthDrafts: true })
    actions.resetBucketWorkspace()
    bucketPickerOpen.value = false
    error.value = err instanceof Error ? err.message : String(err)
    busy.value = false
    if (confirmedAccount && !accountSessionMustFailClosed(err)) {
      void retryConfirmedAccountSession(confirmedAccount)
    }
  }

  async function submitAccountLogin() {
    if (logoutPending.value || busy.value) return
    const login = loginInput.value.trim()
    const password = passwordInput.value
    if (!login || !password) {
      error.value = 'Email or username and password are required'
      return
    }
    const generation = ++lifetime.accountAccessGeneration
    let confirmedAccount = null
    error.value = ''
    busy.value = true
    try {
      baseURL.value = actions.selectedGatewayBaseURL()
      const session = await actions.withDaemonTimeout('sign in', (signal) =>
        loginAccount({ baseURL: baseURL.value, login, password, signal })
      )
      if (!actions.accountAccessIsCurrent(generation)) return
      confirmedAccount = session.user
      loginInput.value = ''
      passwordInput.value = ''
      await establishAccountSession(session.user, daemonRequestTimeoutMs, () =>
        actions.accountAccessIsCurrent(generation)
      )
    } catch (err) {
      recoverAccountAccessAfterFailure(generation, err, confirmedAccount)
    } finally {
      if (actions.accountAccessIsCurrent(generation)) {
        busy.value = false
      }
    }
  }

  async function submitPasskeyLogin() {
    if (logoutPending.value || busy.value) return
    const generation = ++lifetime.accountAccessGeneration
    let confirmedAccount = null
    error.value = ''
    busy.value = true
    try {
      baseURL.value = actions.selectedGatewayBaseURL()
      const session = await actions.withDaemonTimeout('sign in with passkey', (signal) =>
        loginWithPasskey({ baseURL: baseURL.value, signal })
      )
      if (!actions.accountAccessIsCurrent(generation)) return
      confirmedAccount = session.user
      await establishAccountSession(session.user, daemonRequestTimeoutMs, () =>
        actions.accountAccessIsCurrent(generation)
      )
    } catch (err) {
      recoverAccountAccessAfterFailure(generation, err, confirmedAccount)
    } finally {
      if (actions.accountAccessIsCurrent(generation)) {
        busy.value = false
      }
    }
  }

  async function submitRegistration() {
    if (logoutPending.value || busy.value) return
    const email = registrationEmail.value.trim()
    const username = registrationUsername.value.trim()
    const password = registrationPassword.value
    if (!email || !username || !password) {
      error.value = 'Email, username, and password are required'
      return
    }
    const generation = ++lifetime.accountAccessGeneration
    let confirmedAccount = null
    error.value = ''
    busy.value = true
    try {
      baseURL.value = actions.selectedGatewayBaseURL()
      const session = await actions.withDaemonTimeout('register account', (signal) =>
        registerAccount({
          baseURL: baseURL.value,
          email,
          username,
          displayName: registrationDisplayName.value,
          password,
          signal
        })
      )
      if (!actions.accountAccessIsCurrent(generation)) return
      confirmedAccount = session.user
      registrationEmail.value = ''
      registrationUsername.value = ''
      registrationDisplayName.value = ''
      registrationPassword.value = ''
      await establishAccountSession(session.user, daemonRequestTimeoutMs, () =>
        actions.accountAccessIsCurrent(generation)
      )
    } catch (err) {
      recoverAccountAccessAfterFailure(generation, err, confirmedAccount)
    } finally {
      if (actions.accountAccessIsCurrent(generation)) {
        busy.value = false
      }
    }
  }

  function loadAccountAccess(signal) {
    return Promise.all([
      fetchGatewayIdentity({ baseURL: baseURL.value, apiKey: '', signal }),
      fetchBuckets({ baseURL: baseURL.value, apiKey: '', signal })
    ])
  }

  async function establishAccountSession(
    user,
    timeoutMs = daemonRequestTimeoutMs,
    isCurrent = () => lifetime.componentActive,
    access = null
  ) {
    if (!isCurrent()) return
    const requestedRoute = actions.currentAppRouteState()
    actions.cancelBucketSelection()
    apiKey.value = ''
    buckets.value = []
    actions.resetBucketWorkspace()

    const [nextIdentity, nextBuckets] = access ??
      await actions.withDaemonTimeout('load account', loadAccountAccess, timeoutMs)
    if (!isCurrent()) return
    assertSessionAccount(nextIdentity, user, nextBuckets)
    error.value = ''
    sessionAuthenticated.value = true
    identity.value = nextIdentity
    account.value = user
    profileDraft.value = {
      display_name: user.display_name,
      email: user.email
    }
    activeProfile.value = `${nextIdentity.tenant_id}/${nextIdentity.principal_id}`
    buckets.value = nextBuckets
    providerChoice.value = actions.storedChoice()
    if (requestedRoute.page === 'app-store') return actions.openAppStore('replace')
    if (requestedRoute.page === 'profile') return openProfile('replace')
    if (requestedRoute.page === 'administration' && isAdmin.value) return openConsole('replace')
    const requestedBucket = nextBuckets.find(
      (bucket) => bucket.id === requestedRoute?.bucketID && bucketCanOpen(bucket)
    )
    if (requestedBucket) {
      try {
        await actions.openBucketWorkspace(requestedBucket, requestedRoute.path, { syncURL: false, files: requestedRoute.files })
      } catch (err) {
        if (!isCurrent()) return
        if (accountSessionMustFailClosed(err)) throw err
        actions.resetBucketWorkspace()
        bucketPickerOpen.value = true
        error.value = err instanceof Error ? err.message : String(err)
        actions.syncBrowserLocation('replace')
        return
      }
      if (!isCurrent()) return
      actions.syncBrowserLocation('replace', requestedRoute.path)
      return
    }
    bucketPickerOpen.value = true
    bucketListNotice.value = requestedRoute?.bucketID
      ? 'The Bucket in this URL is not available to the current account.'
      : ''
    actions.syncBrowserLocation('replace')
  }

  function assertSessionAccount(nextIdentity, nextAccount, nextBuckets) {
    if (nextBuckets.some((bucket) => bucket.tenant_id !== nextIdentity.tenant_id && !bucket.shared)) {
      throw new SessionIntegrityError('Gateway returned a Bucket for a different tenant')
    }
    if (
      nextAccount.tenant_id !== nextIdentity.tenant_id ||
      nextAccount.principal_id !== nextIdentity.principal_id
    ) {
      throw new SessionIntegrityError('Gateway returned an account for a different identity')
    }
    if (nextIdentity.auth_method !== 'session') {
      throw new SessionIntegrityError('Gateway did not establish a cookie session')
    }
  }

  async function signOut() {
    if (logoutPending.value || !actions.canLeaveApp()) return
    const generation = ++lifetime.accountAccessGeneration
    actions.cancelBucketSelection()
    actions.abortActiveDaemonRequests()
    logoutPending.value = true
    busy.value = false
    const closeServerSession = sessionAuthenticated.value
    const sessionBaseURL = baseURL.value
    error.value = ''
    if (activeProfile.value && typeof window !== 'undefined') {
      window.localStorage.removeItem(profileStorageKey(activeProfile.value))
    }
    clearAuthentication()
    authView.value = 'login'
    actions.resetBucketWorkspace()
    bucketPickerOpen.value = false
    actions.syncBrowserLocation('signout')
    if (!closeServerSession) {
      if (actions.accountAccessIsCurrent(generation)) {
        logoutPending.value = false
      }
      return
    }
    try {
      await actions.withDaemonTimeout('sign out', (signal) => logoutAccount({ baseURL: sessionBaseURL, signal }))
    } catch {
      if (actions.accountAccessIsCurrent(generation)) {
        error.value =
          'This tab was cleared, but the Gateway could not confirm sign-out. Retry when connected or clear this site’s cookies before leaving this device.'
      }
    } finally {
      if (actions.accountAccessIsCurrent(generation)) {
        logoutPending.value = false
      }
    }
  }

  function clearAuthentication({ preserveAuthDrafts = false } = {}) {
    actions.invalidateBrowserWriterSession()
    activeProfile.value = ''
    writeQueues.clear()
    runInAction(() => pendingPushes.clear())
    if (!preserveAuthDrafts) {
      loginInput.value = ''
      passwordInput.value = ''
      registrationPassword.value = ''
    }
    identity.value = null
    account.value = null
    profileDraft.value = { display_name: '', email: '' }
    sessionAuthenticated.value = false
    accountMenuOpen.value = false
    accountPanel.value = ''
    adminOverview.value = null
    adminUsers.value = []
    tierDrafts.value = {}
    adminStatus.value = ''
    passkeys.value = []
    passkeyName.value = ''
    buckets.value = []
    baseURL.value = actions.browserGatewayBaseURL()
    apiKey.value = ''
  }

  async function openProfile(mode) {
    if (mode !== 'replace' && !actions.canLeaveApp()) return
    actions.closeFolderCreate()
    accountMenuOpen.value = false
    accountPanel.value = 'profile'
    bucketPickerOpen.value = false
    actions.syncBrowserLocation(mode === 'replace' ? 'replace' : 'push')
    await withProfile('load profile', async ({ baseURL, expectedAccount, signal, profile }) => {
      const nextPasskeys = await fetchPasskeys({ baseURL, expectedAccount, signal })
      const nextAccount = await profile()
      passkeys.value = nextPasskeys
      displayProfile(nextAccount)
    })
  }

  function displayProfile(user) {
    account.value = user
    profileDraft.value = { display_name: user.display_name, email: user.email }
  }

  // A cookie can change in another tab without changing this tab's model.
  // Recheck the original identity before mutations and before adopting replies.
  async function withProfile(operation, run) {
    if (!sessionAuthenticated.value || !account.value || !identity.value) return
    const generation = lifetime.accountAccessGeneration
    const expected = account.value.id
    const base = baseURL.value
    const current = () => actions.accountAccessIsCurrent(generation)
    error.value = ''
    busy.value = true
    try {
      await actions.withDaemonTimeout(operation, async signal => {
        const check = user => {
          signal.throwIfAborted()
          if (!current() || !identity.value || account.value?.id !== expected ||
              baseURL.value !== base || !expected || user?.id !== expected)
            throw new SessionIntegrityError('Gateway cookie session changed identity; sign in again')
          assertSessionAccount(identity.value, user, buckets.value)
        }
        const profile = async () => {
          const user = await fetchAccountProfile({ baseURL: base, expectedAccount: expected, signal })
          check(user)
          return user
        }
        await run({ baseURL: base, expectedAccount: expected, signal, profile, check })
      })
    } catch (err) {
      if (!current()) return
      if (accountSessionMustFailClosed(err)) {
        clearAuthentication({ preserveAuthDrafts: true })
        actions.resetBucketWorkspace()
        bucketPickerOpen.value = false
        actions.syncBrowserLocation('replace')
      }
      error.value = err instanceof Error ? err.message : String(err)
    } finally {
      if (current()) busy.value = false
    }
  }

  async function addPasskey() {
    await withProfile('create passkey', async ({ baseURL, expectedAccount, signal, profile }) => {
      await profile()
      await createPasskey({ baseURL, expectedAccount, name: passkeyName.value || 'Passkey', signal })
      const refreshed = await fetchPasskeys({ baseURL, expectedAccount, signal })
      await profile()
      passkeyName.value = ''
      passkeys.value = refreshed
    })
  }

  async function removePasskey(passkey) {
    if (!passkey?.id) return
    await withProfile('delete passkey', async ({ baseURL, expectedAccount, signal, profile }) => {
      await profile()
      await deletePasskey({ baseURL, expectedAccount, passkeyID: passkey.id, signal })
      await profile()
      passkeys.value = passkeys.value.filter(candidate => candidate.id !== passkey.id)
    })
  }

  async function saveProfile() {
    const displayName = profileDraft.value.display_name
    await withProfile('update profile', async ({ baseURL, expectedAccount, signal, profile, check }) => {
      await profile()
      const updated = await updateAccountProfile({ baseURL, expectedAccount, displayName, signal })
      check(updated)
      displayProfile(updated)
    })
  }

  async function openConsole(mode) {
    if (!isAdmin.value || !sessionAuthenticated.value || (mode !== 'replace' && !actions.canLeaveApp())) return
    actions.closeFolderCreate()
    accountMenuOpen.value = false
    accountPanel.value = 'console'
    bucketPickerOpen.value = false
    actions.syncBrowserLocation(mode === 'replace' ? 'replace' : 'push')
    error.value = ''
    adminStatus.value = ''
    busy.value = true
    try {
      const [overview, users] = await actions.withDaemonTimeout('load admin console', (signal) =>
        Promise.all([
          fetchAdminOverview({ baseURL: baseURL.value, signal }),
          fetchAdminUsers({ baseURL: baseURL.value, signal })
        ])
      )
      adminOverview.value = overview
      adminUsers.value = [...users].sort(
        (left, right) => Number(right.id === account.value?.id) - Number(left.id === account.value?.id)
      )
      tierDrafts.value = Object.fromEntries(users.map((user) => [user.id, user.tier]))
    } catch (err) {
      error.value = err instanceof Error ? err.message : String(err)
    } finally {
      busy.value = false
    }
  }

  async function changePlanCapacity(plan, quotaBytes) {
    if (!isAdmin.value || !sessionAuthenticated.value || busy.value) return
    error.value = ''
    adminStatus.value = ''
    busy.value = true
    try {
      const updated = await actions.withDaemonTimeout('change plan capacity', (signal) =>
        updatePlanCapacity({ baseURL: baseURL.value, plan, quotaBytes, signal })
      )
      const apply = (user) => user.tier === updated.id ? { ...user, quota_bytes: updated.quota_bytes } : user
      adminUsers.value = adminUsers.value.map(apply)
      account.value = apply(account.value)
      adminOverview.value = {
        ...adminOverview.value,
        tiers: adminOverview.value.tiers.map((tier) => tier.id === updated.id ? updated : tier),
        total_quota_bytes: adminUsers.value.reduce((sum, user) => sum + user.quota_bytes, 0)
      }
      adminStatus.value = { key: 'Capacity updated for all accounts on {plan}.', values: { plan: formatTier(updated.id, updated.quota_bytes) } }
      adminOverview.value = await actions.withDaemonTimeout('refresh admin statistics', (signal) =>
        fetchAdminOverview({ baseURL: baseURL.value, signal })
      )
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err)
      error.value = adminStatus.value ? `Capacity saved, but statistics could not be refreshed. ${message}` : message
    } finally {
      busy.value = false
    }
  }

  async function changeUserTier(user) {
    if (!isAdmin.value || !sessionAuthenticated.value) return
    error.value = ''
    adminStatus.value = ''
    busy.value = true
    try {
      const updated = await actions.withDaemonTimeout('change user tier', (signal) =>
        updateAdminUserTier({
          baseURL: baseURL.value,
          userID: user.id,
          tier: tierDrafts.value[user.id],
          signal
        })
      )
      adminUsers.value = adminUsers.value.map((candidate) => (candidate.id === updated.id ? updated : candidate))
      tierDrafts.value[updated.id] = updated.tier
      if (account.value?.id === updated.id) account.value = updated
      adminStatus.value = {
        key: 'Plan updated for {user}: {plan}.',
        values: { user: updated.display_name || updated.username, plan: formatTier(updated.tier, updated.quota_bytes) }
      }
      adminOverview.value = await actions.withDaemonTimeout('refresh admin statistics', (signal) =>
        fetchAdminOverview({ baseURL: baseURL.value, signal })
      )
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err)
      error.value = adminStatus.value
        ? `The plan was saved, but storage statistics could not be refreshed: ${message}`
        : message
    } finally {
      busy.value = false
    }
  }

  function closeAccountPanel() {
    actions.goToBuckets('replace')
  }
  return {
    restoreInitialSession,
    accountSessionMustFailClosed,
    submitAccountLogin,
    submitPasskeyLogin,
    submitRegistration,
    assertSessionAccount,
    signOut,
    clearAuthentication,
    openProfile,
    addPasskey,
    removePasskey,
    saveProfile,
    openConsole,
    changeUserTier,
    changePlanCapacity,
    closeAccountPanel
  }
}
