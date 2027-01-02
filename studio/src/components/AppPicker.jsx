import Problem from './Problem.jsx'
import { useText, useLocale } from '../i18n.js'
import { tagLabel } from '../i18n/todo-listing.js'
import React from 'react'
import { observer } from 'mobx-react-lite'
import AppIcon from './AppIcon.jsx'
import AppReview from './AppReview.jsx'
import ConsoleIcon from './ConsoleIcon.jsx'
import './AppPicker.css'
import { useModel } from '../state/store.js'
import { createAppPickerModel, publisherName } from './AppPickerModel.js'

export const LocalPreview = observer(function LocalPreview({ model, disabled }) {
  const t = useText()
  return (
    <>
      <input
        data-apppicker=""
        ref={model.inputRef}
        type="file"
        accept=".studio.json,.json"
        hidden
        aria-label={t('App package')}
        onChange={model.importFile}
      />
      <button
        data-apppicker=""
        type="button"
        disabled={disabled || model.loadingPackage}
        onClick={(event) => {
          model.input.click()
        }}
      >
        <ConsoleIcon name="upload" size={15} />
        {t('Local preview') + ' '}
      </button>
    </>
  )
})

export const AppFilters = observer(function AppFilters({ model, disabled }) {
  const t = useText()
  const language = useLocale()
  return (
    <div data-apppicker="" className="filters">
      <input
        data-apppicker=""
        aria-label={t('Search apps')}
        type="search"
        placeholder={t('Search apps')}
        disabled={disabled || model.loadingPackage}
        value={model.query}
        onKeyDown={(event) => {
          if (event.key !== 'Enter') return
          event.preventDefault()
        }}
        onInput={(event) => {
          model.selection = null
        }}
        onChange={(event) => {
          model.query = event.currentTarget.value
        }}
      />
      <select
        data-apppicker=""
        aria-label={t('Filter by tag')}
        disabled={disabled || model.loadingPackage}
        value={model.tag}
        onChange={(event) => {
          model.tag = event.currentTarget.value
          model.selection = null
        }}
      >
        <option data-apppicker="" value="">
          {t('All tags')}
        </option>
        {model.tags.map((key) => (
          <option data-apppicker="" key={key} value={key}>
            {tagLabel(key,language)}
          </option>
        ))}
      </select>
    </div>
  )
})

export default observer(function AppPicker(props) {
  const t = useText()
  const language = useLocale()
  const model = useModel(createAppPickerModel, props)
  return (
    <>
      <div data-apppicker="" className="app-picker">
        <div data-apppicker="" className="source">
          <strong data-apppicker="">
            {props.localOnly ? t('Development') : props.current ? t('Versions') : t('Install here')}
          </strong>
          <LocalPreview model={model} disabled={props.disabled} />
        </div>
        {model.catalog.length && !props.current ? <AppFilters model={model} disabled={props.disabled} /> : null}
        {model.loadingPackage || model.loading ? (
          <small data-apppicker="" role="status">
            {model.loadingPackage ? t('Checking package…') : t('Loading catalog…')}
          </small>
        ) : !props.localOnly && !model.results.length && !model.failure ? (
          <small data-apppicker="">{t('No matching releases')}</small>
        ) : null}
        {model.results.length ? (
          <div data-apppicker="" className="choices">
            {model.groups.map(({ title, items }) => items.length ? (
              <React.Fragment key={title}>
                {title ? <strong>{t(title)}</strong> : null}
                {items.map(item => (
                  <button
                    data-apppicker=""
                    key={item.root}
                    type="button"
                    disabled={props.disabled || model.loadingPackage || props.current?.release === item.root}
                    aria-pressed={model.selection?.source === 'store' && model.selection.release === item.root}
                    onClick={() => model.select(() => model.getPackage(item, model.controller.signal))}
                  >
                    <AppIcon app={item} />
                    <span data-apppicker="" className="app-name">
                      {item.manifest.name}
                      <small data-apppicker="">{publisherName(item.publisherId)} · {item.tagIds.map(tag=>tagLabel(tag,language)).join(' · ') || item.manifest.id}</small>
                    </span>
                    <small data-apppicker="">
                      {item.manifest.version}
                      {props.current?.release === item.root ? ' · ' + t('Installed') : ''}
                    </small>
                  </button>
                ))}
              </React.Fragment>
            ) : null)}
          </div>
        ) : null}
        {model.failure ? (
          <p data-apppicker="" role="alert" className="malt-app__error">
            <Problem message={model.failure} />
          </p>
        ) : null}
        {model.selection ? <AppReview release={model.selection} /> : null}
        {model.selection?.source === 'store' &&
        props.current &&
        model.selection.pkg.manifest.dataVersion !== props.current.pkg.manifest.dataVersion ? (
          <small data-apppicker="">
            {t('Review data upgrade')} {props.current.pkg.manifest.dataVersion} → {model.selection.pkg.manifest.dataVersion}
            {' · '}{t('The release receives a temporary copy of these records. Confirm before saving.')}
          </small>
        ) : model.selection?.source === 'store' && props.current ? (
          <small data-apppicker="">
            {t('Only the release binding will change. Existing data stays in this Bucket.')}
          </small>
        ) : props.localOnly || model.selection?.source === 'local' ? (
          <small data-apppicker="">
            {t('Read-only preview in this tab. Editing needs your confirmation. No code is installed.')}
          </small>
        ) : null}
      </div>
    </>
  )
})
