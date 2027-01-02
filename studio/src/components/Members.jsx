import { useText } from '../i18n.js'
import React, { useState } from 'react'
import { canDelegate, resource } from '../lib/account-access.mjs'
import { Expiry, useRequest } from './Access.jsx'

function Members({account, bucket, reload}) {
  const tr = useText()
  const {run, busy, message} = useRequest(account, () => {
    setItems(null)
    setConfirm(null)
  })
  const [items, setItems] = useState(null)
  const [confirm, setConfirm] = useState(null)
  const path = bucket ? ['buckets',bucket,'invitations'] : ['profile','invitations']
  async function refresh(request) {
    const {invitations} = await request(path)
    for (const item of invitations) {
      resource(item.id)
      resource(item.bucket_id)
      resource(item.account_id)
      if ((bucket ? item.bucket_id !== bucket : item.account_id !== account || item.status !== 'pending') ||
          !['reader','writer'].includes(item.role) || !['pending','accepted'].includes(item.status))
        throw new Error('Invalid invitation.')
    }
    setItems(invitations)
    setConfirm(null)
  }
  function update(id, method, body) {
    run(async request => {
      const target = id ? [...path,id,...(bucket ? [] : ['accept'])] : path
      await request(target,method,body)
      setItems(null)
      if (!bucket) await reload()
      await refresh(request)
    })
  }
  return <>
    <button type="button" disabled={busy} onClick={() => run(refresh)}>
      {items ? tr('Refresh') : bucket ? tr('Manage access') : tr('Check invitations')}
    </button>
    {message && <p role="alert">{message}</p>}
    {bucket && items && <form onSubmit={event => {
      event.preventDefault()
      const data = new FormData(event.currentTarget)
      update(null,'POST',{account_id:data.get('account').trim(),role:data.get('role')})
    }}>
      <label>{tr('Recipient account ID')}<input name="account" required maxLength={128} placeholder={tr('From their Profile')} /></label>
      <label>{tr('Permission')}<select name="role"><option value="reader">{tr('Read')}</option><option value="writer">{tr('Read and write')}</option></select></label>
      <button type="submit" className="primary" disabled={busy}>{tr('Invite for 7 days')}</button>
    </form>}
    {items?.length === 0 && <p>{bucket ? tr('No invitations or members yet.') : tr('No pending invitations.')}</p>}
    {items?.map(item => {
      const active = item.status === 'accepted'
      const role = item.role === 'reader' ? 'writer' : 'reader'
      return <div key={item.id} className="access-row">
        <span><strong>{bucket ? item.account_id : item.bucket_id}</strong>
          <small>{tr(item.role === 'reader' ? 'Read' : 'Read and write')} · {active ? tr('Member') : <Expiry value={item.expires_at} />}</small>
        </span>
        {confirm?.id === item.id ? <>
          <button type="button" disabled={busy} onClick={() => setConfirm(null)}>{tr('Cancel')}</button>
          <button type="button" disabled={busy} onClick={() => update(item.id,confirm.method,confirm.body)}>{tr(confirm.label)}</button>
        </> : bucket ? <>
          {active && <button type="button" disabled={busy} onClick={() => setConfirm({id:item.id,method:'PATCH',body:{role},label:role === 'reader' ? 'Confirm reader' : 'Confirm writer'})}>{tr(role === 'reader' ? 'Make reader' : 'Make writer')}</button>}
          <button type="button" disabled={busy} onClick={() => setConfirm({id:item.id,method:'DELETE',label:active ? 'Confirm removal' : 'Confirm withdrawal'})}>{active ? tr('Remove') : tr('Withdraw')}</button>
        </> : <button type="button" disabled={busy} onClick={() => update(item.id,'POST',{})}>{tr('Accept')}</button>}
      </div>
    })}
  </>
}

export default function Sharing({account, buckets, reload}) {
  const tr = useText()
  const [bucket,setBucket] = useState('')
  const owned = buckets.filter(canDelegate)
  return <section className="malt-app__passkeys access-panel" aria-label={tr('Sharing')}>
    <h3>{tr('Sharing')}</h3>
    <p>{tr('Share your account ID to receive invitations on this Gateway.')}</p>
    <code>{account}</code>
    <label>{tr('Manage')}<select aria-label={tr('Manage')} value={bucket} onChange={event => setBucket(event.target.value)}>
      <option value="">{tr('Invitations to me')}</option>
      {owned.map(b => <option key={b.id} value={b.id}>{b.name} · {b.id}</option>)}
    </select></label>
    {bucket && <p>{tr('Members can read all files and history. Accepted access continues until you remove it. Writers can also publish changes.')}</p>}
    {(!bucket || owned.some(b => b.id === bucket)) &&
      <Members key={bucket} account={account} bucket={bucket} reload={reload} />}
  </section>
}
