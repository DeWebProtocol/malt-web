import assert from 'node:assert/strict'
import { test } from 'node:test'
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
