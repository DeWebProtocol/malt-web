import React from 'react'
import { languages, setLanguage, usePreference, useText } from '../i18n.js'

export default function Language() {
  const t = useText()
  const selection = usePreference()
  return (
    <label className="studio-language">
      {t('Language')}
      <select value={selection} onChange={event => setLanguage(event.currentTarget.value)}>
        <option value="">{t('System')}</option>
        {Object.entries(languages).map(([value, label]) => (
          <option key={value} value={value} lang={value}>{label}</option>
        ))}
      </select>
    </label>
  )
}
