import {it,expect,vi,afterEach,beforeEach} from 'vitest'
import {createCompletion} from '../src/workspace/completion.js'
import * as client from '../src/lib/malt-client.mjs'
import {authorizeCompletion} from '../src/apps/approval-key.mjs'

vi.mock('../src/lib/malt-client.mjs',()=>({
  fetchAccountProfile:vi.fn(),fetchBuckets:vi.fn(),fetchBucketRefs:vi.fn(),fetchBranchCommit:vi.fn(),
  uploadUnixFSPayloads:vi.fn(),materializeUnixFSWriteIntents:vi.fn(),pushBucketRoot:vi.fn(),readContentBlob:vi.fn()
}))
vi.mock('../src/apps/packages.mjs',()=>({checkInstall:vi.fn()}))
vi.mock('../src/apps/approval-key.mjs',()=>({
  digest:async value => JSON.stringify(value),authorizeCompletion:vi.fn(),enrollApprovalKey:vi.fn()
}))
vi.mock('../src/apps/completion-review.mjs',async importOriginal=>({
  ...await importOriginal(),
  makeReview:async(app,base,intent)=>{
    const now = new Date()
    return {day:[now.getFullYear(),now.getMonth()+1,now.getDate()].map(n=>String(n).padStart(2,'0')).join('-'),
      offset:now.getTimezoneOffset(),title:'test',edits:[],zone:base.zone,fingerprint:intent.request,
      files:[{path:'data/tasks/a.json',file:{text:async()=>'{}'}}]}
  }
}))
const user = {id:'owner',principal_id:'personal',tenant_id:'local'}
const bucket = {id:'demo',role:'owner',state:'active',layout:'flat-v1',tenant_id:'local'}
const head = {root:'first',revision:1,commit_id:'c1',name:'main',kind:'main',bucket_id:'demo'}
const kms = {publicKey:vi.fn(async()=>({public_key:'key'})),sign:vi.fn()}
const profile = 'https://example.test/api'
const storage = new Map()
const root = 'second'
const receipt = {root,transaction_id:'tx'}
function setup() {
  const values = {appSession:{approved:true,publisherId:'studio',source:'store',root:'first',
    pkg:{manifest:{id:'studio.todo',version:'0.0.28',dataVersion:2}}},selectedBucket:bucket,account:user,
    providerChoice:'builtin',sessionWritable:true,root:'first',localHead:head,failedWriteIntents:[],
    appEditing:false,writeOperationPending:false,newerHeadAvailable:false,accountPanel:false,
    bucketPickerOpen:false,appBusy:false,queuedWriteIntentCount:0,pendingPush:null}
  const state = Object.fromEntries(Object.entries(values).map(([k,value])=>[k,{value}]))
  const actions = {
    captureUploadContext:()=>({access:{baseURL:profile},scope:{bucketID:'demo'},base:head,root:'first'}),
    bucketScopeIsCurrent:()=>true,signingClient:()=>kms,cancelSelectedWriterSessionWarmup(){},
    requireSession:async()=>{},ensureBrowserWriterSession:async()=>({binding:{}}),
    invalidateBrowserWriterSession(){},unixFSWriteOptions:()=>({
      verifyExistingContent:async()=>({valid:true,payloadBound:true})
    })
  }
  const lifetime = {workspaceEpoch:0,accountAccessGeneration:0}
  const start = ()=>createCompletion(state,actions,lifetime,new AbortController().signal)
  const flow = start()
  const text = JSON.stringify({request:flow.base.request,root:'first',action:'complete',task:'a',project:'root',
    expected:false,bucket_id:'demo',app:'studio.todo'})
  return {state,lifetime,start,flow,text,prepare:async()=> (await flow.inspect(text)).fingerprint}
}

beforeEach(()=>{
  vi.clearAllMocks()
  storage.clear()
  storage.set('malt.approval-key.'+JSON.stringify([profile,user.id]),JSON.stringify({id:'operator'}))
  const win = {isSecureContext:true}
  win.top = win
  vi.stubGlobal('window',win).stubGlobal('isSecureContext',true)
    .stubGlobal('location',{origin:'https://example.test'})
    .stubGlobal('navigator',{locks:{request:async(_name,_opts,callback)=>callback({})}})
    .stubGlobal('localStorage',{getItem:k=>storage.get(k)??null,setItem:(k,v)=>storage.set(k,v),removeItem:k=>storage.delete(k)})
  client.fetchAccountProfile.mockResolvedValue(user)
  client.fetchBuckets.mockResolvedValue([bucket])
  client.fetchBucketRefs.mockResolvedValue({branches:[head]})
  client.fetchBranchCommit.mockResolvedValue({})
  client.uploadUnixFSPayloads.mockResolvedValue([{inlineBytes:new Uint8Array([1])}])
  client.materializeUnixFSWriteIntents.mockResolvedValue({
    oldRoot:'first',newRoot:root,transactionID:'tx',response:{receipt}
  })
  client.readContentBlob.mockResolvedValue({bytes:new TextEncoder().encode('{}')})
})
afterEach(()=>vi.unstubAllGlobals())

