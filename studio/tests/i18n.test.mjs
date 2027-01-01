import { it, expect } from 'vitest'
import { languages, locale, resolveLocale, setLanguage, translate } from '../src/i18n.js'

it('prefers supported explicit choices then the system language, with an English fallback', () => {
  expect(resolveLocale('ja', 'ko-KR')).toBe('ja')
  expect(resolveLocale('', 'ko-KR')).toBe('ko')
  expect(resolveLocale('unsupported', 'zh-Hans')).toBe('zh-CN')
  expect(resolveLocale('', 'es')).toBe('en')
  expect(translate('A missing translation', 'ja')).toBe('A missing translation')
  try {
    for (const language of Object.keys(languages)) {
      setLanguage(language)
      expect(locale()).toBe(language)
      const time = new Date('2026-10-09T12:00:00Z')
      expect(time.toLocaleDateString(locale())).toBe(new Intl.DateTimeFormat(language).format(time))
      for (const key of ['App Store', 'Sign in', 'Stay on main', 'Application access', 'Forget app approvals']) {
        expect(translate(key) === key).toBe(language === 'en')
      }
    }
  } finally {
    setLanguage('')
  }
})
