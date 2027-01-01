import React, { useState } from 'react'
import { validName } from '../lib/account-access.mjs'
import { useRequest } from './Access.jsx'

export default function ResolveBucket({account, buckets, open, disabled}) {
  const [name, setName] = useState('')
  const [result, setResult] = useState('')
  const [missing, setMissing] = useState(false)
  const {run, busy, message} = useRequest(account)
  const bucket = buckets.find(b => b.id === result && !b.encryption && b.state !== 'archived')
  return <details className="access-panel">
    <summary>Find a Bucket by name</summary>
    <form onSubmit={event => {
      event.preventDefault()
      if (!validName(name) || busy) return
      setResult('')
      setMissing(false)
      run(async request => {
        const pref = await request(['names',...name.split('/')])
        if (pref?.name !== name || !buckets.some(b => b.id === pref.bucket_id && !b.encryption && b.state !== 'archived'))
          return setMissing(true)
        setResult(pref.bucket_id)
      })
    }}>
      <label>Gateway name<input value={name} disabled={busy} maxLength={127} placeholder="team/reports"
        onChange={event => { setName(event.target.value); setResult(''); setMissing(false) }} /></label>
      <button type="submit" disabled={disabled || busy || !validName(name)}>Resolve</button>
    </form>
    {message && <p role="alert">{message}</p>}
    {missing && <p role="status">No matching accessible Bucket. Refresh the list and check the name.</p>}
    {bucket && <div className="access-row">
      <span>Check this ID before opening {bucket.name}<small>{bucket.id}</small></span>
      <button type="button" disabled={disabled || busy} onClick={() => open(bucket)}>Open Bucket</button>
    </div>}
  </details>
}
