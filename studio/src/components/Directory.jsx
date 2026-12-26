import React, { Fragment } from 'react'
import clsx from 'clsx'
import { observer } from 'mobx-react-lite'
import BucketIcon from './BucketIcon.jsx'
import ConsoleIcon from './ConsoleIcon.jsx'
export default observer(function Directory({ model }) {
  return (
    <div className={clsx('malt-app__browser-layout', { expanded: model.proofOpen })}>
      <section
        aria-label="File browser"
        aria-busy={model.writeActivityPending ? 'true' : 'false'}
        className={clsx('malt-app__browser malt-app__file-list', {
          'is-write-locked': model.writeActivityPending
        })}
      >
        <div inert={model.writeActivityPending} className="malt-app__file-list-content">
          {model.entries.length ? (
            <div aria-hidden="true" className="item-heading">
              <span>
                {'Name · '}
                {model.visibleEntries.length}
              </span>
              <span>Type</span>
              <span>Size</span>
              <span />
            </div>
          ) : null}
          {model.entries.length && !model.visibleEntries.length ? (
            <div className="malt-app__empty">
              {' No matching files or folders. '}
              <button
                type="button"
                onClick={(event) => {
                  model.fileQuery = ''
                }}
              >
                Clear filter
              </button>
            </div>
          ) : null}
          {model.entries.length === 0 ? (
            <div className="malt-app__empty empty-folder">
              <BucketIcon />
              <strong>{model.root ? 'This folder is empty' : 'This Bucket is empty'}</strong>
              {model.canWriteBucket ? (
                <span>
                  {model.root
                    ? 'No entries yet. Upload files or create a folder.'
                    : 'Drop files to add them to this Bucket'}
                </span>
              ) : null}
              {model.canInstallApp ? (
                <button type="button" onClick={model.openAppInstaller}>
                  <ConsoleIcon name="grid" />
                  Install app
                </button>
              ) : null}
            </div>
          ) : null}
          {model.currentPath && !model.fileQuery ? (
            <div className="malt-app__row">
              <button
                type="button"
                disabled={model.navigationBusy}
                title="Parent directory"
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
                title={model.kindLabel(entry)}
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
              <span className="malt-app__row-spacer">{model.fileType(entry)}</span>
              <span className="malt-app__size">{model.formatSize(entry.size) || '—'}</span>
              <span className="malt-app__row-menu">
                <button
                  type="button"
                  disabled={model.interactionBusy}
                  aria-expanded={model.openMenuPath === entry.path}
                  aria-label="Actions"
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
                        {' Open '}
                      </button>
                    ) : null}
                    {entry.kind === 'file' ? (
                      <button
                        type="button"
                        onClick={(event) => {
                          model.runEntryAction('download', entry)
                        }}
                      >
                        {' Download '}
                      </button>
                    ) : null}
                    <button
                      type="button"
                      onClick={(event) => {
                        model.runEntryAction('proof', entry)
                      }}
                    >
                      Proof
                    </button>
                    {model.canWriteBucket ? (
                      <button
                        type="button"
                        className="malt-app__menu-danger"
                        onClick={(event) => {
                          model.runEntryAction('delete', entry)
                        }}
                      >
                        {' Delete '}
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
                <strong>{model.writeOverlayTitle}</strong>
                <span>{model.operationStatusMessage || 'Preparing the next root state…'}</span>
                <small>New drops can still upload and wait for the next transaction.</small>
              </div>
            </div>
          </div>
        ) : null}
      </section>
      <aside
        style={model.proofOpen ? undefined : { display: 'none' }}
        aria-label="Directory ProofList"
        className="malt-app__proof-sidebar"
      >
        <div className="malt-app__proof-head">
          <h2>ProofList</h2>
          <span className={clsx({ 'is-valid': model.proofView?.verification?.valid })}>
            {model.proofVerificationLabel(model.proofView)}
          </span>
        </div>
        {model.proofView ? (
          <Fragment>
            <dl>
              <div>
                <dt>Path</dt>
                <dd>{model.proofView.path || '/'}</dd>
              </div>
            </dl>
            <div className="proof-actions">
              {model.proofView?.authentication ? (
                <button type="button" disabled={model.interactionBusy} onClick={model.downloadAuthenticationProof}>
                  Download proof JSON
                </button>
              ) : null}
              {model.docsURL ? (
                <button type="button" disabled={model.interactionBusy} onClick={model.openVerifierPage}>
                  Verify page
                </button>
              ) : null}
            </div>
            {model.proofOpen ? <pre className="malt-app__proof-json">{model.proofText}</pre> : null}
          </Fragment>
        ) : (
          <p className="malt-app__empty">ProofList is not available for this directory.</p>
        )}
      </aside>
    </div>
  )
})