it('checks the live account, signed base and session generation again after the ceremony',async()=>{
  for(const change of ['account','revision','session','role','root','draft']) {
    const {state,lifetime,flow,prepare} = setup()
    const fingerprint = await prepare()
    authorizeCompletion.mockImplementationOnce(async()=>{
      if(change==='account') client.fetchAccountProfile.mockResolvedValueOnce({...user,id:'intruder'})
      if(change==='revision') client.fetchBucketRefs.mockResolvedValueOnce({branches:[{...head,revision:2}]})
      if(change==='role') client.fetchBuckets.mockResolvedValueOnce([{...bucket,role:'reader'}])
      if(change==='session') lifetime.accountAccessGeneration++
      if(change==='root') state.root.value='another'
      if(change==='draft') state.appEditing.value=true
    })
    await expect(flow.approve(fingerprint)).rejects.toThrow()
    await expect(flow.approve(fingerprint)).rejects.toThrow()
  }
  expect(client.pushBucketRoot).not.toHaveBeenCalled()
  expect(client.uploadUnixFSPayloads).not.toHaveBeenCalled()
})

it('does not repeat a signed write after an uncertain response, even across a new controller',async()=>{
  const {start,flow,prepare}=setup()
  client.pushBucketRoot.mockImplementationOnce(async options=>{
    expect(options.expectedAccount).toBe(user.id)
    expect(options.mergePolicy).toBe('preserve')
    await options.beforePush({id:'c2',author:'personal',public_key:'key'})
    client.fetchBranchCommit.mockResolvedValue({message:options.message,author:'personal',public_key:'key',
      merge_policy:'preserve'})
    throw new TypeError('reply lost')
  })
  const token=await prepare()
  expect((await flow.approve(token)).status).toBe('unconfirmed')
  await expect(flow.approve(token)).rejects.toThrow()
  const recovered = start()
  expect(recovered.pending.commit).toBe('c2')
  client.fetchBucketRefs.mockResolvedValue({branches:[{...head,root,commit_id:'c2',revision:2}]})
  client.readContentBlob.mockResolvedValueOnce({bytes:new TextEncoder().encode('wrong')})
  await expect(recovered.reconcile()).rejects.toThrow()
  expect((await recovered.reconcile()).status).toBe('published')
  expect(start().pending).toBeNull()
  expect(client.pushBucketRoot).toHaveBeenCalledTimes(1)
  expect(authorizeCompletion).toHaveBeenCalledTimes(1)
})

it('treats lagging or inconsistent main as unconfirmed and only reports a strictly newer version',async()=>{
  const {flow,prepare,start} = setup()
  client.pushBucketRoot.mockImplementationOnce(async options=>{
    await options.beforePush({id:'c2',author:'personal',public_key:'key'})
    client.fetchBranchCommit.mockResolvedValue({message:options.message,author:'personal',public_key:'key',
      merge_policy:'preserve'})
    return {candidate:{id:'c2'},status:'fast_forward',head:{revision:2}}
  })
  expect((await flow.approve(await prepare())).status).toBe('unconfirmed')
  const next = start()
  client.fetchBucketRefs.mockResolvedValue({branches:[{...head,revision:2,commit_id:'fork'}]})
  expect((await next.reconcile()).status).toBe('unconfirmed')
  client.fetchBucketRefs.mockResolvedValue({branches:[{...head,revision:3,commit_id:'c3'}]})
  expect((await next.reconcile()).status).toBe('advanced')
  expect(client.pushBucketRoot).toHaveBeenCalledTimes(1)
})

it('can archive a missing commit without resubmission, keeping its request and hashes',async()=>{
  const {flow,start,prepare}=setup()
  client.pushBucketRoot.mockImplementationOnce(async options=>{
    await options.beforePush({id:'missing',author:'personal',public_key:'key'})
    throw new TypeError('offline')
  })
  await flow.approve(await prepare())
  const second = start()
  expect(second.pending.commit).toBe('missing')
  await second.archive()
  expect(start().pending).toBeNull()
  expect([...storage.keys()].some(k=>k.endsWith('.archive.'+flow.base.request))).toBe(true)
  expect(client.pushBucketRoot).toHaveBeenCalledTimes(1)
  const next = setup()
  client.pushBucketRoot.mockImplementationOnce(async options=>{
    await options.beforePush({id:'second',author:'personal',public_key:'key'})
    throw new TypeError('offline')
  })
  await next.flow.approve(await next.prepare())
  expect(start().pending.commit).toBe('second')
  await expect(flow.reconcile()).rejects.toThrow('STALE_APPROVAL')
  await expect(second.reconcile()).rejects.toThrow('STALE_APPROVAL')
  expect(start().pending.commit).toBe('second')
})
