export const ipaWriterPreferenceStorageKey = 'malt.console.ipa-writer-profile/v1'
export const defaultIPAWriterPreference = 'auto'

const preferences = new Set(['auto', 'direct', 'compact', 'fast'])

export function readIPAWriterPreference(storage = globalThis.localStorage) {
  let value = ''
  try {
    value = String(storage?.getItem?.(ipaWriterPreferenceStorageKey) || '').trim()
  } catch {
    return defaultIPAWriterPreference
  }
  return preferences.has(value) ? value : defaultIPAWriterPreference
}
