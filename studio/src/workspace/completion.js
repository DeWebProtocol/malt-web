import { fetchAccountProfile, fetchBuckets, fetchBucketRefs, fetchBranchCommit,
  materializeUnixFSWriteIntents, pushBucketRoot, readContentBlob, uploadUnixFSPayloads } from '../lib/malt-client.mjs'
import { checkInstall } from '../apps/packages.mjs'
import { authorizeCompletion, digest, enrollApprovalKey } from '../apps/approval-key.mjs'
import { compareBase, makeReview, parseCompletion, requireCurrent as check, verifyReviewTime, writableIdentity } from '../apps/completion-review.mjs'

const same = (a,b) => JSON.stringify(a) === JSON.stringify(b)
const dateZone = () => Intl.DateTimeFormat().resolvedOptions().timeZone

// This controller lives only in the top-level browser. No operation is
// exported to the application port, to the CLI or to a network listener.
export function createCompletion(state, actions, lifetime, signal) {
  const app = state.appSession.value
  const manifest = app?.pkg.manifest
  const context = actions.captureUploadContext()
  const { scope, access } = context
  const epoch = lifetime.workspaceEpoch
  const generation = lifetime.accountAccessGeneration
  const bucket = state.selectedBucket.value
  const user = state.account.value
  const identity = writableIdentity(bucket,user)
  const provider = state.providerChoice.value
  check(window.top === window && window.isSecureContext && !access.apiKey && !context.path &&
    app?.approved && app.source === 'store' && app.publisherId === 'studio' &&
    manifest.id === 'studio.todo' && manifest.dataVersion === 2 && app.root === context.root &&
    context.base.commit_id && identity.principal && identity.bucket === scope.bucketID)
  const issued = Date.now()
  const base = Object.freeze({
    ...identity, service: new URL(access.baseURL,location.origin).href, request:crypto.randomUUID(),
    release:app.release, version:manifest.version, package:app.sha256, provider,
    root:context.root, commit:context.base.commit_id, revision:context.base.revision,
    zone:dateZone(), issued, expires:issued+600000
  })
  const keySlot = 'malt.approval-key.' + JSON.stringify([base.service,base.account])
  const journal = 'malt.completion.' + JSON.stringify([base.service,identity])
  let key = JSON.parse(localStorage.getItem(keySlot))
  let review
  let spent = false
  let active = false

  function session() {
    signal.throwIfAborted()
    check(epoch === lifetime.workspaceEpoch && generation === lifetime.accountAccessGeneration &&
      actions.bucketScopeIsCurrent(scope) && state.account.value?.id === identity.account &&
      same(writableIdentity(state.selectedBucket.value,state.account.value),identity))
  }

  function guard() {
    session()
    if (review) verifyReviewTime(review)
    check(Date.now() >= issued && Date.now() < base.expires && base.zone === dateZone() &&
      state.appSession.value === app && state.sessionWritable.value && !state.appEditing.value &&
      !state.newerHeadAvailable.value && !state.accountPanel.value && !state.bucketPickerOpen.value &&
      state.providerChoice.value === provider && state.root.value === base.root &&
      state.localHead.value?.commit_id === base.commit && state.localHead.value?.revision === base.revision &&
      !state.pendingPush.value && !state.queuedWriteIntentCount.value && !state.failedWriteIntents.value.length &&
      !lifetime.writeIntentDrainPromise && (active || !state.appBusy.value))
  }

  async function live(remaining, verifyBase = true) {
    session()
    const options = {...access,expectedAccount:identity.account,signal:remaining}
    const [profile,list,refs] = await Promise.all([
      fetchAccountProfile(options),fetchBuckets(options),fetchBucketRefs(options)
    ])
    check(same(writableIdentity(list.find(b=>b.id === base.bucket),profile),identity))
    const main = refs.branches[0]
    if (verifyBase) compareBase(main,base)
    await fetchBranchCommit(options,main)
    session()
    return refs
  }

  async function enroll() {
    guard()
    check(!key && !review && !spent)
    const next = await enrollApprovalKey(base.account,signal)
    guard()
    check(!localStorage.getItem(keySlot))
    localStorage.setItem(keySlot,JSON.stringify(next))
    key = next
  }

  async function prepare(intent,remaining) {
    guard()
    await Promise.all([live(remaining),checkInstall(app,remaining)])
    const signer = await actions.signingClient().publicKey()
    const approval = { ...base, signingKey:signer.public_key, format:signer.format, approvalKey:key.id }
    const plan = await makeReview(app,approval,intent)
    guard()
    return { ...plan, intent, signer:signer.public_key }
  }

  async function inspect(text) {
    check(key && !spent && !review && !localStorage.getItem(journal))
    const intent = parseCompletion(text,base)
    const plan = await prepare(intent,AbortSignal.any([signal,AbortSignal.timeout(45000)]))
    check(!spent && !review)
    review = plan
    return { title:plan.title, edits:structuredClone(plan.edits), day:plan.day,
      fingerprint:plan.fingerprint, signer:plan.signer, intent }
  }

  // A journal entry contains only identities and hashes. Never re-sign from
  // storage. A reload, a dropped response or an uncertain replay is read-only.
  const original = localStorage.getItem(journal)
  function pendingDetails() {
    const record = JSON.parse(original)
    return record && {commit:record.commit,request:record.request,root:record.root}
  }

  async function archive() {
    session()
    check(original && !spent)
    await navigator.locks.request(journal,{ifAvailable:true},lock=>{
      session()
      check(lock && localStorage.getItem(journal) === original)
      // Keep the evidence available locally. Archival cannot resume a push.
      localStorage.setItem(journal+'.archive.'+pendingDetails().request,original)
      localStorage.removeItem(journal)
      spent = true
    })
  }

  async function reconcile() {
    session()
    const saved = localStorage.getItem(journal)
    check(saved && (original ? saved === original : spent))
    const pending = JSON.parse(saved)
    check(pending.request === (original ? pendingDetails().request : base.request) &&
      same(pending.identity,identity))
    const remaining = AbortSignal.any([signal,AbortSignal.timeout(45000)])
    const refs = await live(remaining,false)
    const {commit,root,files,request} = pending
    const actual = await fetchBranchCommit({...access,signal:remaining},{commit_id:commit,root})
    check(actual.author === identity.principal && actual.public_key === pending.signer &&
      actual.message === pending.message && actual.merge_policy === 'preserve')
    const {verifyExistingContent} = actions.unixFSWriteOptions(access,root)
    for (const file of files) {
      const payload = await readContentBlob({...access,root,path:file.path,signal:remaining})
      const verified = await verifyExistingContent(file.path,payload,remaining)
      check(verified?.valid && verified.payloadBound &&
        await digest(new TextDecoder('utf-8',{fatal:true}).decode(payload.bytes)) === file.hash)
    }
    session()
    const main = refs.branches[0]
    const branch = refs.branches.find(b => b.commit_id === commit && b.root === root)
    // A signed earlier Head can be returned by a lagging replica. Neither it
    // nor a different commit at the same revision proves main has advanced.
    let status = 'unconfirmed'
    if (branch?.kind === 'main' && main.revision === pending.baseRevision + 1) status = 'published'
    else if (branch?.kind === 'conflict' || pending.conflict) status = 'conflict'
    else if (pending.publishedRevision === pending.baseRevision+1 &&
      main.revision > pending.publishedRevision) status = 'advanced'
    if (status !== 'unconfirmed' && localStorage.getItem(journal) === saved) localStorage.removeItem(journal)
    return {status,request,commit,root,main:main.commit_id,branch:branch?.name ?? pending.conflict}
  }

  async function approve(fingerprint) {
    guard()
    check(!spent && review && review.fingerprint === fingerprint &&
      same(key,JSON.parse(localStorage.getItem(keySlot))) && !localStorage.getItem(journal))
    spent = true
    const remaining = AbortSignal.any([signal,AbortSignal.timeout(base.expires-Date.now())])
    await authorizeCompletion(key,fingerprint,remaining)
    const plan = await prepare(review.intent,remaining)
    check(plan.fingerprint === fingerprint && same(key,JSON.parse(localStorage.getItem(keySlot))))
    guard()
    return navigator.locks.request(journal,{ifAvailable:true},async lock => {
      guard()
      check(lock && !localStorage.getItem(journal))
      actions.cancelSelectedWriterSessionWarmup()
      active = true
      state.writeOperationPending.value = true
      let binding
      let saved
      try {
        await actions.requireSession('write',scope)
        guard()
        const options = actions.unixFSWriteOptions(access,context.root)
        const inputs = await uploadUnixFSPayloads({...options,files:plan.files,inline:true,signal:remaining})
        check(inputs.every(i=>i.inlineBytes))
        const files = await Promise.all(plan.files.map(async f=>({path:f.path,hash:await digest(await f.file.text())})))
        const prepared = await actions.ensureBrowserWriterSession(context,{signal:remaining})
        binding = prepared.binding
        guard()
        const message = 'Studio Task '+base.request+' '+fingerprint
        let publication
        const publish = async (root,tx) => {
          check(!saved && root && root !== base.root)
          const fresh = await prepare(review.intent,remaining)
          check(fresh.fingerprint === fingerprint)
          const kms = actions.signingClient()
          guard()
          return pushBucketRoot({
            ...access, expectedAccount:base.account, transaction:tx, transactionAuthor:base.principal,
            baseCommit:base.commit,baseRoot:base.root,baseRevision:base.revision,candidateRoot:root,
            message, mergePolicy:'preserve',pushID:tx ? tx.batch.transaction_id : base.request,
            createdAt:new Date().toISOString(),signal:remaining,
            kms:{sign(...args) {
              guard()
              check(args[2] === base.principal)
              return kms.sign(...args)
            }},
            async beforePush(signed) {
              // A KMS prompt can outlive the day, authorization or original Head.
              await Promise.all([live(remaining), checkInstall(app,remaining)])
              guard()
              check(same(key,JSON.parse(localStorage.getItem(keySlot))) && signed.public_key === plan.signer && signed.author === base.principal &&
                !localStorage.getItem(journal))
              const entry = {identity,request:base.request,root,commit:signed.id,signer:plan.signer,message,files,
                baseRevision:base.revision}
              localStorage.setItem(journal,JSON.stringify(entry))
              saved = entry
            }
          })
        }
        const result = await materializeUnixFSWriteIntents({
          ...options,expectedAccount:base.account,signal:remaining,
          writer:prepared.writer,writerSession:prepared.writerSession,
          intents:inputs.map((item,i)=>({...item,id:base.request+'-'+i,kind:'put-file'})),
          commitTransaction:bucket.atomic_transactions ? async tx => {
            publication = await publish(tx.batch.root,tx)
            return publication
          } : undefined
        })
        check(result.oldRoot === base.root && result.newRoot && result.transactionID &&
          result.response?.receipt?.root === result.newRoot &&
          result.response.receipt.transaction_id === result.transactionID)
        publication ??= await publish(result.newRoot)
        check(saved.commit === publication.candidate.id && saved.root === result.newRoot)
        if (publication.status === 'fast_forward') saved.publishedRevision = publication.head.revision
        saved.conflict = publication.branch?.name
        localStorage.setItem(journal,JSON.stringify(saved))
        return await reconcile()
      } catch (error) {
        if (!saved) throw error
        return { status:'unconfirmed',request:base.request,commit:saved.commit,root:saved.root }
      } finally {
        active = false
        if (binding) actions.invalidateBrowserWriterSession(binding)
        if (epoch === lifetime.workspaceEpoch) state.writeOperationPending.value = false
      }
    })
  }

  guard()
  return { base, enrolled:!!key, pending:pendingDetails(), enroll, inspect, approve, reconcile, archive }
}
