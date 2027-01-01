import React, { useEffect, useState } from 'react'
import { observer } from 'mobx-react-lite'
import AppIcon from './AppIcon.jsx'
import { availableUpdate, getCatalog } from '../apps/packages.mjs'

const zh = navigator.language?.toLowerCase().startsWith('zh')

function suggestionKey(model, update) {
  const { baseURL, profile, bucketID } = model.currentBucketScope()
  return 'studio.later:' + JSON.stringify([baseURL, profile, bucketID, model.appSession.release, update.root])
}

function deferred(key) {
  try { return sessionStorage.getItem(key) === 'yes' } catch { return false }
}

const Update = observer(function Update({ model }) {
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
      <strong><AppIcon app={update} />{name} {version} {zh ? '可以升级了' : 'is available'}</strong>
      <p className="release-scope">
        <bdi>{model.selectedBucket.name}</bdi> · {current.publisherId} · {current.pkg.manifest.version} → {version}
        {' · '}{zh ? '数据版本' : 'Data version'} {update.manifest.dataVersion}
      </p>
      {update.releaseNotes ? <p className="release-notes">{update.releaseNotes}</p> : null}
      <p>{zh ? '更新对整个 Bucket 生效。应用将重新打开并保留现有数据。'
        : 'This updates the app for everyone using this Bucket. Your data stays in place.'}</p>
      <footer>
        <button type="button" disabled={model.appInstalling} onClick={() => {
          setDismissed(key)
          try { sessionStorage.setItem(key, 'yes') } catch { /* Keep this mount's decision. */ }
        }}>
          {zh ? '稍后' : 'Later'}
        </button>
        <button className="primary" type="button" disabled={model.appBusy || model.appInstalling}
          onClick={() => model.updateApp(current, update)}>
          {model.appInstalling ? (zh ? '升级中…' : 'Updating…') : (zh ? '升级' : 'Update')}
        </button>
      </footer>
    </aside>
  )
})

export default observer(function AppNotices({ model }) {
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
        <strong>{zh ? '发现冲突，两个版本均已保留' : 'Both versions are saved'}</strong>
        <p>{zh ? '可以继续使用主版本，或在文件中比较冲突副本。'
          : 'Keep using main or compare the saved copies in Files. Opening a copy leaves main unchanged.'}</p>
        <footer>
          <button type="button" onClick={() => setAcknowledged(key)}>{zh ? '继续使用主版本' : 'Stay on main'}</button>
          {pending ? (
            <button type="button" disabled={model.appBusy || model.appEditing} onClick={model.openCandidateRoot}>
              {zh ? '只读打开冲突副本' : 'Open conflict copy'}
            </button>
          ) : (
            <button type="button" disabled={model.appBusy || model.appEditing}
              onClick={() => model.switchWorkspaceView(true)}>{zh ? '查看文件' : 'View files'}</button>
          )}
        </footer>
      </aside>
    )
  }
  return current.source === 'store' && model.appWritable ? <Update model={model} /> : null
})
