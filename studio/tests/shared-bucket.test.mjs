import assert from 'node:assert/strict'
import { test } from 'vitest'
import { sharedIdentity, signingScope } from '../src/lib/shared-bucket.mjs'

test('only reader and writer can use the shared subject', () => {
  const account = {tenantId:'home',principalId:'guest'}
  const shared = {shared:true,tenant_id:'resource',principal_id:'member_123',role:'writer'}
  assert.equal(signingScope(account,{}),account)
  assert.deepEqual(signingScope(account,shared),{tenantId:'resource',principalId:'member_123'})
  assert.deepEqual(sharedIdentity({...shared,shared:false}),{})
  const id = 'maltshare_invite_123.role_4'
  assert.equal(signingScope(account,{...shared,principal_id:id,role:'reader'}).principalId,id)
  for (const patch of [{role:'owner'},{role:'admin'},{principal_id:'guest'},{principal_id:''},{encryption:'e2ee'}])
    assert.throws(()=>signingScope(account,{...shared,...patch}))
})

import { bucketProfile } from '../src/lib/shared-bucket.mjs'
test('renewed access cannot resume work signed or staged by a former member', () => {
  const guest = {shared:true, tenant_id:'t', role:'writer', principal_id:'member_one'}
  const profile = bucketProfile('a/b',guest)
  const queue = new Map([[profile,{pending:true}]])
  for (const patch of [{role:'reader'},{principal_id:'member_two'},{tenant_id:'other'},{shared:false}])
    assert.equal(queue.has(bucketProfile('a/b',{...guest,...patch})),false)
  assert.equal(bucketProfile('a/b',{}),'a/b')
})

import { sameMembership } from '../src/lib/shared-bucket.mjs'
test('loss of the original principal or role invalidates a shared snapshot', () => {
  const guest = {id:'a',shared:true,tenant_id:'t',principal_id:'member_a',role:'writer',state:'active',layout:'flat-v1'}
  assert.equal(sameMembership(guest,{...guest}),true)
  for (const change of [{id:'b'},{principal_id:'member_b'},{role:'reader'},{state:'read_only'},
      {encryption:'e2ee'},{tenant_id:'other'},{shared:false},{layout:'rooted-v1'}])
    assert.equal(sameMembership(guest,{...guest,...change}),false)
  assert.equal(sameMembership(guest,null),false)
})
