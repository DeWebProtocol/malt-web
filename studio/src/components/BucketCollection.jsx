import React from 'react'
import clsx from 'clsx'
import { observer } from 'mobx-react-lite'
import AppIcon from './AppIcon.jsx'
import BucketIcon from './BucketIcon.jsx'
import ConsoleIcon from './ConsoleIcon.jsx'
import './BucketCollection.css'
import { useModel } from '../state/store.js'
import { createBucketCollectionModel } from './BucketCollectionModel.js'

export default observer(function BucketCollection(props) {
  const model = useModel(createBucketCollectionModel, props)
  const emit = (event, bucket) => (event === 'open' ? props.onOpen(bucket) : props.onSettings(bucket))
  return (
    <>
      <div data-bucketcollection="" className="collection-bar">
        <label data-bucketcollection="" className="search-field">
          <ConsoleIcon name="search" />
          <input
            data-bucketcollection=""
            type="search"
            aria-label="Search Buckets"
            placeholder="Search Buckets"
            value={model.query}
            onChange={(event) => {
              model.query = event.currentTarget.value
            }}
          />
        </label>
        <select
          data-bucketcollection=""
          aria-label="Sort Buckets"
          value={model.order}
          onChange={(event) => {
            model.order = event.currentTarget.value
          }}
        >
          <option data-bucketcollection="" value="default">
            Default
          </option>
          <option data-bucketcollection="" value="recent">
            Updated
          </option>
          <option data-bucketcollection="" value="name">
            Name A–Z
          </option>
          <option data-bucketcollection="" value="usage">
            Most used
          </option>
        </select>
        <div data-bucketcollection="" role="group" aria-label="Bucket view" className="view-switch">
          <button
            data-bucketcollection=""
            type="button"
            aria-label="Grid view"
            title="Grid view"
            aria-pressed={!model.list}
            onClick={(event) => {
              model.list = false
            }}
          >
            <ConsoleIcon name="grid" />
          </button>
          <button
            data-bucketcollection=""
            type="button"
            aria-label="List view"
            title="List view"
            aria-pressed={model.list}
            onClick={(event) => {
              model.list = true
            }}
          >
            <ConsoleIcon name="list" />
          </button>
        </div>
      </div>
      {model.visible.length ? (
        <ul data-bucketcollection="" className={clsx('malt-app__bucket-table', { compact: model.list })}>
          {model.visible.map(({ bucket, app, title, instance }) => (
            <li
              data-bucketcollection=""
              key={bucket.id}
              className={clsx('tile', { current: bucket.id === props.selected })}
            >
              <button
                data-bucketcollection=""
                type="button"
                aria-current={bucket.id === props.selected ? 'true' : undefined}
                title={[title, title !== bucket.name && bucket.name, bucket.id].filter(Boolean).join(' · ')}
                disabled={props.navigationBusy || bucket.state === 'archived'}
                className="malt-app__bucket-card"
                onClick={(event) => {
                  emit('open', bucket)
                }}
              >
                {app ? (
                  <AppIcon app={app} />
                ) : (
                  <BucketIcon encrypted={bucket.encryption === 'e2ee'} archived={bucket.state === 'archived'} />
                )}
                <strong data-bucketcollection="">
                  {title}
                  {instance ? <span className="instance-name">{instance}</span> : null}
                </strong>
                <span data-bucketcollection="" className={clsx('tile-info', { owner: bucket.role === 'owner' && bucket.state === 'active' && !bucket.encryption })}>
                  <span
                    data-bucketcollection=""
                    className={clsx('access', { restricted: bucket.state !== 'active' })}
                  >
                    {bucket.state === 'read_only'
                      ? 'Read only'
                      : bucket.state === 'archived'
                        ? 'Archived'
                        : bucket.role}
                  </span>
                  {app && !model.list ? null : bucket.encryption === 'e2ee' ? (
                    <span data-bucketcollection="" className="extension-label">
                      Open in MALT Extension ↗
                    </span>
                  ) : (
                    <span data-bucketcollection="" className="updated">
                      {model.formatDate(bucket.updated_at)}
                    </span>
                  )}
                </span>
                {app && !model.list && model.bucketUsagePercent(bucket) < 90 ? null : bucket.quota_bytes > 0 ? (
                  <span data-bucketcollection="" className="capacity">
                    <span data-bucketcollection="" className="meter">
                      <i
                        data-bucketcollection=""
                        style={{ width: model.bucketUsagePercent(bucket) + '%' }}
                        className={clsx({ near: model.bucketUsagePercent(bucket) >= 90 })}
                      />
                    </span>
                    <span data-bucketcollection="">
                      {model.formatStorage(model.bucketUsageBytes(bucket))}{' '}
                      <span data-bucketcollection="" className="of">
                        of
                      </span>{' '}
                      {model.formatStorage(bucket.quota_bytes)}
                    </span>
                  </span>
                ) : (
                  <span data-bucketcollection="" className="capacity">
                    <span data-bucketcollection="">
                      {model.formatStorage(model.bucketUsageBytes(bucket))}
                      {' used · Account quota only'}
                    </span>
                  </span>
                )}
                <span data-bucketcollection="" className="malt-app__sr-only">
                  {bucket.id}
                </span>
              </button>
              {!bucket.encryption && bucket.state !== 'archived' ? (
                <button
                  data-bucketcollection=""
                  type="button"
                  aria-label={'Open ' + (instance ? title + ' · ' + instance : title) + ' in Files'}
                  title="Open in Files"
                  disabled={props.navigationBusy}
                  className="tile-actions tile-files"
                  onClick={() => props.onFiles(bucket)}
                >
                  <ConsoleIcon name="files" />
                </button>
              ) : null}
              {!bucket.encryption && (model.canManageBucket(bucket) || model.canDeleteBucket(bucket)) ? (
                <button
                  data-bucketcollection=""
                  type="button"
                  aria-label={'Settings for ' + (instance ? title + ' · ' + instance : title)}
                  title="Bucket settings"
                  disabled={props.busy}
                  className="tile-actions"
                  onClick={(event) => {
                    emit('settings', bucket)
                  }}
                >
                  <ConsoleIcon name="more" />
                  <span data-bucketcollection="" className="malt-app__sr-only">
                    Settings
                  </span>
                </button>
              ) : null}
            </li>
          ))}
        </ul>
      ) : (
        <div data-bucketcollection="" role="status" className="no-match">
          {' No matching Buckets. '}
          <button
            data-bucketcollection=""
            type="button"
            onClick={(event) => {
              model.query = ''
            }}
          >
            Clear search
          </button>
        </div>
      )}
    </>
  )
})
