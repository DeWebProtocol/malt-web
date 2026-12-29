// @vitest-environment node
import { afterEach, expect, it, vi } from 'vitest'
import { createBranchCommitReader, fetchBranchCommit, prefetchBucketSigning, pushBucketRoot } from '../src/lib/malt-client.mjs'
import { browserDeviceName, browserSigningKey, parseSigningKey, signPush, signingKeyID, verifyCommit } from '../src/lib/commit-signing.mjs'

it('matches the Go Ed25519 vector, including non-ASCII text, and rejects altered fields', async () => {
  const seed = Buffer.from('302e020100300506032b657004220420' + '00'.repeat(32), 'hex')
  const privateKey = await crypto.subtle.importKey('pkcs8', seed, 'Ed25519', true, ['sign'])
  const { x } = await crypto.subtle.exportKey('jwk', privateKey)
  const publicKey = await crypto.subtle.importKey('raw', Buffer.from(x, 'base64url'), 'Ed25519', true, ['verify'])
  const request = { push_id: 'put', base_revision: 0, candidate_root: 'bafkqaaa', message: '文件 <&>' }
  const commit = await signPush('https://example.org', 'bk', 'alice', request, 1777000123456, { privateKey, publicKey })
  expect(commit.id).toBe('cmt_r7T0DCYY-tZ70PvC6n_ZX-KRJ3g2_MyKPukCUyH84uQ')
  await verifyCommit(commit)
  for (const patch of [{ format: undefined }, { format: 'ssh' }, { author: 'bob' }, { push_id: ['put'] }, { root: 'other' }, { signature: '' }, { parents: ['parent'] }, { id: 'wrong' }]) {
    await expect(verifyCommit({ ...commit, ...patch })).rejects.toThrow()
  }
})

const ssh = {
  signer: 'client', format: 'ssh', bucket_id: 'bk', author: 'alice', push_id: 'put',
  created_at: new Date(1777000123456).toISOString(), base_revision: 0,
  root: 'bafkqaaa', message: '文件 <&>',
  public_key: 'AAAAC3NzaC1lZDI1NTE5AAAAIDtqJ7zOtqQtYqOo0CpvDXNlMhV3HeJDpjrASKGLWdop',
  signature: 'U1NIU0lHAAAAAQAAADMAAAALc3NoLWVkMjU1MTkAAAAgO2onvM62pC1io6jQKm8Nc2UyFXcd4kOmOsBIoYtZ2ikAAAALbWFsdC1jb21taXQAAAAAAAAABnNoYTUxMgAAAFMAAAALc3NoLWVkMjU1MTkAAABA9BCq9V0h8ETx78lSsem2ul-n9CEMhuf8ugzTnUe6asYjTOTlYzCUJ8FcvQMLCzWAg7V1Pi5mk8jvEtOfd1VCCQ',
  id: 'cmt_6-hw3ivIqmFkSyymX8tX-ewpb9-bOsGA63G_1Bpaf8I'
}
const rawKey = 'O2onvM62pC1io6jQKm8Nc2UyFXcd4kOmOsBIoYtZ2ik'

it('verifies the Go SSHSIG vector and checks its envelope, domain, key and role', async () => {
  await verifyCommit(ssh)
  for (const offset of [0, 9, 44, 65, 77, 84, 109, 157]) {
    const altered = Buffer.from(ssh.signature, 'base64url')
    altered[offset] ^= 1
    await expect(verifyCommit({ ...ssh, signature: altered.toString('base64url') })).rejects.toThrow()
  }
  await expect(verifyCommit({ ...ssh, format: 'unknown' })).rejects.toThrow('Unsupported')
  await expect(verifyCommit({ ...ssh, author: 'gateway', signer: 'gateway', parents: ['a', 'b'] }, ssh.public_key)).rejects.toThrow('Unexpected')
  await expect(verifyCommit({ ...ssh, message: 'tampered' })).rejects.toThrow('Invalid')
})

