import assert from 'node:assert/strict'
import { test, vi } from 'vitest'
import { accountRequest, readerFile, canDelegate } from '../src/lib/account-access.mjs'

test('restrict read credentials to a named active owned Bucket', () => {
  const b = {state:'active',role:'owner'}
  assert.ok(canDelegate(b))
  for (const patch of [{state:'archived'},{role:'reader'},{shared:true},{encryption:'e2ee'}])
    assert.ok(!canDelegate({...b,...patch}))
  const grant = {credential:{id:'demo',bucket_id:'a',role:'reader'},token:'maltro.demo.secret'}
  assert.deepEqual(JSON.parse(readerFile(grant,'a','https://example.org/api')),
    {gateway:'https://example.org/api',bucket_id:'a',token:grant.token})
  assert.throws(()=>readerFile(grant,'b',''))
  assert.throws(()=>readerFile({...grant,token:'maltro.other.secret'},'a',''))
})

test('reject ambiguous routing and suppress server-provided secrets', async () => {
  vi.spyOn(globalThis, 'fetch').mockImplementation(async (path, options) => {
    assert.equal(path, '/api/v1/profile/access-tokens/demo')
    assert.equal(options.redirect, 'error')
    assert.equal(options.credentials, 'same-origin')
    assert.equal(options.cache, 'no-store')
    return new Response('secret', {status:403})
  })
  await assert.rejects(accountRequest(['profile','..']), /Invalid resource/)
  await assert.rejects(accountRequest(['profile','access-tokens','demo'], undefined,'DELETE'),
    error => error.status === 403 && !String(error).includes('secret'))
})

import { validName } from '../src/lib/account-access.mjs'
test('names are local pairs and never URL paths', () => {
  for (const value of ['x/y','team-4/'+'a'.repeat(63)]) assert.ok(validName(value))
  for (const value of ['X/y','team/-x','x/abc-', 'x/..','x//y','x/%2e','x/'+'a'.repeat(64)]) assert.ok(!validName(value))
})
