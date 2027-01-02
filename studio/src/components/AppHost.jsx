import { useText, useLocale } from '../i18n.js'
import React, { useLayoutEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import ConsoleIcon from './ConsoleIcon.jsx'
import { attachRuntime } from '../../../studio-apps/dev/runtime.js'
import { bindSandbox, externalDestination, sandboxDocument } from '../apps/sandbox.js'
import { appSnapshot, canLaunch, frameState } from '../apps/access.js'
import './AppHost.css'

function ExternalLink({ name, link, finish }) {
  const t = useText()
  const dialog = useRef(null)
  useLayoutEffect(() => {
    dialog.current.showModal()
  }, [])
  return (
    <dialog
      ref={dialog}
      className="external-link"
      aria-labelledby="external-title"
      onCancel={(event) => {
        event.preventDefault()
        finish(false)
      }}
    >
      <h2 id="external-title">{t('Open an external link?')}</h2>
      <p>
        <bdi>{name}</bdi> · {t('Open in a new tab')} · <strong>{link.url.host}</strong>
      </p>
      <p>{t('The destination will receive the address below. Check it for private data before continuing.')}</p>
      <code dir="ltr">{link.url.href}</code>
      <footer>
        <button type="button" autoFocus onClick={() => finish(false)}>
          {t('Cancel')}
        </button>
        <button type="button" onClick={() => finish(true)}>
          {t('Open link')}
        </button>
      </footer>
    </dialog>
  )
}

// One mount per approved package and Bucket. Root changes synchronize the
// current document without destroying its UI, route or unsaved draft.
function ApplicationFrame({ host, onBlocked }) {
  const t = useText()
  const locale = useLocale()
  const language = useRef(locale)
  const frame = useRef(null)
  const binding = useRef(null)
  const current = useRef(frameState(host))
  const [source] = useState(() => sandboxDocument(host.session))
  const [link, setLink] = useState(null)
  const [toolbar, setToolbar] = useState(null)
  const [enabled, setEnabled] = useState(false)
  const allowed = useRef(false)
  const [reminder, setReminder] = useState('')

  useLayoutEffect(() => {
    setToolbar(document.getElementById('app-reminders'))
  }, [])

  useLayoutEffect(() => {
    if (!reminder) return
    const clear = () => setReminder('')
    const timer = setTimeout(clear, 6000)
    document.addEventListener('visibilitychange', clear)
    document.addEventListener('focusin', clear)
    window.addEventListener('blur', clear)
    return () => {
      clearTimeout(timer)
      document.removeEventListener('visibilitychange', clear)
      document.removeEventListener('focusin', clear)
      window.removeEventListener('blur', clear)
    }
  }, [reminder])

  useLayoutEffect(() => {
    current.current = frameState(host, current.current)
    language.current = locale
    allowed.current = enabled && host.session.source === 'store'
    if (!allowed.current) setReminder('')
    binding.current?.sync()
  }, [host, enabled, locale])

  useLayoutEffect(() => {
    const adapter = {
      snapshot: () => ({ ...appSnapshot(current.current), locale: language.current, foregroundNotifications: allowed.current }),
      notify(text) {
        if (!allowed.current || document.visibilityState !== 'visible' ||
            !document.hasFocus() || document.activeElement !== frame.current) return false
        setReminder(text)
        return true
      },
      editing: (value) => current.current.onEditing?.(value),
      commit: (message, { session }, signal) => current.current.commit({ ...message, root: session.root }, session, signal),
      confirmLink(destination, signal) {
        const url = externalDestination(destination)
        if (!url || document.activeElement !== frame.current || !navigator.userActivation?.isActive) return false
        return new Promise((resolve) => {
          const cancel = () => resolve(false)
          signal.addEventListener('abort', cancel, { once: true })
          setLink({
            url,
            finish(approved) {
              if (signal.aborted) return
              signal.removeEventListener('abort', cancel)
              if (approved) window.open(url.href, '_blank', 'noopener,noreferrer')
              setLink(null)
              resolve(approved)
            }
          })
        })
      }
    }
    const sandbox = bindSandbox(frame.current, source.nonce, (port) => attachRuntime(port, adapter), onBlocked)
    binding.current = sandbox
    return () => {
      sandbox.close()
      binding.current = null
    }
  }, [source, onBlocked])

  return (
    <>
      {toolbar && createPortal(
        <button className="icon-tool" type="button" aria-pressed={enabled}
          aria-label={t('Foreground reminders for this session')}
          title={enabled ? t('Turn off foreground reminders') : t('Allow reminders while this app is in focus')}
          onClick={() => setEnabled(!enabled)}>
          <ConsoleIcon name="bell" size={19} />
        </button>, toolbar
      )}
      {reminder && (
        <aside className="app-reminder" role="status">
          <strong>{host.session.pkg.manifest.name}</strong>
          <bdi>{reminder}</bdi>
        </aside>
      )}
      <iframe
        ref={frame}
        className="studio-app-frame"
        sandbox="allow-scripts"
        referrerPolicy="no-referrer"
        title={host.session.pkg.manifest.name}
        srcDoc={source.documentSource}
      />
      {link && <ExternalLink name={host.session.pkg.manifest.name} link={link} finish={link.finish} />}
    </>
  )
}

export default function AppHost(props) {
  const t = useText()
  const [blocked, setBlocked] = useState(false)
  const block = React.useCallback(() => setBlocked(true), [])
  if (!canLaunch(props.session)) return null
  if (blocked)
    return (
      <div role="alert">
        {t('Studio blocked a page change inside this app.')}
        <button type="button" disabled={props.busy} onClick={() => setBlocked(false)}>
          {t('Reopen app')}
        </button>
      </div>
    )
  return <ApplicationFrame host={props} onBlocked={block} />
}
