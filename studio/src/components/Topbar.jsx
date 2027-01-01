import React, { Fragment } from 'react'
import ConsoleIcon from './ConsoleIcon.jsx'
import { observer } from 'mobx-react-lite'

export default observer(function Topbar({ model }) {
  const app = !model.accountPanel && !model.bucketPickerOpen && model.appSession
  const dataLabel = navigator.language?.toLowerCase().startsWith('zh') ? '查看应用数据' : 'View app data'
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
          {' Buckets '}
        </button>
        {model.accountPanel || (model.selectedBucket && !model.bucketPickerOpen) ? (
          <Fragment>
            <span aria-hidden="true" className="nav-separator">
              /
            </span>
            <strong className="current-location">
              {model.accountPanel
                ? { profile: 'Profile', console: 'Administration', 'app-store': 'App Store' }[model.accountPanel]
                : model.selectedBucket.name}
            </strong>
          </Fragment>
        ) : null}
      </div>
      <div className="user-tools">
        {app?.approved && app.source === 'store' ? <span id="app-reminders" /> : null}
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
            aria-label="Account menu"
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
                {model.account?.username ? <span>@{model.account.username}</span> : <span>Gateway session</span>}
              </div>
              {app?.approved && app.source !== 'local' ? (
                <button type="button" role="menuitem" disabled={model.appBusy || model.appEditing}
                  onClick={() => {
                    model.accountMenuOpen = false
                    model.revokeApp()
                  }}>
                  Forget app approvals
                </button>
              ) : null}
              {model.sessionAuthenticated ? (
                <button type="button" role="menuitem" disabled={model.interactionBusy} onClick={model.openProfile}>
                  {' Profile '}
                </button>
              ) : null}
              {model.sessionAuthenticated && model.isAdmin ? (
                <button type="button" role="menuitem" disabled={model.interactionBusy} onClick={model.openConsole}>
                  {' Administration '}
                </button>
              ) : null}
              <button type="button" role="menuitem" disabled={model.navigationBusy} onClick={model.signOut}>
                {' Sign out '}
              </button>
            </div>
          ) : null}
        </div>
      </div>
    </header>
  )
})
