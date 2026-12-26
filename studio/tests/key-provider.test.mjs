import {it,expect,vi} from 'vitest'
import {createConsoleKMS,providerKey} from '../src/lib/key-provider.mjs'
import { kms as signing } from '@dewebprotocol/malt/kms'
import {verifyCommit} from '../src/lib/commit-signing.mjs'

const account = {gateway:'https://example.org/api',tenantId:'team',principalId:'alice'}
const request = {push_id:'push',base_root:'',base_revision:0,base_commit:'',candidate_root:'bafkqaaa',message:'First'}
const metadata = {id:'docs',tenant_id:'team',role:'writer',state:'active'}
const options = {account,choice:'builtin',current:()=>true,lookup:()=>metadata}
const sign = kms => kms.sign(account.gateway,'docs','alice',request,1777000123456)

it('supports built-in signing without an extension',async () => {
  const kms = createConsoleKMS(options)
  await kms.ensure('docs')
  const signed = await sign(kms)
  await verifyCommit(signed)
  expect(signed.bucket_id).toBe('docs')
  expect((await kms.publicKey()).public_key).toBe(signed.public_key)
  const reopened = createConsoleKMS(options)
  expect((await reopened.publicKey()).public_key).toBe(signed.public_key)
  reopened.disconnect()
  await expect(kms.sign(account.gateway,'docs','bob',request)).rejects.toThrow('account mismatch')
  await expect(kms.ensure('other')).rejects.toThrow()
  kms.disconnect()
})

it('injects scoped signing functions and verifies their output against the caller intent',async () => {
  const vault = signing.vault({indexedDB:null})
  const factory = vi.fn(() => ({
    publicKey:vault.publicKey,
    signCommit:(scope,push,date) => vault.signCommit(scope,{...push,message:'Other'},date)
  }))
  const kms = createConsoleKMS({...options,choice:'custom',factory})
  await expect(sign(kms)).rejects.toThrow('different commit')
  expect(factory).toHaveBeenCalledWith({...account,appId:'unixfs'})
})

it('checks active permissions when upgrading a read session and during an operation',async () => {
  let value = {...metadata,role:'reader'}
  let current = true
  const vault = signing.vault({indexedDB:null})
  const kms = createConsoleKMS({...options,lookup:()=>value,current:()=>current,choice:'custom',factory:()=>({
    publicKey:vault.publicKey, signCommit:async (...args) => {
      current = false
      return vault.signCommit(...args)
    }
  })})
  await kms.ensure('docs')
  await expect(sign(kms)).rejects.toThrow('does not allow')
  value = metadata
  await expect(sign(kms)).rejects.toThrow('changed')
  current = true
  value = {...metadata,encryption:'e2ee'}
  await expect(kms.ensure('docs')).rejects.toThrow('does not allow')
  expect(providerKey(account)).not.toBe(providerKey({...account,tenantId:'other'}))
})

it('never falls back from a missing extension or a rejected grant',async () => {
  await expect(sign(createConsoleKMS({...options,choice:'extension'}))).rejects.toThrow('Extension')
  const provider = {request:vi.fn().mockRejectedValue(new Error('Declined')), disconnect:vi.fn()}
  const client = createConsoleKMS({...options,choice:'custom',factory:()=>provider})
  await expect(sign(client)).rejects.toThrow('Declined')
  expect(provider.request).toHaveBeenCalledTimes(1)
  client.disconnect()
  expect(provider.disconnect).toHaveBeenCalledOnce()
})
