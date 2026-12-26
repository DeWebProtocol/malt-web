import { afterEach, describe, expect, it, vi } from 'vitest'

import {
  assertionToJSON,
  attestationToJSON,
  creationOptionsFromJSON,
  passkeysAvailable,
  requestOptionsFromJSON
} from '../src/lib/webauthn.mjs'

describe('WebAuthn browser adapter', () => {
  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it('only exposes Passkeys in a secure WebAuthn-capable browser', () => {
    vi.stubGlobal('isSecureContext', true)
    vi.stubGlobal('PublicKeyCredential', class {})
    vi.stubGlobal('navigator', { credentials: {} })
    expect(passkeysAvailable()).toBe(true)

    vi.stubGlobal('isSecureContext', false)
    expect(passkeysAvailable()).toBe(false)
  })

  it('decodes registration options into ArrayBuffers accepted by WebAuthn', () => {
    const options = creationOptionsFromJSON({
      challenge: 'AQID',
      user: { id: '-_8', name: 'alice', displayName: 'Alice' },
      excludeCredentials: [{ type: 'public-key', id: 'BAU' }]
    })

    expect([...options.challenge]).toEqual([1, 2, 3])
    expect([...options.user.id]).toEqual([251, 255])
    expect([...options.excludeCredentials[0].id]).toEqual([4, 5])
  })

  it('decodes discoverable-login options without requiring an allow list', () => {
    const discoverable = requestOptionsFromJSON({ challenge: 'Bgc' })
    expect([...discoverable.challenge]).toEqual([6, 7])
    expect(discoverable.allowCredentials).toBeUndefined()

    const allowList = requestOptionsFromJSON({
      challenge: 'CAk',
      allowCredentials: [{ type: 'public-key', id: 'Cgs' }]
    })
    expect([...allowList.allowCredentials[0].id]).toEqual([10, 11])
  })

  it('serializes attestation and assertion responses as base64url JSON', () => {
    const shared = {
      id: 'credential',
      rawId: Uint8Array.from([251, 255]).buffer,
      type: 'public-key',
      authenticatorAttachment: 'platform',
      getClientExtensionResults: () => ({ credProps: { rk: true } })
    }
    const attestation = attestationToJSON({
      ...shared,
      response: {
        clientDataJSON: Uint8Array.from([1, 2]).buffer,
        attestationObject: Uint8Array.from([3, 4]).buffer,
        getTransports: () => ['internal']
      }
    })
    expect(attestation).toMatchObject({
      rawId: '-_8',
      response: {
        clientDataJSON: 'AQI',
        attestationObject: 'AwQ',
        transports: ['internal']
      }
    })

    const assertion = assertionToJSON({
      ...shared,
      response: {
        clientDataJSON: Uint8Array.from([5]).buffer,
        authenticatorData: Uint8Array.from([6]).buffer,
        signature: Uint8Array.from([7]).buffer,
        userHandle: Uint8Array.from([8]).buffer
      }
    })
    expect(assertion.response).toEqual({
      clientDataJSON: 'BQ',
      authenticatorData: 'Bg',
      signature: 'Bw',
      userHandle: 'CA'
    })
  })
})
