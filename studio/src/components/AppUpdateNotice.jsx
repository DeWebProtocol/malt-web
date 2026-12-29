import React, { useState } from 'react'
import { observer } from 'mobx-react-lite'

export default observer(function AppUpdateNotice({ model }) {
  const [dismissed, setDismissed] = useState(false)
  const current = model.appSession
  if (dismissed || !current?.update) return null

  const zh = navigator.language.toLowerCase().startsWith('zh')
  const { name, version } = current.update.manifest
  const updating = model.appInstalling
  const editing = model.appEditing
  return (
    <div className="app-update" role="status">
      <div>
        <strong>{name} {version} {zh ? '可以升级了' : 'is available'}</strong>
        <span>
          {editing
            ? (zh ? '请先保存或取消当前编辑。' : 'Save or cancel your edits first.')
            : (zh ? '升级会重新打开应用，保留现有数据。' : 'The app will reopen with your existing data.')}
        </span>
      </div>
      <button type="button" disabled={updating} onClick={() => setDismissed(true)}>
        {zh ? '稍后' : 'Later'}
      </button>
      <button
        className="primary"
        type="button"
        disabled={updating || model.appBusy || editing}
        onClick={() => model.updateApp(current)}
      >
        {updating ? (zh ? '升级中…' : 'Updating…') : (zh ? '升级' : 'Update')}
      </button>
    </div>
  )
})