it('recognizes the same Ed25519 device in SSH and raw encodings', async () => {
  const expected = 'key_E545QOZLVJFyIIjZoNdBYo_IJuCUddNBp4Cs3jxLgHA'
  const wire = Buffer.from(ssh.public_key, 'base64url').toString('base64')
  expect(await parseSigningKey('ssh-ed25519 ' + wire + ' work laptop')).toEqual({ format: 'ssh', public_key: ssh.public_key })
  expect(await parseSigningKey('ed25519 ' + rawKey)).toEqual({ format: 'ed25519', public_key: rawKey })
  const cli = { id: expected, format: 'ssh', public_key: ssh.public_key, openssh: 'ssh-ed25519 ' + wire }
  await expect(parseSigningKey(JSON.stringify(cli))).resolves.toEqual({ format: 'ssh', public_key: ssh.public_key })
  await expect(parseSigningKey(JSON.stringify({ ...cli, id: 'wrong' }))).rejects.toThrow('fingerprint')
  for (const input of ['---- BEGIN PRIVATE KEY ----', 'ssh-ed25519 ' + rawKey, 'ssh-rsa ' + wire,
    'ssh-ed25519 ' + 'A'.repeat(68), 'ed25519 ' + rawKey + '=']) await expect(parseSigningKey(input)).rejects.toThrow()
  await expect(signingKeyID('ed25519', rawKey)).resolves.toBe(expected)
  await expect(signingKeyID(ssh.format, ssh.public_key)).resolves.toBe(expected)
})

it('shares only the public half of the active signing key with the profile', async () => {
  const key = await browserSigningKey('https://example.org', 'alice')
  const signed = await signPush('https://example.org', 'bk', 'alice', { push_id: 'p', base_revision: 0, candidate_root: 'bafkqaaa' })
  expect(key).toEqual({ name: browserDeviceName(), public_key: signed.public_key, format: 'ed25519' })
  expect((await browserSigningKey('https://example.org', 'bob')).public_key).not.toBe(signed.public_key)
})

afterEach(() => vi.unstubAllGlobals())

const access = { baseURL: 'https://example.org/api', bucketID: 'bk' }
const json = value => new Response(JSON.stringify(value))

function fastForward(body) {
  const { signed_commit: commit } = JSON.parse(body)
  const head = { bucket_id: 'bk', name: 'main', state: 'open', kind: 'main', root: commit.root, revision: 1, commit_id: commit.id }
  return new Response(JSON.stringify({ status: 'fast_forward', commit, candidate: commit, head }), { status: 201 })
}

it('only reuses the completed signing lookup for a single matching push', async () => {
  const controller = new AbortController()
  vi.stubGlobal('fetch', vi.fn(async (input, options) =>
    new URL(input).pathname.endsWith('/signing-info')
      ? json({ author: 'alice', merge_key: 'merge' }) : fastForward(options.body)))
  const takeSigningInfo = prefetchBucketSigning(access, controller.signal)
  await new Promise(resolve => setTimeout(resolve, 0))
  const request = { ...access, takeSigningInfo, kms: { sign: signPush }, candidateRoot: ssh.root, baseRevision: 0 }
  await pushBucketRoot({ ...request, pushID: 'first' })
  expect(fetch).toHaveBeenCalledTimes(2)
  await pushBucketRoot({ ...request, pushID: 'second' })
  expect(fetch).toHaveBeenCalledTimes(4)
  for (const change of [{ apiKey: 'other' }, { bucketID: 'other' }, { baseURL: 'https://other.test' }]) {
    const take = prefetchBucketSigning(access, controller.signal)
    await new Promise(resolve => setTimeout(resolve, 0))
    expect(take({ ...access, ...change })).toBeUndefined()
    expect(take(access)).toBeUndefined()
  }
})

it('reuses the signed Push without prompting the KMS again after a lost response', async () => {
  const kms = { sign: vi.fn(signPush) }
  const pushes = []
  vi.stubGlobal('fetch', vi.fn(async (input, options) => {
    const path = new URL(input).pathname
    if (path.endsWith('/signing-info')) return json({ author: 'alice', merge_key: 'merge' })
    if (!path.endsWith('/push')) throw new Error('Unexpected request')
    pushes.push(options.body)
    const response = fastForward(options.body)
    if (pushes.length === 1) throw new TypeError('Failed to fetch')
    return response
  }))
  const result = await pushBucketRoot({ ...access, kms, pushID: 'publish', candidateRoot: ssh.root, baseRevision: 0 })
  expect(kms.sign).toHaveBeenCalledOnce()
  expect(pushes).toHaveLength(2)
  expect(pushes[1]).toBe(pushes[0])
  expect(result.commit).toEqual(JSON.parse(pushes[0]).signed_commit)
})

