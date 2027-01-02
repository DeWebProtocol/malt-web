import { describe, it, expect, vi, afterEach } from 'vitest'
import { createHash, generateKeyPairSync, sign, webcrypto } from 'node:crypto'
import { authorizeCompletion, digest } from '../src/apps/approval-key.mjs'
import { completionText } from '../src/apps/completion-copy.mjs'
import { compareBase, makeReview, parseCompletion, verifyReviewTime, writableIdentity } from '../src/apps/completion-review.mjs'

const base = {request:'cdcd56f4-8e14-49ab-8e8f-5575fb9783fd',bucket:'demo',root:'snapshot',
  commit:'c1',revision:12,issued:100,expires:200,account:'owner',principal:'signer'}
const intent = {app:'studio.todo',bucket_id:'demo',root:'snapshot',request:base.request,action:'complete',
  project:'root',task:'one',expected:false}

const app = {root:base.root,source:'store',directories:new Set(['tasks']),records:{
  'lists.json':[{id:'inbox',name:'Inbox'},{id:'demo',name:'Demo'}],
  'tasks/root.json':{id:'root',parentId:null,listId:'demo',title:'Project',description:'',priority:1,
    completed:false,dueDate:null,order:0},
  'tasks/one.json':{id:'one',parentId:'root',listId:'demo',title:'One',description:'',priority:'inherit',
    completed:false,dueDate:null,order:1}
}}
afterEach(()=>vi.unstubAllGlobals())

describe('trusted review contract',()=>{
  it('only accepts one strict proposal for this open request',()=>{
    const text = JSON.stringify(intent)
    expect(parseCompletion(text+'\n',base)).toEqual(intent)
    const bad = [{request:'other'},{task:'../a'},{bucket_id:'another'},{project:['root']},{expected:true},
      {action:'delete'},{app:'other.app'},{root:'other'},{changes:[]},{token:'hidden'}]
    for (const patch of bad) expect(()=>parseCompletion(JSON.stringify({...intent,...patch}),base)).toThrow()
    expect(()=>parseCompletion(text.replace('{','{"expected":true,'),base)).toThrow()
    expect(()=>parseCompletion(' '.repeat(2049)+text,base)).toThrow()
  })
  it('a reused Root or principal does not revive an obsolete approval',()=>{
    const main = {name:'main',bucket_id:'demo',root:base.root,commit_id:'c1',revision:12}
    compareBase(main,base)
    for (const change of [{commit_id:'c2'},{name:'fork'},{revision:13},{root:'changed'},{bucket_id:'copy'}])
      expect(()=>compareBase({...main,...change},base)).toThrow()
    const user = {id:base.account,principal_id:'personal'}
    const bucket = {state:'active',shared:true,role:'writer',principal_id:'member',id:'demo'}
    expect(writableIdentity(bucket,user).principal).toBe('member')
    for (const change of [{state:'archived'},{encryption:'e2ee'},{role:'reader'}])
      expect(()=>writableIdentity({...bucket,...change},user)).toThrow()
  })
  it('binds the exact before/after delta, request, key, author, commit and expiry',async()=>{
    vi.stubGlobal('crypto',webcrypto)
    const plan = await makeReview(app,base,intent,new Date(120))
    expect(plan.files.map(f=>f.path)).toEqual(['data/tasks/one.json','data/tickets/0.json'])
    expect(plan.edits[0].after.completed).toBe(true)
    expect(plan.edits[0].before.completed).toBe(false)
    for (const diff of [{principal:'member'},{account:'guest'},{commit:'c2'},{revision:13},
      {approvalKey:'other'},{signingKey:'other'},{request:'new'},{expires:180}])
      expect((await makeReview(app,{...base,...diff},intent,new Date(120))).fingerprint).not.toBe(plan.fingerprint)
    for (const now of [99,200]) await expect(makeReview(app,base,intent,new Date(now))).rejects.toThrow()
  })
  it('invalidates approvals at local midnight or an offset change during signing',()=>{
    const now = new Date(2027,0,1,23,59)
    const plan = {day:'2027-01-01',offset:now.getTimezoneOffset(),zone:Intl.DateTimeFormat().resolvedOptions().timeZone}
    verifyReviewTime(plan,now)
    expect(()=>verifyReviewTime(plan,new Date(+now+60000))).toThrow('STALE_APPROVAL')
    expect(()=>verifyReviewTime({...plan,offset:plan.offset+60},now)).toThrow('STALE_APPROVAL')
  })
  it('keeps every approval step and failure localized',()=>{
    const en = completionText('en')
    expect(completionText('unknown')).toEqual(en)
    for (const language of ['zh-CN','ja','ko'])
      for (const [id,v] of Object.entries(completionText(language))) {
        expect(v).toBeTruthy()
        expect(v).not.toBe(en[id])
      }
  })
})

describe('device approval',()=>{
  it('requires an active trusted surface, user verification and a matching signed challenge',async()=>{
    const {publicKey,privateKey} = generateKeyPairSync('ec',{namedCurve:'prime256v1'})
    const key = {id:'YWJj',publicKey:publicKey.export({type:'spki',format:'der'}).toString('base64url')}
    const origin = 'https://studio.example'
    const hash = value => createHash('sha256').update(value).digest()
    const get = vi.fn()
    const window = {}
    window.top = window
    const userActivation = {isActive:true}
    vi.stubGlobal('window',window).stubGlobal('isSecureContext',true).stubGlobal('crypto',webcrypto)
      .stubGlobal('location',{origin,hostname:'studio.example'}).stubGlobal('document',{visibilityState:'visible'})
      .stubGlobal('navigator',{userActivation,credentials:{get}}).stubGlobal('PublicKeyCredential',class {})
    const challenge = await digest({intent,base})
    function assertion(flags,patch={},rp='studio.example') {
      const client = Buffer.from(JSON.stringify({type:'webauthn.get',challenge,origin,...patch}))
      const auth = Buffer.concat([hash(rp),Buffer.from([flags,0,0,0,1])])
      const signature = sign('sha256',Buffer.concat([auth,hash(client)]),privateKey)
      return {id:key.id,type:'public-key',response:{clientDataJSON:Uint8Array.from(client).buffer,
        authenticatorData:Uint8Array.from(auth).buffer,signature:Uint8Array.from(signature).buffer}}
    }
    get.mockResolvedValueOnce(assertion(5))
    await authorizeCompletion(key,challenge)
    expect(get.mock.calls[0][0].publicKey.userVerification).toBe('required')
    const wrong = assertion(5)
    new Uint8Array(wrong.response.signature)[7] ^= 1
    for (const bad of [assertion(1),assertion(4),assertion(5,{origin:'https://other.example'}),
      assertion(5,{crossOrigin:true}),assertion(5,{challenge:'old'}),assertion(5,{},'other.example'),wrong]) {
      get.mockResolvedValueOnce(bad)
      await expect(authorizeCompletion(key,challenge)).rejects.toThrow()
    }
    userActivation.isActive = false
    await expect(authorizeCompletion(key,challenge)).rejects.toThrow()
    userActivation.isActive = true
    window.top = {}
    await expect(authorizeCompletion(key,challenge)).rejects.toThrow()
  })
})
