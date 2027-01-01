import { useText } from '../i18n.js'
import React from 'react'
import { observer } from 'mobx-react-lite'
import AppPicker from './AppPicker.jsx'
export default observer(function InstallDialog({ model }) {
  const t = useText()
  return (
    <dialog
      ref={model.appDialogRef}
      aria-label={t('App installation')}
      className="bucket-dialog"
      onCancel={(event) => {
        event.preventDefault()
        model.appInstaller = null
      }}
    >
      <form
        className="malt-app__bucket-editor"
        onSubmit={(event) => {
          event.preventDefault()
          model.confirmInstall(event)
        }}
      >
        <h3>
          {model.appInstaller.localOnly
            ? t('Preview local app')
            : model.appInstaller.current
              ? t('App versions')
              : t('Install app')}
        </h3>
        <AppPicker
          current={model.appInstaller.current}
          localOnly={model.appInstaller.localOnly}
          disabled={model.appLocked}
          modelValue={model.appChoice}
          onUpdateModelValue={(next) => {
            model.appChoice = next
          }}
        />
        <div className="malt-app__button-row">
          <button type="submit" disabled={model.appLocked || !model.appChoice}>
            {model.appChoice?.source === 'local'
              ? t('Open preview')
              : model.appInstaller.current &&
                  model.appChoice &&
                  model.appInstaller.current.pkg.manifest.dataVersion !== model.appChoice.pkg.manifest.dataVersion
                ? t('Review migration')
                : model.appInstaller.current
                  ? t('Switch version')
                  : t('Install app')}
          </button>
          <button
            type="button"
            onClick={(event) => {
              model.appInstaller = null
            }}
          >
            {t('Cancel')}
          </button>
        </div>
      </form>
    </dialog>
  )
})
