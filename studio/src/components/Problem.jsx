import React, { useState } from 'react'
import { formatText, messages, useLocale, useText } from '../i18n.js'

// Service and browser diagnostics are not a translation catalog. Keep them as
// inert text, separate from a localized explanation. Do not split user names
// or paths into tokens, and never feed diagnostics into a request or log.
const gatewayProblems = {
  400: 'Check the details and try again.',
  401: 'Check your credentials or sign in again.',
  403: 'This account does not have permission.',
  404: 'This feature or resource is unavailable on this Gateway.',
  409: 'The request conflicts with the current account or Bucket. Refresh before trying again.',
  410: 'This feature or resource is unavailable on this Gateway.',
  413: 'The request was too large. Reduce its size and try again.',
  429: 'Too many requests. Wait before retrying.'
}

export function explainProblem(message, language) {
  const raw = String(message ?? '')
  if (!raw) return { text: '' }
  const text = (key, values) => formatText(language, key, values)
  if (raw.startsWith('版本已更新')) return { text: text('The version changed. Refresh and review the changes.') }
  if (language === 'en') return { text: raw }
  if (Object.hasOwn(messages, raw)) return { text: text(raw) }
  const withdrawn = 'This release was withdrawn. Your data is still available in Files.'
  if (raw === 'Could not open application. '+withdrawn) return { text: text(withdrawn) }
  if (raw === 'choose a Bucket before uploading') return { text: text('Choose a Bucket before uploading.') }
  const extension = 'Open this encrypted Bucket in MALT Extension. Check the extension and its Gateway address.'
  if (raw.startsWith(extension+' ')) return { text:text(extension), detail:raw.slice(extension.length+1) }
  const deletion = /^type (".*") to confirm Bucket deletion$/s.exec(raw)
  if (deletion) return { text: text('type {name} to confirm Bucket deletion', { name: deletion[1] }) }
  const gateway = /^gateway API error \((\d{3})\): ([\s\S]*)$/.exec(raw)
  if (gateway) {
    const [, status, detail] = gateway
    const key = ['credentials are invalid', 'invalid username', 'invalid email', 'invalid password', 'invalid display name'].includes(detail)
      ? detail : gatewayProblems[status] || (Number(status) >= 500
        ? 'Could not confirm the result. Refresh before trying again.'
        : 'The Gateway rejected the request ({status}).')
    return { text: text(key, { status }), detail: raw }
  }
  const category = [
    [/^Capacity saved, but statistics could not be refreshed\./, 'Capacity saved, but statistics could not be refreshed.'],
    [/^The plan was saved, but storage statistics could not be refreshed:/, 'The plan was saved, but storage statistics could not be refreshed.'],
    [/timed out|timeout/i, 'The operation timed out. Check the result before retrying.'],
    [/network|offline|failed to fetch|load failed/i, 'Check your connection. The result is unconfirmed.'],
    [/passkey|webauthn/i, 'Passkey authentication did not finish. Check your device and try again.'],
    [/signing key|signing device|key provider|public key/i, 'Check your signing device and key before retrying.'],
    [/package|manifest|catalog|app release|studio release/i, 'The package is invalid or could not be verified. Check its source and version.'],
    [/account changed|identity changed|session changed|permission denied|access changed/i, 'Access changed. Check the current account and Bucket before retrying.'],
    [/proof|verify|verification|mismatch|invalid .*response|unverified/i, 'Studio could not verify the response. Check the source before continuing.']
  ].find(([match]) => match.test(raw))
  return { text: text(category?.[1] || 'This operation could not be completed.'), detail: raw }
}

export default function Problem({ message }) {
  const t = useText()
  const { text, detail } = explainProblem(message, useLocale())
  const [opened, setOpened] = useState(null)
  if (!detail) return text
  const visible = opened === detail
  return (
    <span className="studio-problem">
      {text}{' '}
      <button type="button" aria-expanded={visible} onClick={() => setOpened(visible ? null : detail)}>
        {t(visible ? 'Hide details' : 'Technical details')}
      </button>
      {visible && <bdi>{detail}</bdi>}
    </span>
  )
}
