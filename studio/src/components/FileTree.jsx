import { explainProblem } from './Problem.jsx'
import { useText, useLocale } from '../i18n.js'
import React from 'react'
import clsx from 'clsx'
import { observer } from 'mobx-react-lite'
import BucketIcon from './BucketIcon.jsx'
export default observer(function FileTree({ model }) {
  const t = useText()
  const language = useLocale()
  return (
    <aside
      aria-label={t('File tree')}
      id="file-tree"
      className={clsx('malt-app__sidebar', { 'tree-open': model.treeOpen })}
    >
      <div className="tree-summary">
        <BucketIcon />
        <div>
          <strong>{model.selectedBucket.name}</strong>
          <small>
            {model.localHead && model.canWriteBucket ? 'UnixFS' : t('Read only')}
            {model.localHead ? ' · main' : ' · ' + t('saved copy')}
          </small>
        </div>
      </div>
      <div className="malt-app__sidebar-head">
        <button
          type="button"
          aria-current={model.displayPath ? undefined : 'page'}
          aria-busy={model.treeDirectoryLoading[''] ? 'true' : 'false'}
          disabled={model.interactionBusy}
          title={
            explainProblem(model.treeDirectoryErrors[''], language).text || (model.displayPath ? t('Show files at the Bucket root') : t('Bucket root'))
          }
          onClick={model.openRootDirectory}
          className={clsx('malt-app__sidebar-root', {
            'is-loading': Boolean(model.treeDirectoryLoading['']),
            'has-load-error': Boolean(model.treeDirectoryErrors[''])
          })}
        >
          <span aria-hidden="true" className="malt-app__sidebar-icon">
            <svg viewBox="0 0 16 16" width="16" height="16" className="malt-app__octicon">
              <path d="M2 2.75C2 1.784 2.784 1 3.75 1h8.5C13.216 1 14 1.784 14 2.75v10.5A1.75 1.75 0 0 1 12.25 15h-8.5A1.75 1.75 0 0 1 2 13.25Zm1.75-.25a.25.25 0 0 0-.25.25v10.5c0 .138.112.25.25.25H6.5v-11Zm4.25 11h4.25a.25.25 0 0 0 .25-.25V2.75a.25.25 0 0 0-.25-.25H8Z" />
            </svg>
          </span>
          <strong>{t('Files')}</strong>
          {model.treeDirectoryLoading[''] ? (
            <span aria-hidden="true" className="malt-app__tree-load-state">
              <svg viewBox="0 0 16 16" width="16" height="16" className="malt-app__tree-spinner">
                <circle
                  cx="8"
                  cy="8"
                  r="5.5"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="1.5"
                  strokeDasharray="24 12"
                />
              </svg>
            </span>
          ) : model.treeDirectoryErrors[''] ? (
            <span aria-hidden="true" className="malt-app__tree-load-state is-error">
              !
            </span>
          ) : null}
        </button>
      </div>
      <div className="malt-app__tree">
        {model.treeRows.length === 0 ? (
          <p className="malt-app__tree-empty">
            {model.treeDirectoryLoading[''] || model.directoryLoading || model.readStatus
              ? t('Loading files…')
              : model.treeDirectoryErrors[''] || model.pathValidation?.status === 'failed' || model.error
                ? t('Unable to load files')
                : model.root
                  ? t('No files')
                  : t('Empty Bucket')}
          </p>
        ) : (
          model.treeRows.map((node) => (
            <div
              key={node.entry.path}
              aria-busy={model.treeDirectoryLoading[node.entry.path] ? 'true' : 'false'}
              title={explainProblem(model.treeDirectoryErrors[node.entry.path], language).text || undefined}
              style={model.treeRowStyle(node.depth)}
              className={clsx('malt-app__tree-row', {
                'is-active': node.entry.path === model.displayPath,
                'is-dir': node.entry.kind === 'dir',
                'is-file': node.entry.kind === 'file',
                'is-loading': Boolean(model.treeDirectoryLoading[node.entry.path]),
                'has-load-error': Boolean(model.treeDirectoryErrors[node.entry.path])
              })}
            >
              {node.entry.kind === 'dir' ? (
                <button
                  type="button"
                  disabled={model.interactionBusy}
                  aria-label={
                    model.treeDirectoryLoading[node.entry.path]
                      ? t('Loading {name}', { name: node.entry.name })
                      : model.treeDirectoryErrors[node.entry.path]
                        ? t('Retry loading {name}', { name: node.entry.name })
                        : node.expanded
                          ? t('Collapse folder')
                          : t('Expand folder')
                  }
                  className="malt-app__tree-toggle"
                  onClick={(event) => {
                    model.toggleTreeDirectory(node.entry)
                  }}
                >
                  {model.treeDirectoryLoading[node.entry.path] ? (
                    <svg viewBox="0 0 16 16" width="16" height="16" className="malt-app__tree-spinner">
                      <circle
                        cx="8"
                        cy="8"
                        r="5.5"
                        fill="none"
                        stroke="currentColor"
                        strokeWidth="1.5"
                        strokeDasharray="24 12"
                      />
                    </svg>
                  ) : (
                    <svg
                      viewBox="0 0 16 16"
                      width="16"
                      height="16"
                      className={clsx('malt-app__octicon', { 'is-expanded': node.expanded })}
                    >
                      <path d="M6.22 3.22a.75.75 0 0 1 1.06 0l4.25 4.25a.75.75 0 0 1 0 1.06l-4.25 4.25a.75.75 0 1 1-1.06-1.06L9.94 8 6.22 4.28a.75.75 0 0 1 0-1.06Z" />
                    </svg>
                  )}
                </button>
              ) : (
                <span aria-hidden="true" className="malt-app__tree-toggle-spacer" />
              )}
              <button
                type="button"
                disabled={model.interactionBusy}
                className="malt-app__tree-link"
                onClick={(event) => {
                  model.openEntry(node.entry)
                }}
              >
                <span
                  aria-hidden="true"
                  className={clsx('malt-app__file-icon', {
                    'is-dir': node.entry.kind === 'dir',
                    'is-file': node.entry.kind === 'file'
                  })}
                >
                  {node.entry.kind === 'dir' ? (
                    <svg viewBox="0 0 16 16" width="16" height="16" className="malt-app__octicon">
                      <path d="M1.75 1A1.75 1.75 0 0 0 0 2.75v10.5C0 14.216.784 15 1.75 15h12.5A1.75 1.75 0 0 0 16 13.25v-8.5A1.75 1.75 0 0 0 14.25 3H7.5a.25.25 0 0 1-.2-.1l-.9-1.2A1.75 1.75 0 0 0 5 1Zm0 1.5H5c.079 0 .153.037.2.1l.9 1.2c.331.441.85.7 1.4.7h6.75a.25.25 0 0 1 .25.25v8.5a.25.25 0 0 1-.25.25H1.75a.25.25 0 0 1-.25-.25V2.75a.25.25 0 0 1 .25-.25Z" />
                    </svg>
                  ) : node.entry.kind === 'file' ? (
                    <svg viewBox="0 0 16 16" width="16" height="16" className="malt-app__octicon">
                      <path d="M2 1.75C2 .784 2.784 0 3.75 0h6.586c.464 0 .909.184 1.237.513l2.914 2.914c.329.328.513.773.513 1.237v9.586A1.75 1.75 0 0 1 13.25 16h-9.5A1.75 1.75 0 0 1 2 14.25Zm1.75-.25a.25.25 0 0 0-.25.25v12.5c0 .138.112.25.25.25h9.5a.25.25 0 0 0 .25-.25V6h-2.75A1.75 1.75 0 0 1 9 4.25V1.5Zm6.75.062V4.25c0 .138.112.25.25.25h2.688Z" />
                    </svg>
                  ) : (
                    <svg viewBox="0 0 16 16" width="16" height="16" className="malt-app__octicon">
                      <circle cx="8" cy="8" r="5.25" fill="none" stroke="currentColor" strokeWidth="1.5" />
                    </svg>
                  )}
                </span>
                <span className="malt-app__tree-name">{node.entry.name}</span>
              </button>
            </div>
          ))
        )}
      </div>
    </aside>
  )
})
