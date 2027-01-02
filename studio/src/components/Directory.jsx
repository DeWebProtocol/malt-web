import { useText } from '../i18n.js'
import React from 'react'
import ProofPanel from './ProofPanel.jsx'
import clsx from 'clsx'
import { observer } from 'mobx-react-lite'
import BucketIcon from './BucketIcon.jsx'
import ConsoleIcon from './ConsoleIcon.jsx'
export default observer(function Directory({ model }) {
  const t = useText()
  const loading = model.directoryLoading || (model.readStatus && !model.entries.length)
  return (
    <div className={clsx('malt-app__browser-layout', { expanded: model.proofOpen })}>
      <section
        aria-label={t('File browser')}
        aria-busy={Boolean(model.writeActivityPending || model.directoryLoading || model.readStatus)}
        className={clsx('malt-app__browser malt-app__file-list', {
          'is-write-locked': model.writeActivityPending
        })}
      >
        {loading ? (
          <div className="malt-app__empty empty-folder" role="status">
            <span aria-hidden="true" className="malt-app__write-spinner" />
            <strong>{t(model.readStatus || 'Loading files…')}</strong>
          </div>
        ) : null}
        <div hidden={Boolean(loading)} inert={model.writeActivityPending} className="malt-app__file-list-content">
          {model.entries.length ? (
            <div aria-hidden="true" className="item-heading">
              <span>
                {t('Name') + ' · '}
                {model.visibleEntries.length}
              </span>
              <span>{t('Type')}</span>
              <span>{t('Size')}</span>
              <span />
            </div>
          ) : null}
          {model.entries.length && !model.visibleEntries.length ? (
            <div className="malt-app__empty">
              {' ' + t('No matching files or folders.') + ' '}
              <button
                type="button"
                onClick={(event) => {
                  model.fileQuery = ''
                }}
              >
                {t('Clear filter')}
              </button>
            </div>
          ) : null}
          {!loading && model.entries.length === 0 && !model.error && model.pathValidation?.status !== 'failed' ? (
            <div className="malt-app__empty empty-folder">
              <BucketIcon />
              <strong>{model.root ? t('This folder is empty') : t('This Bucket is empty')}</strong>
              {model.localHead && model.canWriteBucket ? (
                <span>
                  {model.root
                    ? t('No entries yet. Upload files or create a folder.')
                    : t('Drop files to add them to this Bucket')}
                </span>
              ) : null}
              {model.canInstallApp ? (
                <button type="button" onClick={model.openAppInstaller}>
                  <ConsoleIcon name="grid" />
                  {t('Install app')}
                </button>
              ) : null}
            </div>
          ) : null}
          {model.currentPath && !model.fileQuery ? (
            <div className="malt-app__row">
              <button
                type="button"
                disabled={model.navigationBusy}
                title={t('Parent directory')}
                onClick={model.openParentDirectory}
                className="malt-app__name"
              >
                <span aria-hidden="true" className="malt-app__file-icon is-dir">
                  <svg viewBox="0 0 16 16" width="16" height="16" className="malt-app__octicon">
                    <path d="M1.75 1A1.75 1.75 0 0 0 0 2.75v10.5C0 14.216.784 15 1.75 15h12.5A1.75 1.75 0 0 0 16 13.25v-8.5A1.75 1.75 0 0 0 14.25 3H7.5a.25.25 0 0 1-.2-.1l-.9-1.2A1.75 1.75 0 0 0 5 1Zm0 1.5H5c.079 0 .153.037.2.1l.9 1.2c.331.441.85.7 1.4.7h6.75a.25.25 0 0 1 .25.25v8.5a.25.25 0 0 1-.25.25H1.75a.25.25 0 0 1-.25-.25V2.75a.25.25 0 0 1 .25-.25Z" />
                  </svg>
                </span>
                <span className="malt-app__name-text">..</span>
              </button>
              <span aria-hidden="true" className="malt-app__row-spacer" />
              <span className="malt-app__size" />
              <span className="malt-app__row-menu" />
            </div>
          ) : null}
          {model.visibleEntries.map((entry) => (
            <div key={entry.path} className="malt-app__row">
              <button
                type="button"
                disabled={model.interactionBusy}
                title={t(model.kindLabel(entry))}
                className="malt-app__name"
                onClick={(event) => {
                  model.openEntry(entry)
                }}
              >
                <span
                  data-kind={model.fileType(entry)}
                  aria-hidden="true"
                  className={clsx('malt-app__file-icon', {
                    'is-dir': entry.kind === 'dir',
                    'is-file': entry.kind === 'file'
                  })}
                >
                  {entry.kind === 'dir' ? (
                    <svg viewBox="0 0 16 16" width="16" height="16" className="malt-app__octicon">
                      <path d="M1.75 1A1.75 1.75 0 0 0 0 2.75v10.5C0 14.216.784 15 1.75 15h12.5A1.75 1.75 0 0 0 16 13.25v-8.5A1.75 1.75 0 0 0 14.25 3H7.5a.25.25 0 0 1-.2-.1l-.9-1.2A1.75 1.75 0 0 0 5 1Zm0 1.5H5c.079 0 .153.037.2.1l.9 1.2c.331.441.85.7 1.4.7h6.75a.25.25 0 0 1 .25.25v8.5a.25.25 0 0 1-.25.25H1.75a.25.25 0 0 1-.25-.25V2.75a.25.25 0 0 1 .25-.25Z" />
                    </svg>
                  ) : entry.kind === 'file' ? (
                    <svg viewBox="0 0 16 16" width="16" height="16" className="malt-app__octicon">
                      <path d="M2 1.75C2 .784 2.784 0 3.75 0h6.586c.464 0 .909.184 1.237.513l2.914 2.914c.329.328.513.773.513 1.237v9.586A1.75 1.75 0 0 1 13.25 16h-9.5A1.75 1.75 0 0 1 2 14.25Zm1.75-.25a.25.25 0 0 0-.25.25v12.5c0 .138.112.25.25.25h9.5a.25.25 0 0 0 .25-.25V6h-2.75A1.75 1.75 0 0 1 9 4.25V1.5Zm6.75.062V4.25c0 .138.112.25.25.25h2.688Z" />
                    </svg>
                  ) : (
                    <svg viewBox="0 0 16 16" width="16" height="16" className="malt-app__octicon">
                      <circle cx="8" cy="8" r="5.25" fill="none" stroke="currentColor" strokeWidth="1.5" />
                    </svg>
                  )}
                </span>
                <span className="malt-app__name-text">{entry.name}</span>
                <span
                  className={clsx('verified-dot', {
                    'is-valid': model.verificationState(entry.path) === true,
                    'is-invalid': model.verificationState(entry.path) === false
                  })}
                />
              </button>
              <span className="malt-app__row-spacer">{t(model.fileType(entry))}</span>
              <span className="malt-app__size">{model.formatSize(entry.size) || '—'}</span>
              <span className="malt-app__row-menu">
                <button
                  type="button"
                  disabled={model.interactionBusy}
                  aria-expanded={model.openMenuPath === entry.path}
                  aria-label={t('Actions')}
                  className="malt-app__more"
                  onClick={(event) => {
                    model.toggleEntryMenu(entry)
                  }}
                >
                  <svg viewBox="0 0 16 16" width="16" height="16" aria-hidden="true" className="malt-app__octicon">
                    <path d="M8 3a1.5 1.5 0 1 1 0-3 1.5 1.5 0 0 1 0 3Zm0 6.5a1.5 1.5 0 1 1 0-3 1.5 1.5 0 0 1 0 3ZM9.5 14.5a1.5 1.5 0 1 1-3 0 1.5 1.5 0 0 1 3 0Z" />
                  </svg>
                </button>
                {model.openMenuPath === entry.path ? (
                  <span className="malt-app__menu">
                    {entry.kind === 'dir' ? (
                      <button
                        type="button"
                        onClick={(event) => {
                          model.runEntryAction('open', entry)
                        }}
                      >
                        {' ' + t('Open') + ' '}
                      </button>
                    ) : null}
                    {entry.kind === 'file' ? (
                      <button
                        type="button"
                        onClick={(event) => {
                          model.runEntryAction('download', entry)
                        }}
                      >
                        {' ' + t('Download') + ' '}
                      </button>
                    ) : null}
                    <button
                      type="button"
                      onClick={(event) => {
                        model.runEntryAction('proof', entry)
                      }}
                    >
                      {t('Proof')}
                    </button>
                    {model.localHead && model.canWriteBucket ? (
                      <button
                        type="button"
                        className="malt-app__menu-danger"
                        onClick={(event) => {
                          model.runEntryAction('delete', entry)
                        }}
                      >
                        {' ' + t('Delete') + ' '}
                      </button>
                    ) : null}
                  </span>
                ) : null}
              </span>
            </div>
          ))}
        </div>
        {model.writeActivityPending ? (
          <div role="status" aria-live="polite" className="malt-app__write-overlay">
            <div className="malt-app__write-overlay-card">
              <span aria-hidden="true" className="malt-app__write-spinner" />
              <div>
                <strong>{t(model.writeOverlayTitle)}</strong>
                <span>{t(model.operationStatusMessage || 'Preparing the next root state…')}</span>
                <small>{t('New drops can still upload and wait for the next transaction.')}</small>
              </div>
            </div>
          </div>
        ) : null}
      </section>
      <ProofPanel model={model} />
    </div>
  )
})
