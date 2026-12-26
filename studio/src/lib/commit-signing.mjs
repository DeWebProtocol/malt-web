import { kms } from '@dewebprotocol/malt/kms'

// Matches nodeapi.Commit.signingBytes. Signing never includes a mutable ref
// assigned after publication. The selector records the original push intent.
const utf8 = new TextEncoder()
function bytes(...parts) {
  const result = new Uint8Array(parts.reduce((n, part) => n + part.length, 0))
  let offset = 0
  for (const part of parts) {
    result.set(part, offset)
    offset += part.length
  }
  return result
}
function uint32(value) {
  const prefix = new Uint8Array(4)
  new DataView(prefix.buffer).setUint32(0, value)
  return prefix
}
function field(value) {
  const data = value instanceof Uint8Array ? value : utf8.encode(value)
  return bytes(uint32(data.length), data)
}
function signingBytes(c) {
  const parents = c.parents ?? []
  const created = Date.parse(c.created_at)
  if (!Number.isSafeInteger(created) || !Number.isSafeInteger(c.base_revision) || c.base_revision < 0 ||
      !Array.isArray(parents) || !c.author || !c.bucket_id || !c.push_id || !c.root) {
    throw new Error('Invalid signed commit metadata')
  }
  const fields = ['MALT Bucket commit', c.signer, c.format, c.public_key, c.bucket_id, c.author,
    c.credential ?? '', String(created), c.push_id, c.branch ?? '', String(c.base_revision),
    c.merge_policy ?? '', c.root, c.base_root ?? '', c.change_set_cid ?? '', c.message ?? '',
    String(parents.length), ...parents]
  if (fields.some(value => typeof value !== 'string')) throw new Error('Invalid signed commit field')
  return bytes(...fields.map(field))
}
function encode(data) {
  return btoa(String.fromCharCode(...new Uint8Array(data))).replaceAll('+', '-').replaceAll('/', '_').replace(/=+$/, '')
}
function decode(text, size) {
  if (typeof text !== 'string' || text.length !== Math.ceil(size * 4 / 3)) {
    throw new Error('Invalid signing key or signature')
  }
  const data = Uint8Array.from(atob(text.replaceAll('-', '+').replaceAll('_', '/')), ch => ch.charCodeAt(0))
  if (data.length !== size || encode(data) !== text) throw new Error('Invalid signing key or signature')
  return data
}
// Only Ed25519 is supported in SSHSIG. Rebuild the fixed envelope to check
// every identifier, field length, reserved field and the embedded public key.
const sshMagic = utf8.encode('SSHSIG')
const sshAlgorithm = field('ssh-ed25519')
const sshDomain = bytes(field('malt-commit'), field(''), field('sha512'))
const sshKeyPrefix = bytes(sshAlgorithm, uint32(32))
function requirePrefix(value, prefix) {
  if (!prefix.every((byte, i) => value[i] === byte)) throw new Error('Invalid SSH signing key or signature')
  return value.subarray(prefix.length)
}

function publicBytes(format, key) {
  if (format === 'ed25519') return decode(key, 32)
  if (format === 'ssh') return requirePrefix(decode(key, sshKeyPrefix.length + 32), sshKeyPrefix)
  throw new Error('Unsupported commit signature format')
}

export async function signingKeyID(format, key) {
  return 'key_' + encode(await crypto.subtle.digest('SHA-256', publicBytes(format, key)))
}

export async function parseSigningKey(value) {
  const text = value.trim()
  if (text.startsWith('{')) {
    const { id, format, public_key } = JSON.parse(text)
    if (id !== await signingKeyID(format, public_key)) throw new Error('The key fingerprint does not match the public key.')
    return { format, public_key }
  }
  const ssh = /^ssh-ed25519[ \t]+([a-zA-Z0-9+/]{68})(?:[ \t]+[^\r\n]*)?$/.exec(text)
  if (ssh) {
    const public_key = ssh[1].replaceAll('+', '-').replaceAll('/', '_')
    publicBytes('ssh', public_key)
    return { format: 'ssh', public_key }
  }
  const raw = /^ed25519[ \t]+([a-zA-Z0-9_-]{43})$/.exec(text)
  if (!raw) throw new Error('Paste an ssh-ed25519 or ed25519 public key.')
  publicBytes('ed25519', raw[1])
  return { format: 'ed25519', public_key: raw[1] }
}

