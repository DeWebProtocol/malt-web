import { runInAction } from 'mobx'
import { bindingMove, canMoveBinding } from '../apps/bucket.mjs'
import { compareBase, writableIdentity } from '../apps/completion-review.mjs'
import { bindingConfirmation } from '../apps/confirmations.js'
import { appIdentity } from '../apps/instances.js'
import { checkInstall } from '../apps/packages.mjs'
import { canManageBucket } from '../lib/bucket-display.mjs'
import { fetchAccountProfile, fetchBuckets, fetchBucketRefs, fetchBranchCommit } from '../lib/malt-client.mjs'

function verifiedDirectory(view) {
  return view?.kind === 'dir' && view.path === '' && view.verification?.valid && view.verification.payloadBound
}

// These controls belong to Studio, never to the embedded application. Both
// directions change only the binding, in one signed preserve transaction.
export async function changeStoreBinding(state, actions, lifetime, createReader, restore) {
  const bucket = state.selectedBucket.value
  let current = state.appSession.value
  if (!canManageBucket(bucket) || !state.appWritable.value || state.newerHeadAvailable.value ||
      state.appLocked.value || state.hasLocalChanges.value || state.localBuild.value ||
      state.accountPanel.value || state.bucketPickerOpen.value || state.previewView.value ||
      state.currentPath.value || !verifiedDirectory(state.proofView.value) ||
      (restore ? current : current?.source !== 'store' || state.appBusy.value)) return

  const epoch = lifetime.workspaceEpoch
  const generation = lifetime.accountAccessGeneration
  const provider = state.providerChoice.value
  const snapshot = actions.captureWorkspaceSnapshot('')
  const selected = () => epoch === lifetime.workspaceEpoch && generation === lifetime.accountAccessGeneration &&
    actions.bucketScopeIsCurrent(snapshot.scope)
  state.writeIngressPendingCount.value++
  state.error.value = ''
  actions.dismissUploadSuccessToast()
  let publishing = false
  try {
    const context = actions.captureUploadContext()
    const { scope, base } = context
    const identity = writableIdentity(bucket, state.account.value)
    const matches = (item, account) => item?.name === bucket.name &&
      JSON.stringify(writableIdentity(item, account)) === JSON.stringify(identity)
    const guard = () => {
      const head = state.localHead.value
      if (!selected() || !actions.workspaceSnapshotMatches(snapshot) || !identity.principal ||
          !matches(state.selectedBucket.value, state.account.value) || !base.commit_id ||
          state.providerChoice.value !== provider || head?.commit_id !== base.commit_id ||
          head.revision !== base.revision || !state.appWritable.value || state.newerHeadAvailable.value ||
          state.appEditing.value || state.appSession.value !== current || state.accountPanel.value ||
          state.bucketPickerOpen.value || state.previewView.value || state.localBuild.value ||
          !verifiedDirectory(state.proofView.value) || !canMoveBinding(state.entries.value, restore)) {
        throw new Error('Store binding changed')
      }
    }
    guard()
    const reader = createReader(snapshot, AbortSignal.timeout(45000))
    const { release, files, deletions } = await bindingMove(reader, current)
    guard()
    if (!window.confirm(bindingConfirmation({ restore, bucket, release, root: context.root }))) return

    await actions.requireSession('write', scope)
    guard()
    const access = { ...context.access, expectedAccount: identity.account }
    // Signing may open a device prompt, and an interrupted push may be retried
    // much later. Recheck management rights and release status at delivery.
    async function authorize(signal) {
      if (!selected()) throw new Error('Bucket changed')
      const options = { ...access, signal }
      const [profile, list] = await Promise.all([
        fetchAccountProfile(options), fetchBuckets(options), restore && checkInstall(release, signal)
      ])
      if (!selected() || !matches(state.selectedBucket.value, state.account.value) ||
          !matches(list.find(b => b.id === identity.bucket), profile)) throw new Error('Bucket rights changed')
    }
    const options = { ...access, signal: AbortSignal.timeout(45000) }
    const [refs] = await Promise.all([fetchBucketRefs(options), authorize(options.signal)])
    const main = refs.branches[0]
    compareBase(main, { bucket: identity.bucket, commit: base.commit_id, revision: base.revision, root: base.root })
    await fetchBranchCommit(options, main)
    guard()
    // A retry may publish after this screen has gone away. Clear local launch
    // approvals before queueing, even if the eventual push needs recovery.
    const cleared = state.approvals.revoke(scope)
    if (current?.approved) {
      state.appSession.value = { ...current, approved: false }
      current = state.appSession.value
    }
    if (!cleared) {
      state.error.value = 'Could not clear app approvals. Check browser storage access and try again.'
      return
    }
    const previous = state.uploadResult.value
    publishing = true
    let attempted = false
    const publicationCheck = {
      expectedAccount: identity.account,
      beforeDelivery: async (signal) => {
        const deadline = AbortSignal.timeout(15000)
        try {
          await authorize(signal ? AbortSignal.any([deadline, signal]) : deadline)
          attempted = true
        } catch {
          // The service may have accepted an earlier attempt even if the
          // reply never arrived. Keep the signed push available for review.
          if (attempted) throw new Error('Could not confirm the app change. Check pending changes and history in Files.')
          throw new Error('Cannot confirm Bucket access or the app version. Refresh before trying again.')
        }
      }
    }
    await actions.uploadWriteIntents({ ...context, access, atomic: true, guard, publicationCheck }, files, deletions)
    await lifetime.writeIntentDrainPromise
    if (!selected()) return
    const result = state.uploadResult.value
    if (!result || previous === result || result.baseRoot !== context.root) throw new Error('Missing publication')
    if (result.gatewayPush?.status === 'branched') {
      state.error.value = 'The app change is on a conflict branch. Review it in Files before trying again.'
      return
    }
    if (!result.selected || result.gatewayPush?.status !== 'fast_forward' ||
        result.candidateRoot !== result.mainRoot || result.mainRoot !== state.root.value ||
        !verifiedDirectory(state.proofView.value) || !canMoveBinding(state.entries.value, !restore))
      throw new Error('Unverified publication')
    runInAction(() => {
      if (restore) state.appBuckets.set(bucket.id, appIdentity(release))
      else state.appBuckets.delete(bucket.id)
    })
    actions.showTransientUploadSuccess(restore ? 'App restored. Review it before opening.' : 'App uninstalled. Data kept in Files.')
  } catch {
    if (!selected() || state.error.value) return
    if (publishing) state.error.value = 'Could not confirm the app change. Check pending changes and history in Files.'
    else state.error.value = restore
      ? 'Cannot restore this app. Check the saved binding, data, published version and Bucket access.'
      : 'Cannot uninstall this app. Refresh the Bucket and check access and app.uninstalled.json.'
  } finally {
    if (epoch === lifetime.workspaceEpoch) {
      state.writeIngressPendingCount.value--
      state.writeIngressStatus.value = ''
    }
  }
}
