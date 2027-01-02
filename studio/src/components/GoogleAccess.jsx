import { useText } from '../i18n.js'
import React, { useEffect, useState } from 'react'
import { accountRequest } from '../lib/account-access.mjs'
import { fetchGoogleAccess } from '../lib/malt-client.mjs'

// The same Studio also ships with Gateways that do not offer Google login.
export default function GoogleAccess({ disabled, account, link = false }) {
  const t = useText()
  const tr = t
  const [unlink, setUnlink] = useState('')
  const [available, setAvailable] = useState(null)
  useEffect(() => {
    const controller = new AbortController()
    const baseURL = new URL('/api', window.location.origin).href
    fetchGoogleAccess({ baseURL, signal: controller.signal })
      .then((status) => {
        if (!controller.signal.aborted && status?.enabled === true) setAvailable(status)
      })
      .catch(() => {}) // Password and passkey access remain available.
    return () => controller.abort()
  }, [])

  if (!available) return null
  if (link && available.linked === true) return (
    <div className="google-binding">
      <p role="status">{tr('Google account linked')}</p>
      {unlink && <p>{tr('Keep a working password or passkey. Existing sessions will stay signed in.')}</p>}
      {unlink === 'error' && <p role="alert">{tr('Unable to confirm removal. Check your other sign-in methods and refresh.')}</p>}
      <button type="button" disabled={disabled || unlink === 'busy'} onClick={async () => {
        if (!unlink) return setUnlink('confirm')
        setUnlink('busy')
        try {
          const signal = AbortSignal.timeout(20000)
          if (!account || (await accountRequest(['profile'], signal, 'GET', undefined, account))?.user?.id !== account)
            throw new Error('Account changed.')
          await accountRequest(['profile','google'], signal, 'DELETE', undefined, account)
          setAvailable({...available, linked:false})
        } catch { setUnlink('error') }
      }}>{unlink ? tr('Confirm unlink') : tr('Unlink Google')}</button>
      {unlink && <button type="button" disabled={unlink === 'busy'} onClick={() => setUnlink('')}>{tr('Cancel')}</button>}
    </div>
  )
  return (
    <form className="google-access" method="post" action={link ? '/api/v1/auth/google/link' : '/api/v1/auth/google/start'}>
      <button type="submit" disabled={disabled}>
        {/* Official Google Identity button artwork, served locally. */}
        <img src={new URL('../assets/google-g.png', import.meta.url).href} width="20" alt="" />
        {link ? tr('Link Google account') : t('Continue with Google')}
      </button>
      {link ? <small>{tr('Choose the Google account with your MALT email address.')}</small> : (
        <div className="malt-app__login-divider">{t('or')}</div>
      )}
    </form>
  )
}
