import React, { useState } from 'react'
import { useRequest } from './Access.jsx'

export default function BucketPreferences({account, bucket}) {
  const {run, busy, message} = useRequest(account)
  const [settings,setSettings] = useState(null)
  const path = ['buckets',bucket,'preferences']
  function load(method, body) {
    run(async request => {
      const result = await request(path, method, body)
      if (result?.bucket_id !== bucket || !Number.isSafeInteger(result.revision) ||
          !['latest','full'].includes(result.history) || typeof result.name !== 'string')
        throw new Error('Invalid preferences.')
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
      load('PATCH',{revision:settings.revision, history:form.get('history')})
    }}>
      <label>Show by default<select name="history" defaultValue={settings.history}>
        <option value="full">Full history</option><option value="latest">Latest version</option>
      </select></label>
      <button type="submit" disabled={busy}>Save preferences</button>
      <small>Latest hides older commits by default. History, conflicts and storage usage are unchanged.</small>
    </form>}
  </section>
}
