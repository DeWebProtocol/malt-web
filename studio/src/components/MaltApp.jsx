import Problem from './Problem.jsx'
import { useText, useLocale } from '../i18n.js'
import React, { Fragment } from 'react'
import clsx from 'clsx'
import { observer } from 'mobx-react-lite'
import AppHost from './AppHost.jsx'
import AppReview from './AppReview.jsx'
import { useModel } from '../state/store.js'
import { createMaltAppModel } from './MaltAppModel.js'
import Login from './Login.jsx'
import Topbar from './Topbar.jsx'
import AccountSettings from './AccountSettings.jsx'
import Administration from './Administration.jsx'
import AppStore from './AppStore.jsx'
import Buckets from './Buckets.jsx'
import FileTree from './FileTree.jsx'
import WorkspaceToolbar from './WorkspaceToolbar.jsx'
import AppNotices from './AppUpdateNotice.jsx'
import InstallDialog from './InstallDialog.jsx'
import DirectoryTools from './DirectoryTools.jsx'
import FilePreview from './FilePreview.jsx'
import Directory from './Directory.jsx'
import UploadResult from './UploadResult.jsx'

const ConnectionNotices = observer(function ConnectionNotices({ model }) {
  const t = useText()
  return (
    <>
      {model.filOneDegraded ? (
        <p role="status" className="malt-app__bucket-status">
          {t('Fil One storage is experiencing problems. The Gateway is retrying synchronization.')}
        </p>
      ) : null}
      {model.headConnectionStatus ? (
        <p role="status" className="malt-app__bucket-status">{t(model.headConnectionStatus)}</p>
      ) : null}
      {model.branchSyncError ? (
        <p role="status" className="malt-app__bucket-status">{t(model.branchSyncError)}</p>
      ) : null}
    </>
  )
})

