// This credential is local to the operator's trusted Studio profile. It is
// neither a login credential nor the key used to sign a Bucket commit.
import { fromBase64URL, toBase64URL } from '../lib/webauthn.mjs'

const bytes = text => new TextEncoder().encode(text)
const hash = data => crypto.subtle.digest('SHA-256', data)
export async function digest(value) {
  return toBase64URL(await hash(bytes(JSON.stringify(value))))
}
function check(value) {
  if (!value) throw new Error('APPROVAL_REQUIRED')
}
function trustedWindow() {
  check(isSecureContext && window.top === window && document.visibilityState === 'visible' &&
    navigator.userActivation?.isActive && navigator.credentials && globalThis.PublicKeyCredential)
}

function checkClient(credential, action, challenge) {
  check(credential?.type === 'public-key')
  const client = JSON.parse(new TextDecoder().decode(credential.response.clientDataJSON))
  check(client.type === action && client.origin === location.origin && !client.crossOrigin &&
    client.challenge === toBase64URL(challenge))
}

async function checkAuthenticator(buffer) {
  const a = new Uint8Array(buffer)
  const rp = new Uint8Array(await hash(bytes(location.hostname)))
  check(a.length >= 37 && (a[32] & 5) === 5 && rp.every((v,i) => a[i] === v))
}

// WebAuthn ES256 signatures use DER, Web Crypto verifies fixed-width r || s.
function rawSignature(buffer) {
  const data = new Uint8Array(buffer)
  check(data[0] === 48 && data[1] === data.length - 2 && data.length <= 72)
  let offset = 2
  const out = new Uint8Array(64)
  for (const end of [32,64]) {
    check(data[offset++] === 2)
    let size = data[offset++]
    check(size > 0 && size <= 33 && offset + size <= data.length && data[offset] < 128)
    if (data[offset] === 0) {
      check(size > 1 && data[offset+1] >= 128)
      offset++
      size--
    }
    check(size <= 32)
    out.set(data.subarray(offset, offset + size), end - size)
    offset += size
  }
  check(offset === data.length)
  return out
}

export async function enrollApprovalKey(account, signal) {
  trustedWindow()
  const challenge = crypto.getRandomValues(new Uint8Array(32))
  const credential = await navigator.credentials.create({signal, publicKey:{
    challenge, rp:{name:'MALT Studio'},
    user:{id:crypto.getRandomValues(new Uint8Array(32)), name:'Studio · '+account, displayName:'MALT Studio · '+account},
    pubKeyCredParams:[{type:'public-key',alg:-7}], timeout:60000,
    authenticatorSelection:{userVerification:'required',residentKey:'discouraged'},
    attestation:'none'
  }})
  checkClient(credential, 'webauthn.create', challenge)
  const response = credential.response
  await checkAuthenticator(response.getAuthenticatorData())
  check(response.getPublicKeyAlgorithm() === -7 && response.getPublicKey())
  return { id:credential.id, publicKey:toBase64URL(response.getPublicKey()) }
}

export async function authorizeCompletion(key, fingerprint, signal) {
  trustedWindow()
  const challenge = fromBase64URL(fingerprint)
  const credential = await navigator.credentials.get({ signal, publicKey:{
    allowCredentials:[{type:'public-key',id:fromBase64URL(key.id)}],
    userVerification:'required', challenge, timeout:60000
  }})
  checkClient(credential, 'webauthn.get', challenge)
  check(credential.id === key.id)
  const {authenticatorData, clientDataJSON, signature} = credential.response
  await checkAuthenticator(authenticatorData)
  const data = new Uint8Array(authenticatorData.byteLength+32)
  data.set(new Uint8Array(authenticatorData))
  data.set(new Uint8Array(await hash(clientDataJSON)),authenticatorData.byteLength)
  const publicKey = await crypto.subtle.importKey('spki',fromBase64URL(key.publicKey),
    {name:'ECDSA',namedCurve:'P-256'},false,['verify'])
  check(await crypto.subtle.verify({name:'ECDSA',hash:'SHA-256'},publicKey,rawSignature(signature),data))
}
