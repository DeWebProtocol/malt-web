import { it, expect } from 'vitest'
import { languages, locale, resolveLocale, setLanguage, translate } from '../src/i18n.js'
import { migrationConfirmation, previewConfirmation } from '../src/apps/confirmations.js'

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

it.each([
  ['en', 'Closing the preview', 'Write', 'Delete', 'Older releases'],
  ['zh-CN', '关闭预览也无法撤销', '写入', '删除', '旧版本'],
  ['ja', 'プレビューを閉じても', '書き込み', '削除', '旧版'],
  ['ko', '미리보기를 닫아도', '저장', '삭제', '이전 버전']
])('localizes preview and migration permission prompts in %s', (language, warning, write, remove, risk) => {
  const preview = previewConfirmation('Inbox', language)
  expect(preview).toContain('Inbox')
  expect(preview).toContain(warning)
  const prompt = migrationConfirmation({
    manifest: { name: 'Tally', version: '1.0.2' },
    root: 'bucket-root',
    files: [{ file: { size: 41 } }, { file: { size: 52 } }],
    deletions: ['old.json'],
    changes: [{ path: 'count.json' }, { path: 'old.json', delete: true }]
  }, language)
  expect(prompt).toContain('Tally 1.0.2')
  expect(prompt).toContain('bucket-root')
  expect(prompt).toContain(write + ' count.json')
  expect(prompt).toContain(remove + ' old.json')
  expect(prompt).toContain(risk)
  for (const [key, count] of [['Records written', 1], ['Records deleted', 1], ['Upload bytes including the binding', 93]]) {
    const label = translate(key, language)
    expect(label === key).toBe(language === 'en')
    expect(prompt).toContain(label + ' ' + count)
  }
})