it('starts signing info before the selected commit download completes', async () => {
  const response = Promise.withResolvers()
  vi.stubGlobal('fetch', vi.fn(async input => new URL(input).pathname.endsWith('/signing-info')
    ? json({ author: 'alice', merge_key: 'merge' }) : response.promise))
  const read = fetchBranchCommit(access, { commit_id: ssh.id, root: ssh.root })
  expect(fetch).toHaveBeenCalledTimes(2)
  response.resolve(json(ssh))
  await expect(read).resolves.toMatchObject(ssh)
})

it('compares the Gateway device fingerprint with the public key on the signed branch commit', async () => {
  const branch = { commit_id: ssh.id, root: ssh.root }
  const record = { ...ssh, signing_device: { method: 'api_key', key_id: await signingKeyID(ssh.format, ssh.public_key) } }
  vi.stubGlobal('fetch', vi.fn(async input => new URL(input).pathname.endsWith('/signing-info')
    ? json({ author: 'alice', merge_key: 'merge' }) : json(record)))
  const read = createBranchCommitReader(access)
  await expect(read(branch)).resolves.toMatchObject(record)
  record.signing_device.key_id = 'wrong'
  await expect(read(branch)).rejects.toThrow('Signing device does not match')
  expect(fetch.mock.calls.filter(([url]) => String(url).endsWith('/signing-info'))).toHaveLength(1)
  await expect(fetchBranchCommit(access, branch)).rejects.toThrow('Signing device does not match')
})

it('keeps the original signed bytes for a manual retry and rejects a different author or request', async () => {
  const retryState = {}, pushes = []
  let author = 'alice'
  vi.stubGlobal('fetch', vi.fn(async (input, options) => {
    if (new URL(input).pathname.endsWith('/signing-info')) return json({ author, merge_key: 'merge' })
    pushes.push(options.body)
    if (pushes.length === 1) throw new Error('lost response')
    return fastForward(options.body)
  }))
  const request = { ...access, retryState, pushID: 'retry', candidateRoot: ssh.root, baseRevision: 0 }
  await expect(pushBucketRoot(request)).rejects.toThrow('lost response')
  const kms = { sign: vi.fn() }
  await expect(pushBucketRoot({ ...request, kms, message: 'changed' })).rejects.toThrow('different Bucket push')
  author = 'bob'
  await expect(pushBucketRoot({ ...request, kms })).rejects.toThrow('different Bucket push')
  author = 'alice'
  await expect(pushBucketRoot({ ...request, kms })).resolves.toMatchObject({ status: 'fast_forward' })
  expect(kms.sign).not.toHaveBeenCalled()
  expect(pushes).toHaveLength(2)
  expect(pushes[1]).toBe(pushes[0])
})

it.each(['session', 'api_key'])('attaches device metadata without requiring registration for %s', async method => {
  const requests = []
  vi.stubGlobal('navigator', { userAgent: 'Mozilla/5.0 (Windows NT 10.0; Win64) Chrome/123.22.0' })
  vi.stubGlobal('fetch', vi.fn(async (input, options) => {
    const path = new URL(input).pathname
    requests.push({ path, options })
    if (path.endsWith('/signing-info')) return json({ author: 'alice', merge_key: 'merge', method })
    if (path.endsWith('/push')) return fastForward(options.body)
    throw new Error('Unexpected registration request')
  }))
  const result = await pushBucketRoot({ ...access, apiKey: method === 'api_key' ? 'api' : '',
    pushID: 'publish', candidateRoot: ssh.root, baseRevision: 0 })
  expect(result.commit.format).toBe('ed25519')
  expect(requests.map(item => item.path)).toEqual(['/api/v1/buckets/bk/signing-info', '/api/v1/buckets/bk/push'])
  expect(requests[1].options.headers['X-Malt-Device-Name']).toBe('Chrome on Windows')
})
