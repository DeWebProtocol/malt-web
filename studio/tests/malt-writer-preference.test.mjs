import { describe, expect, it, vi } from 'vitest'

import {
  defaultIPAWriterPreference,
  ipaWriterPreferenceStorageKey,
  readIPAWriterPreference
} from '../src/lib/malt-writer-preference.mjs'

describe('Gateway IPA writer preference', () => {
  it.each(['auto', 'direct', 'compact', 'fast'])('accepts %s', (preference) => {
    const storage = { getItem: vi.fn(() => ` ${preference} `) }

    expect(readIPAWriterPreference(storage)).toBe(preference)
    expect(storage.getItem).toHaveBeenCalledWith(ipaWriterPreferenceStorageKey)
  })

  it.each([null, '', 'kzg', 'FAST'])('uses the default for %j', (value) => {
    expect(readIPAWriterPreference({ getItem: () => value })).toBe(defaultIPAWriterPreference)
  })

  it('uses the default when browser storage is unavailable', () => {
    expect(readIPAWriterPreference(null)).toBe(defaultIPAWriterPreference)
    expect(
      readIPAWriterPreference({
        getItem() {
          throw new Error('storage denied')
        }
      })
    ).toBe(defaultIPAWriterPreference)
  })
})
