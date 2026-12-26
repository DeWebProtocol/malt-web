export const maltRootWireVersion = 0
export const maltRootPrefix = 0x1
export const maltRootPositional = 0x2
export const maltDerivationDirect = 1
export const maltDerivationSHA256 = 2
export const maltRootBackendKZG = 0x01
export const maltRootBackendIPA = 0x02

// Product routing hints only. Core/WASM verifies the complete Root and proof.
export function maltRootLayoutFromCodec(value) {
  const codec = Number(value)
  if (!Number.isSafeInteger(codec) || codec < 0x300000 || codec > 0x30ffff) return null
  const version = (codec >> 12) & 15, layout = (codec >> 8) & 15, derivationProfile = codec & 255
  if (version !== maltRootWireVersion ||
      (layout !== maltRootPrefix && layout !== maltRootPositional) ||
      (![maltDerivationDirect, maltDerivationSHA256].includes(derivationProfile)) ||
      (layout === maltRootPositional && derivationProfile !== maltDerivationDirect)) return null
  return Object.freeze({ version, layout, derivationProfile })
}

// The derivation profile selects label-to-coordinate conversion. The multicommitment selects the VC profile.
export function maltRootLayoutFromCID(root) {
  if (root?.version !== 1) return null
  const layout = maltRootLayoutFromCodec(root.code)
  if (!layout) return null
  const bytes = root.multihash?.digest
  if (root.multihash?.code !== 0 || !(bytes instanceof Uint8Array) || bytes.length < 2) return null
  const profile = bytes[0]
  const length = profile === 1 ? 48 : profile === 2 ? 32 : 0
  if (!length || bytes[1] !== length || bytes.length !== length + 2) return null
  return Object.freeze({ ...layout, profile, backend: profile === 1 ? maltRootBackendKZG : maltRootBackendIPA })
}
