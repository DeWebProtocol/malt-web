import React, { useState } from 'react'
import { validName } from '../lib/account-access.mjs'
import { useRequest } from './Access.jsx'

export default function BucketPreferences({account, bucket}) {
  const {run, busy, message} = useRequest(account)
  const [confirmName,setConfirmName] = useState(null)
  const [settings,setSettings] = useState(null)
  const path = ['buckets',bucket,'preferences']
  function load(method, body) {
    run(async request => {
      const result = await request(path, method, body)
      if (result?.bucket_id !== bucket || !Number.isSafeInteger(result.revision) ||
          !['latest','full'].includes(result.history) || typeof result.name !== 'string')
        throw new Error('Invalid preferences.')
      setConfirmName(null)
      setSettings(result)
    }, method === 'PATCH')
  }
  return <section className="access-panel">
    <header>
      <strong>Version history</strong>
      <button type="button" disabled={busy} onClick={() => load('GET')}>{settings ? 'Refresh' : 'Preferences'}</button>
    </header>
    {message && <p role="alert">{message}</p>}
    {settings && <form key={settings.revision} onSubmit={event => {
      event.preventDefault()
      const form = new FormData(event.currentTarget)
      const name = form.get('name').trim()
      if (name && !validName(name)) return
      if (name !== settings.name && confirmName !== name) return setConfirmName(name)
      load('PATCH',{revision:settings.revision, history:form.get('history'), name})
    }}>
      <label>Show by default<select name="history" defaultValue={settings.history}>
        <option value="full">Full history</option><option value="latest">Latest version</option>
      </select></label>
      <label>Gateway name<input name="name" placeholder="team/reports" defaultValue={settings.name}
        maxLength={127} onChange={event => {
          setConfirmName(null)
          const value = event.currentTarget.value.trim()
          event.currentTarget.setCustomValidity(!value || validName(value) ? '' : 'Use handle/slug with lowercase letters, digits and interior hyphens.')
        }} /></label>
      {confirmName !== null && <p role="status">A new handle belongs to your tenant. Retiring a name permanently prevents reuse. Confirm this change for {bucket}.</p>}
      <button type="submit" disabled={busy}>{confirmName !== null ? 'Confirm change' : 'Save preferences'}</button>
      <small>Latest hides older commits by default. History, conflicts and storage usage are unchanged.</small>
    </form>}
  </section>
}
