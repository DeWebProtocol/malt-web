import CompletionDialog from './CompletionDialog.jsx'
import { useText } from '../i18n.js'
import Language from './Language.jsx'
import React, { Fragment } from 'react'
import ConsoleIcon from './ConsoleIcon.jsx'
import { canManageBucket } from '../lib/bucket-display.mjs'
import { observer } from 'mobx-react-lite'

export default observer(function Topbar({ model }) {
  const t = useText()
  const app = !model.accountPanel && !model.bucketPickerOpen && model.appSession
  const dataLabel = t('View app data')
  return (
    <header className="malt-app__topbar">
      <div className="malt-app__top-actions">
        <div className="brand-stamp">
          <img src={new URL('../assets/malt-wordmark.svg', import.meta.url).href} width="76" alt="MALT" />
        </div>
        <span aria-hidden="true" className="nav-separator">
          /
        </span>
        <button
          type="button"
          disabled={model.navigationBusy}
          aria-current={model.bucketPickerOpen && !model.accountPanel ? 'page' : undefined}
          onClick={model.goToBuckets}
          className="home-link"
        >
          {t('Buckets')}
        </button>
        {model.accountPanel || (model.selectedBucket && !model.bucketPickerOpen) ? (
          <Fragment>
            <span aria-hidden="true" className="nav-separator">
              /
            </span>
            <strong className="current-location">
              {model.accountPanel
                ? { profile: t('Profile'), console: t('Administration'), 'app-store': t('App Store') }[model.accountPanel]
                : model.selectedBucket.name}
            </strong>
          </Fragment>
        ) : null}
      </div>
      <div className="user-tools">
        {app?.approved && app.source === 'store' ? <span id="app-reminders" /> : null}
        {app?.approved && app.source === 'store' && app.publisherId === 'studio' &&
          app.pkg.manifest.id === 'studio.todo' && model.sessionWritable ? (
            <CompletionDialog key={JSON.stringify([model.account?.id, model.selectedBucket.id])} model={model} />
          ) : null}
        {app && app.source !== 'local' ? (
          <button
            type="button"
            className="icon-tool app-data"
            title={dataLabel}
            aria-label={dataLabel}
            disabled={model.appBusy || model.appEditing}
            onClick={() => model.switchWorkspaceView(true)}
          >
            <ConsoleIcon name="files" size={19} />
          </button>
        ) : null}
        {!app ? <span className="account-name">{model.identityLabel}</span> : null}
        <div onBlur={model.closeAccountMenuOnBlur} className="malt-app__account-menu">
          <button
            type="button"
            disabled={model.navigationBusy}
            aria-label={t('Account menu')}
            aria-expanded={model.accountMenuOpen}
            className="malt-app__avatar"
            onClick={(event) => {
              model.accountMenuOpen = !model.accountMenuOpen
            }}
          >
            {model.accountInitial}
          </button>
          {model.accountMenuOpen ? (
            <div role="menu" className="malt-app__account-popover">
              <div className="malt-app__account-summary">
                <strong>{model.identityLabel}</strong>
                {model.account?.username ? <span>@{model.account.username}</span> : <span>{t('Gateway session')}</span>}
              </div>
              <Language />
              {app?.approved && app.source !== 'local' ? (
                <button type="button" role="menuitem" disabled={model.appBusy || model.appEditing}
                  onClick={() => {
                    model.accountMenuOpen = false
                    model.revokeApp()
                  }}>
                  {t('Forget app approvals')}
                </button>
              ) : null}
              {app?.source === 'store' && canManageBucket(model.selectedBucket) && model.appWritable ? (
                <button type="button" role="menuitem"
                  disabled={model.appBusy || model.hasLocalChanges || model.newerHeadAvailable}
                  onClick={() => {
                    model.accountMenuOpen = false
                    model.uninstallApp()
                  }}>
                  {t('Uninstall app')}
                </button>
              ) : null}
              {model.sessionAuthenticated ? (
                <button type="button" role="menuitem" disabled={model.interactionBusy} onClick={model.openProfile}>
                  {' ' + t('Profile') + ' '}
                </button>
              ) : null}
              {model.sessionAuthenticated && model.isAdmin ? (
                <button type="button" role="menuitem" disabled={model.interactionBusy} onClick={model.openConsole}>
                  {' ' + t('Administration') + ' '}
                </button>
              ) : null}
              <button type="button" role="menuitem" disabled={model.navigationBusy} onClick={model.signOut}>
                {' ' + t('Sign out') + ' '}
              </button>
            </div>
          ) : null}
        </div>
      </div>
    </header>
  )
})
