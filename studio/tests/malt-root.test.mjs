import { describe, expect, it } from 'vitest'
import { CID } from 'multiformats/cid'
import { maltRootLayoutFromCodec, maltRootLayoutFromCID } from '../src/lib/malt-root.mjs'
import { typedRoot } from './helpers/authentication.mjs'

describe('current self-describing Root routing', () => {
  it('selects the VC independently of coordinate derivation', () => {
    for (const derivationProfile of [1, 2]) for (const profile of [1, 2]) {
      expect(maltRootLayoutFromCID(CID.parse(typedRoot(derivationProfile, profile)))).toEqual({
        version: 0, layout: 1, derivationProfile, profile, backend: profile
      })
    }
    expect(maltRootLayoutFromCID(CID.parse(typedRoot(1, 1, 0, 2)))?.layout).toBe(2)
  })
  it.each([0x301101, 0x300301, 0x300100, 0x300180, 0x300202, 0x310001])(
    'rejects invalid codec %s', (codec) => expect(maltRootLayoutFromCodec(codec)).toBeNull()
  )
  it('rejects unknown VC profiles, commitment sizes and nonidentity hashes', () => {
    const parsed = CID.parse(typedRoot())
    const root = { version: 1, code: parsed.code, multihash: { ...parsed.multihash, digest: parsed.multihash.digest.slice() } }
    root.multihash.digest[0] = 3
    expect(maltRootLayoutFromCID(root)).toBeNull()
    root.multihash.digest[0] = 2
    expect(maltRootLayoutFromCID(root)).toBeNull()
    root.multihash = { ...parsed.multihash, code: 0x12 }
    expect(maltRootLayoutFromCID(root)).toBeNull()
    expect(maltRootLayoutFromCID({ ...root, version: 0 })).toBeNull()
  })
})
