import Problem from './Problem.jsx'
import { useText } from '../i18n.js'
import React from 'react'
import { observer } from 'mobx-react-lite'
import ResolveBucket from './ResolveBucket.jsx'
import BucketPreferences from './BucketPreferences.jsx'
import BucketCollection from './BucketCollection.jsx'
import BucketIcon from './BucketIcon.jsx'
import ConsoleIcon from './ConsoleIcon.jsx'

const LayoutField = observer(function LayoutField({ model, editing = false }) {
  const t = useText()
  const locked = editing && !model.canChangeBucketLayout(model.settingsBucket)
  const value = locked ? model.settingsBucket?.layout : model.bucketLayoutDraft
  return (
    <label>
      {t('Layout')}
      <select
        aria-label={t('Layout')}
        disabled={model.interactionBusy || locked}
        required
        value={value}
        onChange={(event) => { model.bucketLayoutDraft = event.currentTarget.value }}
      >
        <option value={model.unixFSLayoutRootedV1}>{t('Hierarchical')}</option>
        <option value={model.unixFSLayoutFlatV1}>{t('Flat')}</option>
      </select>
      <small>
        {locked
          ? t('Layout is locked. Only unused Buckets with no uploads or history can change layouts.')
          : value === model.unixFSLayoutRootedV1
            ? t('Each folder stores its own files and subfolders.')
            : t('One index stores the full path of every file and folder.')}
      </small>
    </label>
  )
})

