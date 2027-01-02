import { useText } from '../i18n.js'
import React, { Fragment } from 'react'
import clsx from 'clsx'
import { observer } from 'mobx-react-lite'
import ConsoleIcon from './ConsoleIcon.jsx'
export default observer(function DirectoryTools({ model }) {
  const t = useText()
  return (
    <div className="directory-tools">
      <nav aria-label={t('breadcrumb')} className="malt-app__breadcrumb">
        {model.breadcrumbs.map((crumb, index) => (
          <Fragment key={crumb.path}>
            <button
              type="button"
              disabled={model.navigationBusy || crumb.path === model.displayPath}
              onClick={(event) => {
                model.openBreadcrumbPath(crumb)
              }}
            >
              {index === 0 ? t(crumb.label) : crumb.label}
            </button>
            {index < model.breadcrumbs.length - 1 ? <span aria-hidden="true">/</span> : null}
          </Fragment>
        ))}
      </nav>
      {model.pathBarActivity ? (
        <span
          role="status"
          aria-live="polite"
          aria-label={t(model.pathBarActivity.label)}
          title={t(model.pathBarActivity.label)}
          className={clsx('malt-app__path-activity', `is-${model.pathBarActivity.kind}`)}
        >
          <span aria-hidden="true" className="malt-app__path-activity-spinner" />
        </span>
      ) : null}
      {!model.previewView && model.entries.length ? (
        <label className="search-field">
          <ConsoleIcon name="search" size={16} />
          <input
            type="search"
            placeholder={t('Filter this folder')}
            aria-label={t('Filter this folder')}
            value={model.fileQuery}
            onInput={(event) => {
              model.openMenuPath = ''
            }}
            onChange={(event) => {
              model.fileQuery = event.currentTarget.value
            }}
          />
        </label>
      ) : null}
    </div>
  )
})
