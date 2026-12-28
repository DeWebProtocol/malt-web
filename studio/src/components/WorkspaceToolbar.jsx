import React, { Fragment } from 'react'
import clsx from 'clsx'
import { observer } from 'mobx-react-lite'
import ConsoleIcon from './ConsoleIcon.jsx'
import BucketBranches from './BucketBranches.jsx'
import { createReleaseWriter } from '../apps/release-root.mjs'
export default observer(function WorkspaceToolbar({ model }) {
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
  return (
    <div className="malt-app__repo-bar malt-app__crumbbar">
      {!model.appMode ? (
        <button
          type="button"
          aria-label="Toggle file tree"
          aria-controls="file-tree"
          aria-expanded={model.treeOpen}
          className="tree-toggle icon-tool"
          onClick={(event) => {
            model.treeOpen = !model.treeOpen
          }}
        >
          <ConsoleIcon name="tree" />
        </button>
      ) : null}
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
        root={model.root}
        conflict={model.uploadResult?.gatewayPush?.branch?.name || model.savedConflicts[0]?.name}
        conflictCount={model.savedConflicts.length}
        writable={model.canWriteBucket}
        createWriter={createReleaseWriter}
      />
      <span className="file-heading-spacer" />
      {model.appSession ? (
        <Fragment>
          <span className="installed-app">
            {model.appSession.pkg.manifest.name}
            {' · '}
            {model.appSession.pkg.manifest.version}
          </span>
          {model.appSession.source === 'local' ? (
            <Fragment>
              <span className="local-label">
                {'Local · '}
                {model.localEditing && !model.previewNeedsData ? 'Editing' : 'Preview'}
              </span>
              {model.appWritable && !model.localEditing ? (
                <button type="button" disabled={model.appBusy} onClick={model.enablePreviewEdits}>
                  Enable edits
                </button>
              ) : null}
              {model.localEditing && model.previewNeedsData ? (
                <button type="button" disabled={model.appBusy} onClick={model.initializePreview}>
                  Initialize test data
                </button>
              ) : null}
              <button type="button" disabled={model.appBusy} onClick={model.stopPreview}>
                Close preview
              </button>
            </Fragment>
          ) : (
            <Fragment>
              {model.appWritable && model.appSession.source === 'store' ? (
                <button
                  type="button"
                  disabled={model.appBusy || model.appEditing}
                  onClick={model.openAppInstaller}
                >
                  {model.appSession.update ? 'Update to ' + model.appSession.update.manifest.version : 'Versions'}
                </button>
              ) : null}
              <button
                type="button"
                disabled={model.appBusy || model.appEditing}
                onClick={() => model.switchWorkspaceView(true)}
              >
                Files
              </button>
            </Fragment>
          )}
        </Fragment>
      ) : model.showFiles && !model.currentPath && !model.previewView ? (
        <button
          type="button"
          disabled={model.appLocked}
          onClick={() => model.switchWorkspaceView(false)}
        >
          Open app
        </button>
      ) : model.localTarget ? (
        <button type="button" onClick={model.openAppInstaller}>
          Local preview
        </button>
      ) : null}
      <button
        title={model.appMode ? 'Refresh app' : 'Refresh files'}
        type="button"
        disabled={model.interactionBusy || model.hasLocalChanges}
        onClick={model.refreshBucketHead}
        className="icon-tool"
      >
        <ConsoleIcon name="refresh" />
        <span className="malt-app__sr-only">{model.appMode ? 'Refresh app' : 'Refresh files'}</span>
      </button>
      {!model.appMode ? (
        <button
          type="button"
          aria-controls="verification-panel"
          aria-expanded={model.proofOpen}
          title={model.proofVerificationLabel(model.proofView)}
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
                ? 'Writer verified'
                : 'Proof verified'
              : model.proofView?.verification?.valid === false
                ? 'Invalid proof'
                : 'Proof'}
          </span>
        </button>
      ) : null}
      {!model.appMode && model.canWriteBucket && !model.previewView ? (
        <div className="malt-app__crumb-actions">
          <button type="button" disabled={model.interactionBusy} onClick={model.beginFolderCreate}>
            <ConsoleIcon name="folder" />
            {'New folder '}
          </button>
          <input
            ref={bindFilePicker}
            type="file"
            hidden
            multiple
            aria-label="Choose files to upload"
            onChange={model.chooseFiles}
          />
          <button
            type="button"
            disabled={model.interactionBusy}
            onClick={model.showFileChooser}
            className="primary"
          >
            <ConsoleIcon name="upload" />
            {'Upload files '}
          </button>
        </div>
      ) : null}
    </div>
  )
})