async function commitID(body, signature) {
  return 'cmt_' + encode(await crypto.subtle.digest('SHA-256', bytes(body, signature)))
}

const localVault = kms.vault()
const standalone = (gateway,principalId) => ({gateway,principalId,tenantId:'standalone',appId:'unixfs'})

// Report only broad browser and OS families. Versions, hostnames and the
// full user-agent string stay on the client.
export function browserDeviceName() {
  const agent = globalThis.navigator?.userAgent || ''
  const browser = /Edg(e|A|iOS)?\//.test(agent) ? 'Edge' : /Firefox|FxiOS/.test(agent) ? 'Firefox'
    : /Chrome|CriOS/.test(agent) ? 'Chrome' : /Safari/.test(agent) ? 'Safari' : 'Browser'
  const os = /Windows/.test(agent) ? 'Windows' : /Android/.test(agent) ? 'Android'
    : /iPhone|iPad|iPod/.test(agent) ? 'iOS' : /Macintosh/.test(agent) ? 'macOS' : /Linux/.test(agent) ? 'Linux' : ''
  return os ? browser + ' on ' + os : browser
}

export function deviceSource(method) {
  switch (method) {
    case 'session': return 'Browser session'
    case 'api_key': return 'API key'
    case 'device': return 'Device login'
    case 'gateway': return 'Gateway'
    default: return ''
  }
}

export async function browserSigningKey(baseURL, author) {
  const {format,public_key} = await localVault.publicKey(standalone(baseURL,author))
  return {format,public_key,name:browserDeviceName()}
}

export async function signPush(baseURL, bucketID, author, request, createdAt, keyPair) {
  if (!keyPair) return localVault.signCommit({...standalone(baseURL, author),bucketId:bucketID},request,createdAt)
  const commit = {
    signer: 'client', format: 'ed25519', public_key: encode(await crypto.subtle.exportKey('raw', keyPair.publicKey)),
    bucket_id: bucketID, author, created_at: new Date(createdAt ?? Date.now()).toISOString(),
    push_id: request.push_id, base_revision: request.base_revision, root: request.candidate_root,
    base_root: request.base_root, parents: request.base_commit ? [request.base_commit] : [],
    branch: request.branch, merge_policy: request.merge_policy, change_set_cid: request.change_set_cid,
    message: request.message
  }
  const body = signingBytes(commit)
  const signature = new Uint8Array(await crypto.subtle.sign('Ed25519', keyPair.privateKey, body))
  return { ...commit, signature: encode(signature), id: await commitID(body, signature) }
}

export async function verifyCommit(commit, mergeKey) {
  const count = commit.parents?.length ?? 0
  const merge = commit.signer === 'gateway' && commit.author === 'gateway' && commit.format === 'ed25519' &&
    commit.public_key === mergeKey && count === 2
  if (!merge && !(commit.signer === 'client' && count <= 1)) throw new Error('Unexpected commit signer')
  const body = signingBytes(commit)
  const publicKey = publicBytes(commit.format, commit.public_key)
  let signed = body, signature, encoded
  if (commit.format === 'ssh') {
    const wireKey = bytes(sshKeyPrefix, publicKey)
    const prefix = bytes(sshMagic, uint32(1), field(wireKey), sshDomain,
      uint32(sshAlgorithm.length + 4 + 64), sshAlgorithm, uint32(64))
    encoded = decode(commit.signature, prefix.length + 64)
    signature = requirePrefix(encoded, prefix)
    signed = bytes(sshMagic, sshDomain, field(new Uint8Array(await crypto.subtle.digest('SHA-512', body))))
  } else {
    signature = encoded = decode(commit.signature, 64)
  }
  const key = await crypto.subtle.importKey('raw', publicKey, 'Ed25519', false, ['verify'])
  if (commit.id !== await commitID(body, encoded) ||
      !await crypto.subtle.verify('Ed25519', key, signature, signed)) throw new Error('Invalid commit ID or signature')
}
