import {
  beginPasskeyLogin,
  beginPasskeyRegistration,
  finishPasskeyLogin,
  finishPasskeyRegistration
} from './malt-client.mjs'

export function passkeysAvailable() {
  return Boolean(
    globalThis.isSecureContext &&
      globalThis.PublicKeyCredential &&
      globalThis.navigator?.credentials
  )
}

export async function loginWithPasskey({ baseURL, signal }) {
  requirePasskeys()
  const options = await beginPasskeyLogin({ baseURL, signal })
  const credential = await navigator.credentials.get({
    publicKey: requestOptionsFromJSON(options.publicKey),
    signal
  })
  if (!credential) throw new Error('Passkey sign-in was cancelled')
  return finishPasskeyLogin({
    baseURL,
    ceremonyID: options.ceremonyID,
    credential: assertionToJSON(credential),
    signal
  })
}

export async function createPasskey({ baseURL, expectedAccount, name, signal }) {
  requirePasskeys()
  const options = await beginPasskeyRegistration({ baseURL, expectedAccount, signal })
  const credential = await navigator.credentials.create({
    publicKey: creationOptionsFromJSON(options.publicKey),
    signal
  })
  if (!credential) throw new Error('Passkey creation was cancelled')
  return finishPasskeyRegistration({
    baseURL,
    expectedAccount,
    ceremonyID: options.ceremonyID,
    name,
    credential: attestationToJSON(credential),
    signal
  })
}

export function creationOptionsFromJSON(value) {
  const options = structuredClone(value)
  options.challenge = fromBase64URL(options.challenge)
  options.user.id = fromBase64URL(options.user.id)
  if (Array.isArray(options.excludeCredentials)) {
    options.excludeCredentials = options.excludeCredentials.map((item) => ({
      ...item,
      id: fromBase64URL(item.id)
    }))
  }
  return options
}

export function requestOptionsFromJSON(value) {
  const options = structuredClone(value)
  options.challenge = fromBase64URL(options.challenge)
  if (Array.isArray(options.allowCredentials)) {
    options.allowCredentials = options.allowCredentials.map((item) => ({
      ...item,
      id: fromBase64URL(item.id)
    }))
  }
  return options
}

export function attestationToJSON(credential) {
  return {
    id: credential.id,
    rawId: toBase64URL(credential.rawId),
    type: credential.type,
    authenticatorAttachment: credential.authenticatorAttachment ?? null,
    clientExtensionResults: credential.getClientExtensionResults(),
    response: {
      clientDataJSON: toBase64URL(credential.response.clientDataJSON),
      attestationObject: toBase64URL(credential.response.attestationObject),
      transports:
        typeof credential.response.getTransports === 'function'
          ? credential.response.getTransports()
          : []
    }
  }
}

export function assertionToJSON(credential) {
  return {
    id: credential.id,
    rawId: toBase64URL(credential.rawId),
    type: credential.type,
    authenticatorAttachment: credential.authenticatorAttachment ?? null,
    clientExtensionResults: credential.getClientExtensionResults(),
    response: {
      clientDataJSON: toBase64URL(credential.response.clientDataJSON),
      authenticatorData: toBase64URL(credential.response.authenticatorData),
      signature: toBase64URL(credential.response.signature),
      userHandle: credential.response.userHandle
        ? toBase64URL(credential.response.userHandle)
        : null
    }
  }
}

function requirePasskeys() {
  if (!passkeysAvailable()) {
    throw new Error('Passkeys require a secure browser and WebAuthn support')
  }
}

export function fromBase64URL(value) {
  const normalized = String(value || '').replace(/-/g, '+').replace(/_/g, '/')
  const padded = normalized.padEnd(Math.ceil(normalized.length / 4) * 4, '=')
  const decoded = atob(padded)
  return Uint8Array.from(decoded, (character) => character.charCodeAt(0))
}

export function toBase64URL(value) {
  const bytes = new Uint8Array(value)
  let binary = ''
  for (const byte of bytes) binary += String.fromCharCode(byte)
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '')
}
