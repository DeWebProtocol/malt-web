import { useText } from '../i18n.js'
import React, { Fragment } from 'react'
import clsx from 'clsx'
import { observer } from 'mobx-react-lite'
import ConsoleIcon from './ConsoleIcon.jsx'
import BucketBranches from './BucketBranches.jsx'
import { canMoveBinding, hasAppLayout } from '../apps/bucket.mjs'
import { canManageBucket } from '../lib/bucket-display.mjs'
import { createReleaseWriter } from '../apps/release-root.mjs'
export default observer(function WorkspaceToolbar({ model }) {
  const t = useText()
  const bindFilePicker = React.useCallback(
    (node) => {
      if (!node) return
      model.uploadInputRef(node)
      // A native file input's cancel event is not a dialog cancel event.
      const cancel = () => {
        model.choosingFiles = false
      }
      node.addEventListener('cancel', cancel)
      return () => {
        node.removeEventListener('cancel', cancel)
        model.uploadInputRef(null)
      }
    },
    [model]
  )
  if (model.appMode) {
    if (model.appSession?.source !== 'local') return null
    return (
      <div className="malt-app__repo-bar malt-app__crumbbar">
        <span className="installed-app">
          {model.appSession.pkg.manifest.name}
          {' · '}
          {model.appSession.pkg.manifest.version}
        </span>
        <span className="local-label">
          {t(model.localEditing && !model.previewNeedsData ? 'Local · Editing' : 'Local · Preview')}
        </span>
        {model.appWritable && !model.localEditing ? (
          <button type="button" disabled={model.appBusy} onClick={model.enablePreviewEdits}>
            {t('Enable edits')}
          </button>
        ) : null}
        {model.localEditing && model.previewNeedsData ? (
          <button type="button" disabled={model.appBusy} onClick={model.initializePreview}>
            {t('Initialize test data')}
          </button>
        ) : null}
        <button type="button" disabled={model.appBusy} onClick={model.stopPreview}>
          {t('Close preview')}
        </button>
      </div>
    )
  }
  const appFiles = model.showFiles && !model.currentPath && !model.previewView && hasAppLayout(model.entries)
  return (
    <div className="malt-app__repo-bar malt-app__crumbbar">
      <button
        type="button"
        aria-label={t('Toggle file tree')}
        aria-controls="file-tree"
        aria-expanded={model.treeOpen}
        className="tree-toggle icon-tool"
        onClick={(event) => {
          model.treeOpen = !model.treeOpen
        }}
      >
        <ConsoleIcon name="tree" />
      </button>
      <BucketBranches
        authorize={model.requireSession}
        key={model.selectedBucket.id}
        access={{
          baseURL: model.baseURL,
          bucketID: model.selectedBucket.id,
          apiKey: model.apiKey,
          layout: model.selectedBucket.layout
        }}
        loadBranches={model.loadBranches}
        openVersion={model.openVersion}
        selectionLocked={model.interactionBusy || model.hasLocalChanges}
        root={model.root}
        conflict={model.uploadResult?.gatewayPush?.branch?.name || model.savedConflicts[0]?.name}
        conflictCount={model.savedConflicts.length}
        writable={model.canWriteBucket}
        createWriter={createReleaseWriter}
      />
      <span className="file-heading-spacer" />
      {!model.currentPath && !model.previewView && canManageBucket(model.selectedBucket) &&
      model.appWritable && canMoveBinding(model.entries, true) ? (
        <button type="button" disabled={model.appLocked || model.hasLocalChanges || model.newerHeadAvailable}
          onClick={model.restoreApp}>
          {t('Restore app')}
        </button>
      ) : null}
      {appFiles ? (
        <Fragment>
          {model.appWritable && !model.newerHeadAvailable ? (
            <button type="button" disabled={model.appLocked} onClick={model.openAppVersions}>
              {t('App versions')}
            </button>
          ) : null}
          <button type="button" disabled={model.appLocked} onClick={() => model.switchWorkspaceView(false)}>
            {t('Open app')}
          </button>
        </Fragment>
      ) : model.localTarget ? (
        <button type="button" onClick={model.openAppInstaller}>
          {t('Local preview')}
        </button>
      ) : null}
      <button
        title={t('Refresh files')}
        type="button"
        disabled={model.interactionBusy || model.hasLocalChanges}
        onClick={model.refreshBucketHead}
        className="icon-tool"
      >
        <ConsoleIcon name="refresh" />
        <span className="malt-app__sr-only">{t('Refresh files')}</span>
      </button>
      <button
        type="button"
        aria-controls="verification-panel"
        aria-expanded={model.proofOpen}
        title={t(model.proofVerificationLabel(model.proofView))}
        className={clsx('proof-toggle', {
          valid: model.proofView?.verification?.valid,
          invalid: model.proofView?.verification?.valid === false
        })}
        onClick={(event) => {
          model.proofOpen = !model.proofOpen
        }}
      >
        <ConsoleIcon name="proof" />
        <span>
          {model.proofView?.verification?.valid
            ? model.proofView.authentication?.source === 'Writer ArcSet'
              ? t('Writer verified')
              : t('Proof verified')
            : model.proofView?.verification?.valid === false
              ? t('Invalid proof')
              : t('Proof')}
        </span>
      </button>
      {model.localHead && model.canWriteBucket && !model.previewView ? (
        <div className="malt-app__crumb-actions">
          <button type="button" disabled={model.interactionBusy} onClick={model.beginFolderCreate}>
            <ConsoleIcon name="folder" />
            {t('New folder') + ' '}
          </button>
          <input
            ref={bindFilePicker}
            type="file"
            hidden
            multiple
            aria-label={t('Choose files to upload')}
            onChange={model.chooseFiles}
          />
          <button
            type="button"
            disabled={model.interactionBusy}
            onClick={model.showFileChooser}
            className="primary"
          >
            <ConsoleIcon name="upload" />
            {t('Upload files') + ' '}
          </button>
        </div>
      ) : null}
    </div>
  )
})
