import React from 'react'
import { useLocale } from '../i18n.js'

export default function AccountTime({ value }) {
  const language = useLocale()
  const time = new Date(value)
  if (!value || !Number.isFinite(+time)) return '—'
  return (
    <time dateTime={time.toISOString()}>
      {time.toLocaleString(language, { dateStyle: 'medium', timeStyle: 'short' })}
    </time>
  )
}
