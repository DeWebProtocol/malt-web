import { useText, useLocale } from '../i18n.js'
import { listingText } from '../i18n/todo-listing.js'
import React, { useEffect, useState } from 'react'
import { observer } from 'mobx-react-lite'
import AppIcon from './AppIcon.jsx'
import { availableUpdate, getCatalog } from '../apps/packages.mjs'

function suggestionKey(model, update) {
  const { baseURL, profile, bucketID } = model.currentBucketScope()
  return 'studio.later:' + JSON.stringify([baseURL, profile, bucketID, model.appSession.release, update.root])
}

function deferred(key) {
  try { return sessionStorage.getItem(key) === 'yes' } catch { return false }
}

const Update = observer(function Update({ model }) {
  const t = useText()
  const language = useLocale()
  const current = model.appSession
  const [checked, setChecked] = useState(null)
  const [dismissed, setDismissed] = useState('')
  // Opening already checks the catalog. Recheck on return to a long-lived
  // tab without replacing the active session or reloading the application.
  useEffect(() => {
    const controller = new AbortController()
    let lastCheck = Date.now()
    async function check() {
      if (Date.now() - lastCheck < 300000 || model.appBusy) return
      lastCheck = Date.now()
      try {
        const catalog = await getCatalog(controller.signal)
        if (!controller.signal.aborted) setChecked({ current, update: availableUpdate(catalog, current) })
      } catch {
        // A background catalog failure leaves the verified session usable.
      }
    }
    window.addEventListener('focus', check)
    return () => {
      controller.abort()
      window.removeEventListener('focus', check)
    }
  }, [current, model])

  const update = checked?.current === current ? checked.update : current.update
  if (!update || model.appEditing || model.newerHeadAvailable || (!model.appInstalling && model.appBusy)) return null
  const key = suggestionKey(model, update)
  if (dismissed === key || deferred(key)) return null
  const { name, version } = update.manifest
  return (
    <aside className="app-update" role="status">
      <strong><AppIcon app={update} />{name} {version} {t('is available')}</strong>
      <p className="release-scope">
        <bdi>{model.selectedBucket.name}</bdi> · {current.publisherId} · {current.pkg.manifest.version} → {version}
        {' · '}{t('Data version')} {update.manifest.dataVersion}
      </p>
      {update.releaseNotes ? <p className="release-notes">{listingText(update,language).releaseNotes}</p> : null}
      <p>{t('This updates the app for everyone using this Bucket. Your data stays in place.')}</p>
      <footer>
        <button type="button" disabled={model.appInstalling} onClick={() => {
          setDismissed(key)
          try { sessionStorage.setItem(key, 'yes') } catch { /* Keep this mount's decision. */ }
        }}>
          {t('Later')}
        </button>
        <button className="primary" type="button" disabled={model.appBusy || model.appInstalling}
          onClick={() => model.updateApp(current, update)}>
          {model.appInstalling ? (t('Updating…')) : (t('Update'))}
        </button>
      </footer>
    </aside>
  )
})

export default observer(function AppNotices({ model }) {
  const t = useText()
  const [acknowledged, setAcknowledged] = useState('')
  const current = model.appSession
  if (!current?.approved || current.source === 'local' || !model.localHead) return null

  const result = model.uploadResult
  const pending = result?.gatewayPush?.status === 'branched' && !result.selected
  const conflicts = model.savedConflicts
  const key = JSON.stringify([...new Set([
    ...conflicts.map(item => item.root),
    ...(pending ? [result.candidateRoot] : [])
  ])].sort())
  if ((pending || conflicts.length) && acknowledged !== key && !model.writeActivityPending) {
    return (
      <aside className="app-conflict" role="status">
        <strong>{t('Both versions are saved')}</strong>
        <p>{t('Keep using main or compare the saved copies in Files. Opening a copy leaves main unchanged.')}</p>
        <footer>
          <button type="button" onClick={() => setAcknowledged(key)}>{t('Stay on main')}</button>
          {pending ? (
            <button type="button" disabled={model.appBusy || model.appEditing} onClick={model.openCandidateRoot}>
              {t('Open conflict copy')}
            </button>
          ) : (
            <button type="button" disabled={model.appBusy || model.appEditing}
              onClick={() => model.switchWorkspaceView(true)}>{t('View files')}</button>
          )}
        </footer>
      </aside>
    )
  }
  return current.source === 'store' && model.appWritable ? <Update model={model} /> : null
})
