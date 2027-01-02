import { useLocale, useText } from '../i18n.js'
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
  const t = useText()
  const language = useLocale()
  const model = useModel(createBucketCollectionModel, props)
  return (
    <>
      <div data-bucketcollection="" className="collection-bar">
        <label className="search-field">
          <ConsoleIcon name="search" />
          <input
            type="search"
            aria-label={t('Search Buckets')}
            placeholder={t('Search Buckets')}
            value={model.query}
            onChange={(event) => { model.query = event.currentTarget.value }}
          />
        </label>
        <label className="bucket-sort">
          <ConsoleIcon name="sort" size={16} />
          <select
            aria-label={t('Sort Buckets')}
            value={model.order}
            onChange={(event) => { model.order = event.currentTarget.value }}
          >
            <option value="default">{t('Default')}</option>
            <option value="recent">{t('Updated')}</option>
            <option value="name">{t('Name A–Z')}</option>
            <option value="usage">{t('Most used')}</option>
          </select>
          <ConsoleIcon name="down" size={14} />
        </label>
        <div role="group" aria-label={t('Bucket view')} className="view-switch">
          {['Grid', 'List'].map((view) => (
            <button
              key={view}
              type="button"
              aria-label={t(view === 'List' ? 'List view' : 'Grid view')}
              title={t(view === 'List' ? 'List view' : 'Grid view')}
              aria-pressed={model.list === (view === 'List')}
              onClick={() => { model.list = view === 'List' }}
            >
              <ConsoleIcon name={view.toLowerCase()} />
            </button>
          ))}
        </div>
      </div>
      {model.visible.length ? (
        <div data-bucketcollection="" className={clsx('bucket-results', { 'list-view': model.list })}>
          {model.list ? (
            <div className="bucket-columns" aria-hidden="true">
              <span>{t('Name')}</span>
              <span>{t('Access')}</span>
              <span>{t('Updated')}</span>
              <span>{t('Storage')}</span>
            </div>
          ) : null}
          <ul className={clsx('malt-app__bucket-table', { compact: model.list })}>
            {model.visible.map(({ bucket, app, title, instance }) => {
              const encrypted = bucket.encryption === 'e2ee'
              const archived = bucket.state === 'archived'
              const instanceName = app && bucket.name === app.name ? t('Default') : instance
              const label = instance ? title + ' · ' + instanceName : title
              const usage = model.bucketUsagePercent(bucket)
              const limited = bucket.quota_bytes > 0
              const details = [title, title !== bucket.name && bucket.name, bucket.id, !limited && t('Account quota only')]
              const restricted = bucket.state !== 'active'
              return (
                <li key={bucket.id} className={clsx('tile', { current: bucket.id === props.selected })}>
                  <button
                    type="button"
                    aria-current={bucket.id === props.selected ? 'true' : undefined}
                    title={details.filter(Boolean).join(' · ')}
                    disabled={props.navigationBusy || archived}
                    className="malt-app__bucket-card"
                    onClick={() => props.onOpen(bucket)}
                  >
                    <span className="tile-icon">
                      {app ? <AppIcon app={app} /> : <BucketIcon encrypted={encrypted} archived={archived} />}
                    </span>
                    <span className="tile-name">
                      <strong>
                        <span>{title}</span>
                        {instance ? <span className="instance-name">{instanceName}</span> : null}
                      </strong>
                      {encrypted ? (
                        <span className="extension-label">
                          {t('Open in MALT Extension')}&nbsp;↗
                        </span>
                      ) : null}
                    </span>
                    <span className={clsx('access', { restricted, owner: !restricted && bucket.role === 'owner' })}>
                      {bucket.shared && <>{t('Shared')} · </>}
                      {t(bucket.state === 'read_only' ? 'Read only' : archived ? 'Archived' : bucket.role)}
                    </span>
                    {model.list ? (
                      <span className="updated">
                        <span className="malt-app__sr-only">{t('Updated')} </span>
                        {model.formatDate(bucket.updated_at, language)}
                      </span>
                    ) : null}
                    <span className={clsx('capacity', { near: usage >= 90 })}>
                      <span>
                        {limited ? t('{used} of {limit}', {
                          used: model.formatStorage(model.bucketUsageBytes(bucket)),
                          limit: model.formatStorage(bucket.quota_bytes)
                        }) : (
                          <>
                            {t('{used} used', { used: model.formatStorage(model.bucketUsageBytes(bucket)) })}
                            <span className="malt-app__sr-only"> · {t('Account quota only')}</span>
                          </>
                        )}
                      </span>
                      {limited ? (
                        <span className="meter" aria-hidden="true">
                          <i style={{ width: usage + '%' }} />
                        </span>
                      ) : null}
                    </span>
                    <span className="malt-app__sr-only">{bucket.id}</span>
                  </button>
                  <div className="tile-tools">
                    {!bucket.encryption && !archived ? (
                      <button
                        type="button"
                        aria-label={t('Open {name} in Files', { name: label })}
                        title={t('Open in Files')}
                        disabled={props.navigationBusy}
                        className="tile-actions tile-files"
                        onClick={() => props.onFiles(bucket)}
                      >
                        <ConsoleIcon name="files" size={17} />
                      </button>
                    ) : null}
                    {!bucket.encryption && (model.canManageBucket(bucket) || model.canDeleteBucket(bucket)) ? (
                      <button
                        type="button"
                        aria-label={t('Settings for {name}', { name: label })}
                        title={t('Bucket settings')}
                        disabled={props.busy}
                        className="tile-actions"
                        onClick={() => props.onSettings(bucket)}
                      >
                        <ConsoleIcon name="more" size={17} />
                        <span className="malt-app__sr-only">{t('Settings')}</span>
                      </button>
                    ) : null}
                  </div>
                </li>
              )
            })}
          </ul>
        </div>
      ) : (
        <div data-bucketcollection="" role="status" className="no-match">
          <strong>{t('No matching Buckets.')}</strong>
          <button type="button" onClick={() => { model.query = '' }}>{t('Clear search')}</button>
        </div>
      )}
    </>
  )
})
