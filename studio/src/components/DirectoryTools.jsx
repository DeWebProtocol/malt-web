import React, { Fragment } from 'react'
import clsx from 'clsx'
import { observer } from 'mobx-react-lite'
import ConsoleIcon from './ConsoleIcon.jsx'
export default observer(function DirectoryTools({ model }) {
  return (
    <div className="directory-tools">
      <nav aria-label="breadcrumb" className="malt-app__breadcrumb">
        {model.breadcrumbs.map((crumb, index) => (
          <Fragment key={crumb.path}>
            <button
              type="button"
              disabled={model.navigationBusy || crumb.path === model.displayPath}
              onClick={(event) => {
                model.openBreadcrumbPath(crumb)
              }}
            >
              {crumb.label}
            </button>
            {index < model.breadcrumbs.length - 1 ? <span aria-hidden="true">/</span> : null}
          </Fragment>
        ))}
      </nav>
      {model.pathBarActivity ? (
        <span
          role="status"
          aria-live="polite"
          aria-label={model.pathBarActivity.label}
          title={model.pathBarActivity.label}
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
            placeholder="Filter this folder"
            aria-label="Filter this folder"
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
