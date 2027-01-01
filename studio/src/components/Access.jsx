import { useLocale, useText } from '../i18n.js'
import React, { useEffect, useRef, useState } from 'react'
import { accountRequest, canDelegate, readerFile, resource } from '../lib/account-access.mjs'
import './Access.css'

export function Expiry({value}) {
  const locale = useLocale()
  const tr = useText()
  const time = new Date(value)
  if (!Number.isFinite(+time)) return null
  return <time dateTime={time.toISOString()}>{tr('Expires')} {new Intl.DateTimeFormat(locale, {
    dateStyle:'medium',timeStyle:'short'
  }).format(time)}</time>
}

export function useRequest(account, reset) {
  const tr = useText()
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState('')
  const pending = useRef(null)
  useEffect(() => () => {
    pending.current?.abort()
    pending.current = null
  }, [account])
  async function run(action) {
    if (pending.current) return
    const controller = pending.current = new AbortController()
    const signal = AbortSignal.any([controller.signal, AbortSignal.timeout(20000)])
    setMessage('')
    setBusy(true)
    try {
      const check = async () => {
        if (!account || (await accountRequest(['profile'], signal))?.user?.id !== account)
          throw Object.assign(new Error('Session changed'), {status:401})
        signal.throwIfAborted()
      }
      await check()
      await action(async (path, method, body) => {
        const data = await accountRequest(path, signal, method, body)
        // A different tab can change cookies while this request is in flight.
        await check()
        return data
      })
    } catch (error) {
      if (controller.signal.aborted) return
      if (error.status === 401) reset?.()
      setMessage(({
        401:'Your session changed. Sign in again.',
        403:'This account does not have permission.',
        404:'This feature or resource is unavailable on this Gateway.',
        409:'The request conflicts with the current account or Bucket. Refresh before trying again.',
        400:'Check the details and try again.'
      })[error.status] || 'Could not confirm the result. Refresh before trying again.')
    } finally {
      if (pending.current === controller) {
        setBusy(false)
        pending.current = null
      }
    }
  }
  return {run, busy, message:message && tr(message)}
}

function download(file) {
  const url = URL.createObjectURL(new Blob([file], {type:'application/json'}))
  const link = document.createElement('a')
  link.href = url
  link.download = 'malt-reader.json'
  link.click()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}

const tokens = ['profile','access-tokens']
export function AccessTokens({account, buckets}) {
  const tr = useText()
  const [items, setItems] = useState(null)
  const [file, setFile] = useState('')
  const [confirm, setConfirm] = useState('')
  const {run, busy, message} = useRequest(account, () => {
    setItems(null)
    setFile('')
    setConfirm('')
  })
  const owners = buckets.filter(canDelegate)
  async function refresh(request) {
    const {tokens:list} = await request(tokens)
    setItems(list.map(t => ({id:resource(t.id), name:String(t.name), bucket:resource(t.bucket_id), expires:String(t.expires_at)})))
  }
  function issue(event) {
    event.preventDefault()
    const form = new FormData(event.currentTarget)
    const bucket = resource(form.get('bucket'))
    run(async request => {
      const value = await request(tokens, 'POST', {
        name:form.get('label').trim(), bucket_id:bucket, ttl_seconds:Number(form.get('ttl'))
      })
      setFile(readerFile(value, bucket, new URL('/api', location.origin).href))
      await refresh(request)
    })
  }
  return <section className="malt-app__passkeys access-panel" aria-label="Read access">
    <header><h3>{tr('Read access')}</h3>
      <button type="button" disabled={busy} onClick={() => run(refresh)}>{items ? tr('Refresh') : tr('Manage tokens')}</button>
    </header>
    <p>{tr('Give a tool read access to one Bucket, including its history. Revoking a token stops future requests. Copies already downloaded stay with the reader.')}</p>
    {message && <p role="alert">{message}</p>}
    {file && <div className="access-notice">
      <strong>{tr('Save this credential now')}</strong>
      <p>{tr('The file contains a secret. Keep it private and move it out of Downloads. It cannot be shown again.')}</p>
      <button type="button" className="primary" disabled={busy} onClick={() => run(() => download(file))}>{tr('Download JSON')}</button>
      <button type="button" onClick={() => setFile('')}>{tr('Dismiss')}</button>
    </div>}
    {items && !file && (owners.length ? <form onSubmit={issue}>
      <label>Bucket<select name="bucket" required>{owners.map(b => <option key={b.id} value={b.id}>{b.name} · {b.id}</option>)}</select></label>
      <label>{tr('Label')}<input required name="label" maxLength={80} placeholder={tr('Weekly status report')} /></label>
      <label>{tr('Expires in')}<select name="ttl">
        <option value="3600">{tr('1 hour')}</option><option value="86400">{tr('1 day')}</option><option value="604800">{tr('7 days')}</option>
      </select></label>
      <button type="submit" className="primary" disabled={busy}>{tr('Create read token')}</button>
    </form> : <p>{tr('Create an unencrypted Bucket you own to issue tokens.')}</p>)}
    {items?.length === 0 && <p>{tr('No active tokens.')}</p>}
    {items?.map(t => <div className="access-row" key={t.id}>
      <span><strong>{t.name}</strong><small>{t.bucket} · <Expiry value={t.expires} /></small></span>
      {confirm === t.id && <button type="button" onClick={() => setConfirm('')}>{tr('Cancel')}</button>}
      <button type="button" disabled={busy} onClick={() => {
        if (confirm !== t.id) return setConfirm(t.id)
        run(async request => {
          await request([...tokens, t.id], 'DELETE')
          setFile('')
          setConfirm('')
          await refresh(request)
        })
      }}>{confirm === t.id ? tr('Revoke now') : tr('Revoke')}</button>
    </div>)}
  </section>
}