export default observer(function MaltApp(props) {
  const t = useText()
  const language = useLocale()
  React.useLayoutEffect(() => { document.documentElement.lang = language }, [language])
  const model = useModel(createMaltAppModel, props)
  const inApp = model.appMode && !model.accountPanel && !model.bucketPickerOpen
  if (model.restoringSession && !model.signedIn) {
    return (
      <main className="malt-app malt-app__startup" aria-label="MALT Studio">
        <img src={new URL('../assets/malt-mark.svg', import.meta.url).href} width="42" height="42" alt="" />
        <span role="status">{t('Opening Studio…')}</span>
        <button type="button" onClick={model.skipSessionRestore}>
          {model.authView === 'register' ? t('Continue to registration') : t('Continue to sign in')}
        </button>
      </main>
    )
  }
  return (
    <>
      <section
        aria-label={t('MALT app')}
        className={clsx('malt-app', { 'is-login': !model.signedIn, 'is-dropping': model.dropActive })}
      >
        {!model.signedIn ? (
          <Login model={model} />
        ) : (
          <Fragment>
            <Topbar model={model} />
            {!inApp ? <ConnectionNotices model={model} /> : null}
            {model.accountPanel === 'profile' ? (
              <AccountSettings model={model} />
            ) : model.accountPanel === 'console' && model.isAdmin ? (
              <Administration model={model} />
            ) : model.accountPanel === 'app-store' ? (
              <AppStore model={model} />
            ) : model.bucketPickerOpen ? (
              <Buckets model={model} />
            ) : null}
            <div
              style={model.dropActive ? undefined : { display: 'none' }}
              aria-live="polite"
              className="malt-app__dropzone"
            >
              <strong>{t('Drop files or folders')}</strong>
              <span>{model.root ? t('Target: {name}', { name: model.currentLabel }) : t('Target: new root')}</span>
            </div>
            {model.selectedBucket && !model.accountPanel && !model.bucketPickerOpen ? (
              <main className={clsx('malt-app__main', { 'app-open': model.appMode })}>
                {!model.appMode ? <FileTree model={model} /> : null}
                <section
                  aria-label={model.appMode ? t('Application') : t('Current directory')}
                  className="malt-app__content"
                >
                  <div className="workspace-notices">
                    {inApp ? <ConnectionNotices model={model} /> : null}
                    {model.newerHeadAvailable && !model.pendingPush &&
                    (!inApp || !model.localHead || model.headSyncError || model.hasLocalChanges) ? (
                      <div role="status" className="malt-app__bucket-status">
                        {!model.localHead && !model.headSyncError ? (
                          <span>{t('Viewing a saved copy. Changes are disabled.')}</span>
                        ) : model.headSyncError ? (
                          <span>{t(model.headSyncError)}</span>
                        ) : model.hasLocalChanges ? (
                          <span>{t('A newer Bucket version is available. Your edits keep their original base.')}</span>
                        ) : model.mayFollowHead ? (
                          <span>{t('Verifying the latest version…')}</span>
                        ) : (
                          <span>{t('A newer Bucket version is available. This version stays open until you refresh.')}</span>
                        )}
                        {!model.mayFollowHead || model.headSyncError ? (
                          <button
                            type="button"
                            disabled={model.interactionBusy || model.hasLocalChanges}
                            onClick={model.refreshBucketHead}
                          >
                            {model.localHead ? t('Refresh to latest') : t('Return to main')}
                          </button>
                        ) : null}
                      </div>
                    ) : null}
                    {model.error ? (
                      <p className="malt-app__error" role="alert">
                        <Problem message={model.error} />
                        {inApp ? <button type="button" onClick={() => { model.error = '' }}>{t('Dismiss')}</button> : null}
                      </p>
                    ) : null}
                    {model.pendingPush && !model.writeActivityPending ? (
                      <p role="status" className="malt-app__status-line">
                        {model.dismissPushID === model.pendingPush.pushID ? (
                          <Fragment>
                            {
                              ' ' + t('Stop retrying? Check main and branches before repeating the change. This cannot undo an accepted push.') + ' '
                            }
                            <button
                              type="button"
                              onClick={(event) => {
                                model.dismissPushID = ''
                              }}
                            >
                              {t('Keep pending')}
                            </button>
                            <button
                              type="button"
                              disabled={model.interactionBusy}
                              onClick={model.dismissPendingPush}
                              className="malt-app__danger-button"
                            >
                              {t('Stop retrying')}
                            </button>
                          </Fragment>
                        ) : (
                          <Fragment>
                            {model.bucketHead?.commit_id &&
                            model.bucketHead.commit_id === model.pendingPush.retryState.signed?.id &&
                            model.bucketHead.root === model.pendingPush.candidateRoot
                              ? t('The Gateway reports this commit on main. Retry push to verify the receipt before reloading.') + ' '
                              : t('Publication is unconfirmed. Retry push to check the original submission before reloading.') + ' '}
                            <button
                              type="button"
                              disabled={model.interactionBusy || !model.canWriteBucket}
                              onClick={model.retryPendingPush}
                            >
                              {t('Retry push')}
                            </button>
                            <button
                              type="button"
                              disabled={model.interactionBusy}
                              onClick={(event) => {
                                model.dismissPushID = model.pendingPush.pushID
                              }}
                            >
                              {t('Dismiss retry')}
                            </button>
                          </Fragment>
                        )}
                      </p>
                    ) : model.queuedWriteIntentCount && !model.writeActivityPending ? (
                      <p className="malt-app__status-line">
                        {t('{count} pending changes in this tab.', { count: model.queuedWriteIntentCount })}{' '}
                        <button
                          type="button"
                          disabled={model.interactionBusy || !model.canWriteBucket}
                          onClick={model.retryChanges}
                        >
                          {t('Retry changes')}
                        </button>
                      </p>
                    ) : null}
                    {model.failedWriteIntents.map((intent) => (
                      <p key={intent.id} role="alert" className="malt-app__error">
                        {intent.atomicGroup ? (
                          <Fragment>
                            {t('Could not save app changes.') + ' '}
                            <Problem message={intent.failure} />
                          </Fragment>
                        ) : (
                          <Fragment>
                            {t(intent.kind === 'put-file' ? 'Failed to upload “{path}”' : intent.kind === 'delete-path'
                              ? 'Failed to delete “{path}”' : 'Failed to create “{path}”', { path: intent.path })}
                            {' — '}
                            <Problem message={intent.failure} />
                            {'. '}
                          </Fragment>
                        )}
                        <button
                          type="button"
                          onClick={(event) => {
                            model.cancelFailedWrite(intent.id)
                          }}
                        >
                          {intent.atomicGroup ? t('Cancel app changes') : t('Cancel failed change')}
                        </button>
                      </p>
                    ))}
                    {!model.appMode && model.operationStatusMessage && !model.writeActivityPending ? (
                      <p
                        role="status"
                        aria-live="polite"
                        aria-busy={model.writeActivityPending ? 'true' : 'false'}
                        className={clsx('malt-app__status-line', {
                          'malt-app__operation-status': model.writeActivityPending
                        })}
                      >
                        {t(model.operationStatusMessage)}
                      </p>
                    ) : null}
                    {model.appSession?.approved ? (
                      <AppNotices key={model.selectedBucket.id} model={model} />
                    ) : null}
                  </div>
                  <WorkspaceToolbar model={model} />
                  {!model.appMode && model.readStatus && (model.entries.length || model.previewView) ? (
                    <p role="status" className="malt-app__status-line">{t(model.readStatus)}</p>
                  ) : null}
                  {model.appInstaller ? <InstallDialog model={model} /> : null}
                  {model.appSession?.approved ? (
                    <AppHost
                      key={JSON.stringify([model.baseURL, model.account?.id, model.selectedBucket.id,
                        model.approvalIdentity(model.appSession)])}
                      selectedRoot={model.root}
                      headRoot={model.localHead?.root}
                      revision={JSON.stringify([model.localHead?.commit_id, model.localHead?.revision])}
                      session={model.appSession}
                      name={model.selectedBucket.name}
                      busy={model.appBusy}
                      writable={model.sessionWritable}
                      status={t(model.appStatus)}
                      commit={model.commitApp}
                      onEditing={(event) => {
                        model.appEditing = event
                      }}
                    />
                  ) : model.appSession ? (
                    <div className="app-consent">
                      <h2>{t('Review app access')}</h2>
                      <p>{t('This release has not been approved for this Bucket in this browser.')}</p>
                      <AppReview release={model.appSession} />
                      <button type="button" disabled={model.appBusy} onClick={model.trustApp} className="primary">
                        {t('Trust and open')}
                      </button>
                    </div>
                  ) : model.appMode ? (
                    <p role="status" className="malt-app__status-line">
                      {model.appInstalling ? t('Installing application…') : t('Verifying application…')}
                    </p>
                  ) : (
                    <Fragment>
                      <DirectoryTools model={model} />
                      {model.folderCreateOpen ? (
                        <div
                          className="malt-app__folder-create-backdrop"
                          onMouseDown={(event) => {
                            if (event.target !== event.currentTarget) return
                            model.cancelFolderCreate(event)
                          }}
                        >
                          <form
                            role="dialog"
                            aria-modal="true"
                            aria-labelledby="malt-new-folder-title"
                            aria-describedby="malt-new-folder-help"
                            className="malt-app__folder-create"
                            onSubmit={(event) => {
                              event.preventDefault()
                              model.submitFolderCreate(event)
                            }}
                            onKeyDown={(event) => {
                              if (event.key !== 'Escape') return
                              event.stopPropagation()
                              event.preventDefault()
                              model.cancelFolderCreate(event)
                            }}
                          >
                            <div className="malt-app__folder-create-head">
                              <span aria-hidden="true" className="malt-app__folder-create-icon">
                                <svg viewBox="0 0 16 16" width="18" height="18" className="malt-app__octicon">
                                  <path d="M1.75 1A1.75 1.75 0 0 0 0 2.75v10.5C0 14.216.784 15 1.75 15h12.5A1.75 1.75 0 0 0 16 13.25v-8.5A1.75 1.75 0 0 0 14.25 3H7.5a.25.25 0 0 1-.2-.1l-.9-1.2A1.75 1.75 0 0 0 5 1Zm0 1.5H5c.079 0 .153.037.2.1l.9 1.2c.331.441.85.7 1.4.7h6.75a.25.25 0 0 1 .25.25v8.5a.25.25 0 0 1-.25.25H1.75a.25.25 0 0 1-.25-.25V2.75a.25.25 0 0 1 .25-.25Z" />
                                </svg>
                              </span>
                              <div className="malt-app__folder-create-title">
                                <strong id="malt-new-folder-title">{t('New folder')}</strong>
                                <span>
                                  {t('Inside') + ' '}
                                  <code>{model.currentLabel}</code>
                                </span>
                              </div>
                              <button
                                type="button"
                                disabled={model.interactionBusy}
                                aria-label={t('Close new folder form')}
                                title={t('Close')}
                                onClick={model.cancelFolderCreate}
                                className="malt-app__folder-create-close"
                              >
                                <svg
                                  viewBox="0 0 16 16"
                                  width="16"
                                  height="16"
                                  aria-hidden="true"
                                  className="malt-app__octicon"
                                >
                                  <path d="M3.72 3.72a.75.75 0 0 1 1.06 0L8 6.94l3.22-3.22a.75.75 0 1 1 1.06 1.06L9.06 8l3.22 3.22a.75.75 0 1 1-1.06 1.06L8 9.06l-3.22 3.22a.75.75 0 0 1-1.06-1.06L6.94 8 3.72 4.78a.75.75 0 0 1 0-1.06Z" />
                                </svg>
                              </button>
                            </div>
                            <label htmlFor="malt-new-folder-name">
                              <span>{t('Folder name')}</span>
                              <input
                                id="malt-new-folder-name"
                                ref={model.folderNameInputRef}
                                type="text"
                                autoComplete="off"
                                maxLength="255"
                                placeholder={t('e.g. docs')}
                                aria-describedby="malt-new-folder-help"
                                disabled={model.interactionBusy}
                                required
                                value={model.folderNameDraft}
                                onChange={(event) => {
                                  model.folderNameDraft = event.currentTarget.value
                                }}
                              />
                            </label>
                            <p id="malt-new-folder-help" className="malt-app__folder-create-help">
                              {
                                ' ' + t('Use one name only. You can open the new folder and create another folder inside it.') + ' '
                              }
                            </p>
                            <div className="malt-app__folder-create-actions">
                              <button
                                type="button"
                                disabled={model.interactionBusy}
                                onClick={model.cancelFolderCreate}
                              >
                                {' ' + t('Cancel') + ' '}
                              </button>
                              <button
                                type="submit"
                                disabled={model.interactionBusy}
                                className="malt-app__folder-create-submit"
                              >
                                {model.busy ? t('Creating…') : t('Create folder')}
                              </button>
                            </div>
                          </form>
                        </div>
                      ) : null}
                      {model.entryDeleteTarget ? (
                        <div
                          className="malt-app__folder-create-backdrop"
                          onMouseDown={(event) => {
                            if (event.target !== event.currentTarget) return
                            model.cancelEntryDelete(event)
                          }}
                        >
                          <form
                            role="dialog"
                            aria-modal="true"
                            aria-labelledby="malt-delete-entry-title"
                            className="malt-app__folder-create malt-app__delete-confirm"
                            onSubmit={(event) => {
                              event.preventDefault()
                              model.submitEntryDelete(event)
                            }}
                            onKeyDown={(event) => {
                              if (event.key !== 'Escape') return
                              event.stopPropagation()
                              event.preventDefault()
                              model.cancelEntryDelete(event)
                            }}
                          >
                            <div className="malt-app__folder-create-head">
                              <div className="malt-app__folder-create-title">
                                <strong id="malt-delete-entry-title">
                                  {t(model.entryDeleteTarget.kind === 'dir' ? 'Delete folder?' : 'Delete file?')}
                                </strong>
                                <span>
                                  <code>/{model.entryDeleteTarget.path}</code>
                                </span>
                              </div>
                              <button
                                type="button"
                                disabled={model.interactionBusy}
                                aria-label={t('Close delete confirmation')}
                                onClick={model.cancelEntryDelete}
                                className="malt-app__folder-create-close"
                              >
                                {' × '}
                              </button>
                            </div>
                            {model.entryDeleteTarget.kind === 'dir' ? (
                              <p>
                                {
                                  ' ' + t('The folder and every item inside it will be removed from the new main version.') + ' '
                                }
                              </p>
                            ) : (
                              <p>{t('The file will be removed from the new main version.')}</p>
                            )}
                            <p>{t('Earlier immutable Bucket history is retained.')}</p>
                            <div className="malt-app__folder-create-actions">
                              <button
                                type="button"
                                disabled={model.interactionBusy}
                                onClick={model.cancelEntryDelete}
                              >
                                {t('Cancel')}
                              </button>
                              <button
                                type="submit"
                                disabled={model.interactionBusy}
                                className="malt-app__danger-button"
                              >
                                {model.busy
                                  ? t('Deleting…')
                                  : t(model.entryDeleteTarget.kind === 'dir' ? 'Delete folder' : 'Delete file')}
                              </button>
                            </div>
                          </form>
                        </div>
                      ) : null}
                      {model.previewView && model.preview ? (
                        <FilePreview model={model} />
                      ) : (
                        <Directory model={model} />
                      )}
                    </Fragment>
                  )}
                  {!model.appMode && model.uploadResult && !model.uploadResult.selected && !model.writeActivityPending ? <UploadResult model={model} /> : null}
                </section>
              </main>
            ) : null}
          </Fragment>
        )}
        <Fragment>
          {!model.appMode && model.uploadSuccessToast ? (
            <div role="status" aria-live="polite" aria-atomic="true" className="malt-app__success-toast">
              <svg viewBox="0 0 16 16" width="16" height="16" aria-hidden="true">
                <path d="M8 16A8 8 0 1 0 8 0a8 8 0 0 0 0 16Zm3.78-9.72-4.25 4.25a.75.75 0 0 1-1.06 0L4.22 8.28a.75.75 0 0 1 1.06-1.06L7 8.94l3.72-3.72a.75.75 0 0 1 1.06 1.06Z" />
              </svg>
              <span>{t(model.uploadSuccessToast)}</span>
            </div>
          ) : null}
        </Fragment>
      </section>
    </>
  )
})
