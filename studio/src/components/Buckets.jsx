import React from 'react'
import { observer } from 'mobx-react-lite'
import BucketCollection from './BucketCollection.jsx'
import BucketIcon from './BucketIcon.jsx'
import ConsoleIcon from './ConsoleIcon.jsx'
import AppPicker from './AppPicker.jsx'

const LayoutField = observer(function LayoutField({ model, editing = false }) {
  const locked = editing && !model.canChangeBucketLayout(model.settingsBucket)
  const value = locked ? model.settingsBucket?.layout : model.bucketLayoutDraft
  return (
    <label>
      Layout
      <select
        aria-label="Layout"
        disabled={model.interactionBusy || locked}
        required
        value={value}
        onChange={(event) => { model.bucketLayoutDraft = event.currentTarget.value }}
      >
        <option value={model.unixFSLayoutRootedV1}>Hierarchical</option>
        <option value={model.unixFSLayoutFlatV1}>Flat</option>
      </select>
      <small>
        {locked
          ? 'Layout is locked. Only unused Buckets with no uploads or history can change layouts.'
          : value === model.unixFSLayoutRootedV1
            ? 'Each folder stores its own files and subfolders.'
            : 'One index stores the full path of every file and folder.'}
      </small>
    </label>
  )
})

export default observer(function Buckets({ model }) {
  return (
    <section aria-label="Buckets" className="malt-app__settings malt-app__bucket-picker">
      <div className="collection">
        <div className="collection-title">
          <h1>
            {'Your Buckets '}
            <span>{model.buckets.length}</span>
          </h1>
          <div className="collection-actions">
            <button
              type="button"
              title="Refresh list"
              disabled={model.interactionBusy}
              onClick={model.refreshBuckets}
              className="icon-tool"
            >
              <ConsoleIcon name="refresh" />
              <span className="malt-app__sr-only">Refresh list</span>
            </button>
            <button
              type="button"
              disabled={model.interactionBusy}
              onClick={model.beginBucketCreate}
              className="primary"
            >
              <ConsoleIcon name="plus" />
              {'Create Bucket '}
            </button>
            {model.selectedBucket ? (
              <button
                type="button"
                title="Return to files"
                disabled={model.interactionBusy}
                onClick={model.closeBucketPicker}
                className="icon-tool"
              >
                <ConsoleIcon name="close" />
                <span className="malt-app__sr-only">Close</span>
              </button>
            ) : null}
          </div>
        </div>
        <div aria-label="Account storage summary" className="storage-band">
          <span className="storage-icon">
            <ConsoleIcon name="disk" size={23} />
          </span>
          <div className="usage-copy">
            <strong>Account storage</strong>
            <span>
              {model.formatStorage(model.account?.used_bytes || 0)}
              {' of '}
              {model.formatStorage(model.account?.quota_bytes || 0)}
              {' used'}
            </span>
          </div>
          <div aria-hidden="true" className="storage-track">
            <i style={{ width: model.bucketUsagePercent(model.account) + '%' }} />
          </div>
          <span className="usage-number">{Math.round(model.bucketUsagePercent(model.account))}%</span>
          <div className="plan-label">
            <span>Plan</span>
            <strong>{model.formatTier(model.account?.tier)}</strong>
            {model.isAdmin ? (
              <button type="button" disabled={model.interactionBusy} onClick={model.openConsole}>
                Change plan
              </button>
            ) : null}
          </div>
        </div>
        {model.error && !model.bucketCreateOpen && !model.bucketSettingsID ? (
          <p role="alert" className="malt-app__error">
            {model.error}
          </p>
        ) : null}
        {model.bucketCreateOpen || model.bucketSettingsID ? (
          <dialog
            ref={model.editorDialogRef}
            aria-label={model.bucketCreateOpen ? 'Create Bucket' : 'Bucket settings'}
            className="bucket-dialog"
            onCancel={(event) => {
              event.preventDefault()
              !model.interactionBusy &&
                (model.bucketDeleteID ? model.cancelBucketDelete() : model.closeBucketEditor())
            }}
          >
            {model.error ? (
              <p role="alert" className="malt-app__error">
                {model.error}
              </p>
            ) : null}
            {model.bucketCreateOpen ? (
              <form
                className="malt-app__bucket-editor"
                onSubmit={(event) => {
                  event.preventDefault()
                  model.submitBucketCreate(event)
                }}
              >
                <div>
                  <h3>Create Bucket</h3>
                  <p>Buckets share your account storage by default. You can set a separate limit now or later.</p>
                </div>
                <label>
                  {' Name '}
                  <input
                    autoFocus
                    placeholder="Bucket name"
                    disabled={model.interactionBusy}
                    maxLength="256"
                    required
                    value={model.bucketNameDraft}
                    onChange={(event) => {
                      model.bucketNameDraft = event.currentTarget.value
                    }}
                  />
                </label>
                <div>
                  <div role="group" aria-label="Bucket application" className="bucket-template">
                    <button
                      type="button"
                      aria-pressed={model.bucketTemplate === 'files'}
                      disabled={model.interactionBusy}
                      onClick={(event) => {
                        model.bucketTemplate = 'files'
                        model.appChoice = null
                      }}
                    >
                      <ConsoleIcon name="folder" />
                      {' Files '}
                    </button>
                    <button
                      type="button"
                      aria-pressed={model.bucketTemplate === 'apps'}
                      disabled={model.interactionBusy}
                      onClick={(event) => {
                        model.bucketTemplate = 'apps'
                      }}
                    >
                      <ConsoleIcon name="grid" />
                      {' Apps '}
                    </button>
                  </div>
                  {model.bucketTemplate === 'apps' ? (
                    <AppPicker
                      disabled={model.interactionBusy}
                      modelValue={model.appChoice}
                      onUpdateModelValue={(next) => {
                        model.appChoice = next
                      }}
                    />
                  ) : null}
                  {model.bucketTemplate === 'apps' && !model.interactionBusy ? (
                    <a href="?app=obsidian" target="_blank" rel="noopener noreferrer" className="desktop-obsidian">
                      <strong>Obsidian ↗</strong>
                      <span>Encrypted vaults · Open with MALT Sync for desktop</span>
                    </a>
                  ) : null}
                </div>
                <label>
                  {' Storage limit '}
                  <select
                    disabled={model.interactionBusy}
                    required
                    value={model.bucketQuotaDraft}
                    onChange={(event) => {
                      model.bucketQuotaDraft = Number(event.currentTarget.value)
                    }}
                  >
                    <option value={0}>Account quota only</option>
                    {model.bucketCapacityOptions.map((capacity) => (
                      <option key={capacity} value={capacity}>
                        {model.formatStorage(capacity)}
                      </option>
                    ))}
                  </select>
                </label>
                <LayoutField model={model} />
                <div className="malt-app__button-row">
                  <button
                    type="submit"
                    disabled={model.interactionBusy || (model.bucketTemplate === 'apps' && !model.appChoice)}
                  >
                    {model.bucketTemplate === 'apps' && model.appChoice?.source === 'local'
                      ? 'Create & preview'
                      : 'Create'}
                  </button>
                  <button type="button" disabled={model.interactionBusy} onClick={model.closeBucketEditor}>
                    Cancel
                  </button>
                </div>
              </form>
            ) : null}
            {model.bucketSettingsID && !model.bucketDeleteID ? (
              <form
                className="malt-app__bucket-editor"
                onSubmit={(event) => {
                  event.preventDefault()
                  model.submitBucketSettings(event)
                }}
              >
                <div>
                  <h3>Bucket settings</h3>
                  <strong>{model.settingsBucket?.name}</strong>
                  <code>{model.bucketSettingsID}</code>
                  <p>The account quota remains the overall storage limit across all Buckets.</p>
                </div>
                <label>
                  {' Storage limit '}
                  <select
                    disabled={model.interactionBusy || !model.canManageBucket(model.settingsBucket)}
                    required
                    value={model.bucketSettingsQuotaDraft}
                    onChange={(event) => {
                      model.bucketSettingsQuotaDraft = Number(event.currentTarget.value)
                    }}
                  >
                    <option value={0}>Account quota only</option>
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
                    Save settings
                  </button>
                  <button type="button" disabled={model.interactionBusy} onClick={model.closeBucketEditor}>
                    Cancel
                  </button>
                </div>
                {model.canDeleteBucket(model.settingsBucket) ? (
                  <div className="malt-app__danger-zone">
                    <div>
                      <strong>Delete Bucket</strong>
                      <p>Access ends immediately. Immutable history and account storage charges are retained.</p>
                    </div>
                    <button
                      type="button"
                      disabled={model.interactionBusy}
                      className="malt-app__danger-button"
                      onClick={(event) => {
                        model.beginBucketDelete(model.settingsBucket)
                      }}
                    >
                      {' Delete Bucket '}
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
                      <strong id="malt-delete-bucket-title">Delete Bucket?</strong>
                      <span>This cannot be restored through the Console.</span>
                    </div>
                    <button
                      type="button"
                      disabled={model.interactionBusy}
                      aria-label="Close delete Bucket confirmation"
                      onClick={model.cancelBucketDelete}
                      className="malt-app__folder-create-close"
                    >
                      {' × '}
                    </button>
                  </div>
                  <p>
                    {
                      ' The Bucket will disappear from your list and become inaccessible. Immutable history remains retained, so account storage is not reclaimed automatically. '
                    }
                  </p>
                  <label>
                    <span>
                      {' Type '}
                      <code>{model.buckets.find((value) => value.id === model.bucketDeleteID)?.name}</code>
                      {' to confirm '}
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
                      Cancel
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
                      {model.busy ? 'Deleting…' : 'Delete Bucket'}
                    </button>
                  </div>
                </form>
              </div>
            ) : null}
          </dialog>
        ) : null}
        {model.bucketStatus &&
        model.bucketStatus !== model.bucketListStatus(model.buckets) &&
        !model.bucketStatus.startsWith('Observed ') ? (
          <p role="status" className="malt-app__status-line">
            {model.bucketStatus}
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
            onOpen={(bucket) =>
              bucket.encryption === 'e2ee' ? model.openEncryptedFiles(bucket) : model.selectBucket(bucket)
            }
          />
        ) : (
          <div className="empty-collection">
            <BucketIcon />
            <h2>No Buckets yet</h2>
            <p>Create a Bucket for your files or an app.</p>
            <button
              type="button"
              disabled={model.interactionBusy}
              onClick={model.beginBucketCreate}
              className="primary"
            >
              <ConsoleIcon name="plus" />
              {'Create Bucket '}
            </button>
          </div>
        )}
      </div>
    </section>
  )
})
