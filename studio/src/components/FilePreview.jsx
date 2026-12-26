import React, { Fragment } from 'react'
import clsx from 'clsx'
import { observer } from 'mobx-react-lite'

export default observer(function FilePreview({ model }) {
  return (
    <section aria-label="File preview" className="malt-app__preview">
      <div className={clsx('malt-app__preview-layout', { expanded: model.proofOpen })}>
        <div className="malt-app__preview-body">
          <div className="malt-app__preview-toolbar">
            <div role="tablist" aria-label="File preview modes" className="malt-app__preview-tabs">
              {model.previewTabs.map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  role="tab"
                  aria-selected={model.previewMode === tab.id}
                  className={clsx({ 'is-active': model.previewMode === tab.id })}
                  onClick={(event) => {
                    model.previewMode = tab.id
                  }}
                >
                  {tab.label}
                </button>
              ))}
            </div>
            <div aria-label="File actions" className="malt-app__file-actions">
              <button
                type="button"
                disabled={model.interactionBusy || !model.canCopyPreviewContent}
                title={model.copyFeedbackVisible ? 'Copied!' : 'Copy file content'}
                aria-label={model.copyFeedbackVisible ? 'Copied!' : 'Copy file content'}
                onClick={model.copyPreviewContent}
                className={clsx('malt-app__icon-button', { 'is-copied': model.copyFeedbackVisible })}
              >
                {model.copyFeedbackVisible ? (
                  <span role="status" className="malt-app__copy-toast">
                    Copied!
                  </span>
                ) : null}
                {!model.copyFeedbackVisible ? (
                  <svg viewBox="0 0 16 16" width="16" height="16" aria-hidden="true" className="malt-app__octicon">
                    <path d="M0 6.75C0 5.784.784 5 1.75 5h1a.75.75 0 0 1 0 1.5h-1a.25.25 0 0 0-.25.25v7.5c0 .138.112.25.25.25h7.5a.25.25 0 0 0 .25-.25v-1a.75.75 0 0 1 1.5 0v1A1.75 1.75 0 0 1 9.25 16h-7.5A1.75 1.75 0 0 1 0 14.25Z" />
                    <path d="M5 1.75C5 .784 5.784 0 6.75 0h7.5C15.216 0 16 .784 16 1.75v7.5A1.75 1.75 0 0 1 14.25 11h-7.5A1.75 1.75 0 0 1 5 9.25Zm1.75-.25a.25.25 0 0 0-.25.25v7.5c0 .138.112.25.25.25h7.5a.25.25 0 0 0 .25-.25v-7.5a.25.25 0 0 0-.25-.25Z" />
                  </svg>
                ) : (
                  <svg viewBox="0 0 16 16" width="16" height="16" aria-hidden="true" className="malt-app__octicon">
                    <path d="M13.78 4.22a.75.75 0 0 1 0 1.06l-7.25 7.25a.75.75 0 0 1-1.06 0L2.22 9.28a.75.75 0 0 1 1.06-1.06L6 10.94l6.72-6.72a.75.75 0 0 1 1.06 0Z" />
                  </svg>
                )}
              </button>
              <button
                type="button"
                disabled={model.interactionBusy}
                title="Download file"
                aria-label="Download file"
                className="malt-app__icon-button"
                onClick={(event) => {
                  model.downloadFile({ name: model.preview.name, path: model.preview.path, kind: 'file' })
                }}
              >
                <svg viewBox="0 0 16 16" width="16" height="16" aria-hidden="true" className="malt-app__octicon">
                  <path d="M2.75 14A1.75 1.75 0 0 1 1 12.25v-2.5a.75.75 0 0 1 1.5 0v2.5c0 .138.112.25.25.25h10.5a.25.25 0 0 0 .25-.25v-2.5a.75.75 0 0 1 1.5 0v2.5A1.75 1.75 0 0 1 13.25 14Z" />
                  <path d="M7.25 1.75a.75.75 0 0 1 1.5 0v6.69l2.22-2.22a.75.75 0 1 1 1.06 1.06l-3.5 3.5a.75.75 0 0 1-1.06 0l-3.5-3.5a.75.75 0 0 1 1.06-1.06l2.22 2.22Z" />
                </svg>
              </button>
              {model.canWriteBucket ? (
                <button
                  type="button"
                  disabled={model.interactionBusy}
                  title="Delete file"
                  aria-label="Delete file"
                  className="malt-app__icon-button malt-app__danger-icon"
                  onClick={(event) => {
                    model.beginEntryDelete({ name: model.preview.name, path: model.preview.path, kind: 'file' })
                  }}
                >
                  <svg viewBox="0 0 16 16" width="16" height="16" aria-hidden="true" className="malt-app__octicon">
                    <path d="M5.75 1.5a.75.75 0 0 0-.75.75V3H2.75a.75.75 0 0 0 0 1.5h.558l.665 9.306A1.75 1.75 0 0 0 5.719 15.5h4.562a1.75 1.75 0 0 0 1.746-1.694l.665-9.306h.558a.75.75 0 0 0 0-1.5H11v-.75a.75.75 0 0 0-.75-.75Zm.75 1.5h3v-.75h-3Zm-1.688 1.5h6.376l-.657 9.199a.25.25 0 0 1-.25.241H5.719a.25.25 0 0 1-.25-.241Z" />
                  </svg>
                </button>
              ) : null}
            </div>
          </div>
          {model.preview.kind === 'markdown' && model.previewMode === 'preview' ? (
            <div dangerouslySetInnerHTML={{ __html: model.preview.markup }} className="malt-app__markdown" />
          ) : (model.preview.kind === 'markdown' && model.previewMode === 'code') ||
            model.preview.kind === 'text' ? (
            <div role="table" aria-label="Code preview" className="malt-app__code-view">
              {model.codeLines.map((line, index) => (
                <div key={index} role="row" className="malt-app__code-line">
                  <span role="cell" className="malt-app__code-line-number">
                    {index + 1}
                  </span>
                  <code role="cell" dangerouslySetInnerHTML={{ __html: line.markup }} />
                </div>
              ))}
            </div>
          ) : model.preview.kind === 'image' ? (
            <div className="malt-app__media-stage is-image">
              <img src={model.preview.url} alt={model.preview.name} className="malt-app__image" />
            </div>
          ) : model.preview.kind === 'video' ? (
            <div className="malt-app__media-stage is-video">
              <video controls src={model.preview.url} className="malt-app__media" />
            </div>
          ) : model.preview.kind === 'audio' ? (
            <div className="malt-app__media-stage is-audio">
              <audio controls src={model.preview.url} className="malt-app__audio" />
            </div>
          ) : model.preview.kind === 'pdf' ? (
            <div className="malt-app__media-stage is-pdf">
              <iframe src={model.preview.url} title={model.preview.name} className="malt-app__pdf" />
            </div>
          ) : (
            <p className="malt-app__empty">Binary preview is not available. Use Download.</p>
          )}
        </div>
        <aside
          style={model.proofOpen ? undefined : { display: 'none' }}
          aria-label="File ProofList"
          className="malt-app__proof-sidebar"
        >
          <div className="malt-app__proof-head">
            <h2>ProofList</h2>
            <span
              className={clsx({
                'is-valid': model.proofViewMatches(model.preview.path) && model.proofView?.verification?.valid
              })}
            >
              {model.proofStatusLabel(model.preview.path)}
            </span>
          </div>
          {model.proofViewMatches(model.preview.path) ? (
            <Fragment>
              <dl>
                <div>
                  <dt>Path</dt>
                  <dd>{model.proofView.path || '/'}</dd>
                </div>
              </dl>
              <div className="proof-actions">
                {model.proofView?.authentication ? (
                  <button
                    type="button"
                    disabled={model.interactionBusy}
                    onClick={model.downloadAuthenticationProof}
                  >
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
            <p className="malt-app__empty">ProofList is not available for this file preview.</p>
          )}
        </aside>
      </div>
    </section>
  )
})
