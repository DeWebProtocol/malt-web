import React, { Fragment } from 'react'
import { observer } from 'mobx-react-lite'

export default observer(function Topbar({ model }) {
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
          onClick={model.toggleBucketPicker}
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
                ? model.accountPanel === 'profile'
                  ? 'Profile'
                  : 'Administration'
                : model.selectedBucket.name}
            </strong>
          </Fragment>
        ) : null}
      </div>
      <div className="user-tools">
        <span className="account-name">{model.identityLabel}</span>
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
