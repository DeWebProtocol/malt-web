import { kms } from '@dewebprotocol/malt/kms'
import { verifyCommit } from './commit-signing.mjs'

// Without IndexedDB the vault retains one ephemeral key per account for the
// page. Profile and all Bucket connections must see that same key.
const builtinVault = kms.vault()

export function providerKey({gateway,tenantId,principalId}) {
  return 'malt.signer.' + JSON.stringify([kms.canonicalGateway(gateway),tenantId,principalId])
}

export async function launchEncrypted(account,bucketId) {
  const client = kms.connect({ ...account, appId: 'unixfs', kms: kms.extension() })
  try { await client.openEncrypted(bucketId) } finally { client.disconnect() }
}

// The trusted host may supply a transport factory or just the signing functions.
// The Console never gives site scripts a global signing or decryption entry point.
export function createConsoleKMS({account,choice,factory,current,lookup,now = Date.now}) {
  const appId = 'unixfs'
  const scope = Object.freeze({...account, gateway:kms.canonicalGateway(account.gateway), appId})
  function check(id,access) {
    if (!current()) throw new Error('This signing account has changed.')
    if (!id) return
    const b = lookup(id)
    if (!b || b.id !== id || b.encryption || b.tenant_id !== scope.tenantId ||
        !['reader','writer','admin','owner'].includes(b.role) || !['active','read_only'].includes(b.state) ||
        (access === 'write' && (b.role === 'reader' || b.state !== 'active'))) {
      throw new Error('The selected Bucket does not allow this operation.')
    }
  }
  function connect() {
    check()
    let transport
    if (choice === 'extension') transport = kms.extension()
    else {
      if (choice !== 'builtin' && (choice !== 'custom' || !factory)) throw new Error('No matching signing provider.')
      const implementation = choice === 'builtin' ? builtinVault : factory(scope)
      transport = implementation?.request ? implementation : kms.host({
        ...scope, vault:implementation, now,
        authorize(input,access) {
          if (input.tenantId !== scope.tenantId || input.principalId !== scope.principalId) return null
          check(input.bucketId,access)
          return {revision:'unixfs'}
        }
      })
    }
    return kms.connect({ ...scope, kms: transport })
  }

  let session, client, epoch = 0
  let pending = Promise.resolve()
  function disconnect() {
    epoch++
    client?.disconnect()
    session = client = undefined
  }
  function active(id,access,expected) {
    if (epoch !== expected) throw new Error('This Bucket session has closed.')
    check(id,access)
  }
  async function ensure(id,access='read') {
    const expected = epoch
    const operation = pending.then(async () => {
      active(id,access,expected)
      if (session && session.bucketId !== id) throw new Error('Open the selected Bucket again.')
      const connection = client ??= connect()
      if (session && session.expiresAt > now() && (access === 'read' || session.access === 'write')) {
        await session.check(access)
      } else {
        const next = await connection.openBucket(id,{access})
        active(id,access,expected)
        const previous = session
        session = next
        await previous?.close()
      }
      active(id,access,expected)
      return session
    })
    pending = operation.catch(() => {})
    return operation
  }
  return Object.freeze({
    disconnect,ensure,
    async publicKey() {
      const connection = connect()
      try {
        const key = await connection.publicKey()
        check()
        return key
      } finally { connection.disconnect() }
    },
    async sign(gateway,bucket,author,request,createdAt,signal) {
      if (scope.gateway !== kms.canonicalGateway(gateway) || author !== scope.principalId) throw new Error('Signing account mismatch.')
      const policy = request.merge_policy ?? ''
      if (policy !== '' && policy !== 'preserve') throw new Error('Unsupported Bucket merge policy')
      const expected = epoch
      const selected = await ensure(bucket,'write')
      const key = await client.publicKey()
      signal?.throwIfAborted()
      const date = new Date(createdAt ?? now()).toISOString()
      const signed = structuredClone(await selected.signCommit({...request},date))
      if (signed.signer !== 'client' || signed.format !== key.format || signed.public_key !== key.public_key ||
          signed.bucket_id !== bucket || signed.author !== author || signed.created_at !== date ||
          signed.push_id !== request.push_id || signed.root !== request.candidate_root ||
          (signed.base_root ?? '') !== request.base_root || signed.base_revision !== request.base_revision ||
          JSON.stringify(signed.parents ?? []) !== JSON.stringify(request.base_commit ? [request.base_commit] : []) ||
          (signed.message ?? '') !== request.message || signed.branch || signed.credential ||
          (signed.merge_policy ?? '') !== policy || signed.change_set_cid) {
        throw new Error('The signing provider returned a different commit.')
      }
      await verifyCommit(signed)
      active(bucket,'write',expected)
      signal?.throwIfAborted()
      return signed
    }
  })
}