export default observer(function Buckets({ model }) {
  const t = useText()
  return (
    <section aria-label={t('Buckets')} className="malt-app__settings malt-app__bucket-picker">
      <div className="collection">
        <div className="collection-title">
          <h1>
            {t('Your Buckets')}{' '}
            <span>{model.buckets.length}</span>
          </h1>
          <div className="collection-actions">
            <button
              type="button"
              title={t('Refresh list')}
              disabled={model.interactionBusy}
              onClick={model.refreshBuckets}
              className="icon-tool"
            >
              <ConsoleIcon name="refresh" />
              <span className="malt-app__sr-only">{t('Refresh list')}</span>
            </button>
            <button
              type="button"
              disabled={model.interactionBusy}
              onClick={model.beginBucketCreate}
            >
              <ConsoleIcon name="plus" />
              {t('Create Bucket')}
            </button>
            <button type="button" disabled={model.interactionBusy} onClick={model.openAppStore}
              className="primary"
            >
              <ConsoleIcon name="grid" />
              {t('App Store')}
            </button>
          </div>
        </div>
        <div aria-label={t('Account storage summary')} className="storage-band">
          <span className="storage-icon">
            <ConsoleIcon name="disk" size={23} />
          </span>
          <div className="usage-copy">
            <strong>{t('Account storage')}</strong>
            <span>
              {t('{used} of {limit} used', {
                used: model.formatStorage(model.account?.used_bytes || 0),
                limit: model.formatStorage(model.account?.quota_bytes || 0)
              })}
            </span>
          </div>
          <div aria-hidden="true" className="storage-track">
            <i style={{ width: model.bucketUsagePercent(model.account) + '%' }} />
          </div>
          <span className="usage-number">{Math.round(model.bucketUsagePercent(model.account))}%</span>
          <div className="plan-label">
            <span>{t('Plan')}</span>
            <strong>{model.formatTier(model.account?.tier, model.account?.quota_bytes)}</strong>
            {model.isAdmin ? (
              <button type="button" disabled={model.interactionBusy} onClick={model.openConsole}>
                {t('Change plan')}
              </button>
            ) : null}
          </div>
        </div>
        {model.account && <ResolveBucket key={model.account.id} account={model.account.id}
          buckets={model.buckets.slice()} open={model.selectBucket} disabled={model.interactionBusy} />}
        {model.error && !model.bucketCreateOpen && !model.bucketSettingsID ? (
          <p role="alert" className="malt-app__error">
            <Problem message={model.error} />
          </p>
        ) : null}
        {model.bucketCreateOpen || model.bucketSettingsID ? (
          <dialog
            ref={model.editorDialogRef}
            aria-label={t(model.bucketCreateOpen ? 'Create Bucket' : 'Bucket settings')}
            className="bucket-dialog"
            onCancel={(event) => {
              event.preventDefault()
              !model.interactionBusy &&
                (model.bucketDeleteID ? model.cancelBucketDelete() : model.closeBucketEditor())
            }}
          >
            {model.error ? (
              <p role="alert" className="malt-app__error">
                <Problem message={model.error} />
              </p>
            ) : null}
            {model.bucketCreateOpen ? (
              <form
                className="malt-app__bucket-editor"
                onSubmit={(event) => {
                  event.preventDefault()
                  model.submitBucketCreate()
                }}
              >
                <div>
                  <h3>{t('Create Bucket')}</h3>
                  <p>{t('Buckets share your account storage by default. You can set a separate limit now or later.')}</p>
                </div>
                <label>
                  {t('Name')}
                  <input
                    autoFocus
                    placeholder={t('Bucket name')}
                    disabled={model.interactionBusy}
                    maxLength="256"
                    required
                    value={model.bucketNameDraft}
                    onChange={(event) => {
                      model.bucketNameDraft = event.currentTarget.value
                    }}
                  />
                </label>
                <label>
                  {t('Storage limit')}
                  <select
                    disabled={model.interactionBusy}
                    required
                    value={model.bucketQuotaDraft}
                    onChange={(event) => {
                      model.bucketQuotaDraft = Number(event.currentTarget.value)
                    }}
                  >
                    <option value={0}>{t('Account quota only')}</option>
                    {model.bucketCapacityOptions.map((capacity) => (
                      <option key={capacity} value={capacity}>
                        {model.formatStorage(capacity)}
                      </option>
                    ))}
                  </select>
                </label>
                <LayoutField model={model} />
                <div className="malt-app__button-row">
                  <button type="submit" disabled={model.interactionBusy}>{t('Create')}</button>
                  <button type="button" disabled={model.interactionBusy} onClick={model.closeBucketEditor}>
                    {t('Cancel')}
                  </button>
                </div>
              </form>
            ) : null}
            {model.settingsBucket?.role === 'owner' && model.account && model.bucketSettingsID && !model.bucketDeleteID &&
              <BucketPreferences key={model.account.id + ':' + model.bucketSettingsID}
                account={model.account.id} bucket={model.bucketSettingsID} />}
            {model.bucketSettingsID && !model.bucketDeleteID ? (
              <form
                className="malt-app__bucket-editor"
                onSubmit={(event) => {
                  event.preventDefault()
                  model.submitBucketSettings(event)
                }}
              >
                <div>
                  <h3>{t('Bucket settings')}</h3>
                  <strong>{model.settingsBucket?.name}</strong>
                  <code>{model.bucketSettingsID}</code>
                  <p>{t('The account quota remains the overall storage limit across all Buckets.')}</p>
                </div>
                <label>
                  {t('Storage limit')}
                  <select
                    disabled={model.interactionBusy || !model.canManageBucket(model.settingsBucket)}
                    required
                    value={model.bucketSettingsQuotaDraft}
                    onChange={(event) => {
                      model.bucketSettingsQuotaDraft = Number(event.currentTarget.value)
                    }}
                  >
                    <option value={0}>{t('Account quota only')}</option>
                    {model.bucketCapacityChoices(model.settingsBucket).map((capacity) => (
                      <option key={capacity} value={capacity}>
                        {model.formatStorage(capacity)}
                      </option>
                    ))}
                  </select>
                </label>
                <LayoutField model={model} editing />
                <div className="malt-app__button-row">
                  <button
                    type="submit"
                    disabled={model.interactionBusy || !model.canManageBucket(model.settingsBucket)}
                  >
                    {t('Save settings')}
                  </button>
                  <button type="button" disabled={model.interactionBusy} onClick={model.closeBucketEditor}>
                    {t('Cancel')}
                  </button>
                </div>
                {model.canDeleteBucket(model.settingsBucket) ? (
                  <div className="malt-app__danger-zone">
                    <div>
                      <strong>{t('Delete Bucket')}</strong>
                      <p>{t('Access ends immediately. Immutable history and account storage charges are retained.')}</p>
                    </div>
                    <button
                      type="button"
                      disabled={model.interactionBusy}
                      className="malt-app__danger-button"
                      onClick={(event) => {
                        model.beginBucketDelete(model.settingsBucket)
                      }}
                    >
                      {t('Delete Bucket')}
                    </button>
                  </div>
                ) : null}
              </form>
            ) : null}
            {model.bucketDeleteID ? (
              <div
                className="malt-app__folder-create-backdrop"
                onMouseDown={(event) => {
                  if (event.target !== event.currentTarget) return
                  model.cancelBucketDelete(event)
                }}
              >
                <form
                  role="dialog"
                  aria-modal="true"
                  aria-labelledby="malt-delete-bucket-title"
                  className="malt-app__folder-create malt-app__delete-confirm"
                  onSubmit={(event) => {
                    event.preventDefault()
                    model.submitBucketDelete(event)
                  }}
                  onKeyDown={(event) => {
                    if (event.key !== 'Escape') return
                    event.stopPropagation()
                    event.preventDefault()
                    model.cancelBucketDelete(event)
                  }}
                >
                  <div className="malt-app__folder-create-head">
                    <div className="malt-app__folder-create-title">
                      <strong id="malt-delete-bucket-title">{t('Delete Bucket?')}</strong>
                      <span>{t('This cannot be restored in Studio.')}</span>
                    </div>
                    <button
                      type="button"
                      disabled={model.interactionBusy}
                      aria-label={t('Close delete Bucket confirmation')}
                      onClick={model.cancelBucketDelete}
                      className="malt-app__folder-create-close"
                    >
                      {' × '}
                    </button>
                  </div>
                  <p>
                    {t('The Bucket will disappear from your list and become inaccessible. Immutable history remains retained, so account storage is not reclaimed automatically.')}
                  </p>
                  <label>
                    <span>
                      {t('Enter the Bucket name to confirm')}{' '}
                      <code>{model.buckets.find((value) => value.id === model.bucketDeleteID)?.name}</code>
                    </span>
                    <input
                      type="text"
                      autoComplete="off"
                      disabled={model.interactionBusy}
                      required
                      value={model.bucketDeleteNameDraft}
                      onChange={(event) => {
                        model.bucketDeleteNameDraft = event.currentTarget.value
                      }}
                    />
                  </label>
                  <div className="malt-app__folder-create-actions">
                    <button type="button" disabled={model.interactionBusy} onClick={model.cancelBucketDelete}>
                      {t('Cancel')}
                    </button>
                    <button
                      type="submit"
                      disabled={
                        model.interactionBusy ||
                        model.bucketDeleteNameDraft !==
                          model.buckets.find((value) => value.id === model.bucketDeleteID)?.name
                      }
                      className="malt-app__danger-button"
                    >
                      {t(model.busy ? 'Deleting…' : 'Delete Bucket')}
                    </button>
                  </div>
                </form>
              </div>
            ) : null}
          </dialog>
        ) : null}
        {model.bucketListNotice ? (
          <p role="status" className="malt-app__status-line">
            {t(model.bucketListNotice)}
          </p>
        ) : null}
        {model.buckets.length ? (
          <BucketCollection
            buckets={model.buckets}
            selected={model.bucketID}
            appBuckets={model.appBuckets}
            busy={model.interactionBusy}
            navigationBusy={model.navigationBusy}
            onSettings={model.beginBucketSettings}
            onFiles={(bucket) => model.selectBucket(bucket, { files: true })}
            onOpen={(bucket) =>
              bucket.encryption === 'e2ee' ? model.openEncryptedFiles(bucket) : model.selectBucket(bucket)
            }
          />
        ) : (
          <div className="empty-collection">
            <BucketIcon />
            <h2>{t('No Buckets yet')}</h2>
            <p>{t('Install an app from the App Store or create a Bucket for files.')}</p>
          </div>
        )}
      </div>
    </section>
  )
})
