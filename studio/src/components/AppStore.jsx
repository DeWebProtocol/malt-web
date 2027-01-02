import Problem from './Problem.jsx'
import { useText, useLocale } from '../i18n.js'
import { listingText } from '../i18n/todo-listing.js'
import React, { useState } from 'react'
import { observer } from 'mobx-react-lite'
import { appIdentity, instanceLabel, instancesFor } from '../apps/instances.js'
import { useModel } from '../state/store.js'
import { createAppPickerModel, publisherName } from './AppPickerModel.js'
import { AppFilters, LocalPreview } from './AppPicker.jsx'
import AppIcon from './AppIcon.jsx'
import AppReview from './AppReview.jsx'
import ConsoleIcon from './ConsoleIcon.jsx'
import Submissions from './Submissions.jsx'
import './AppStore.css'

export default observer(function AppStore({ model }) {
  const t = useText()
  const language = useLocale()
  const [submitView, setSubmitView] = useState(false)
  const [choice, setChoice] = useState(null)
  const [existing, setExisting] = useState(null)
  const [name, setName] = useState('')
  const busy = model.interactionBusy
  const checking = model.appDiscovery === 'checking'
  const picker = useModel(createAppPickerModel, {
    disabled: busy, modelValue: choice, onUpdateModelValue: setChoice
  })
  const installed = item => instancesFor(model.buckets, model.appBuckets, appIdentity(item))
  const instances = existing ? installed(existing) : []
  const preview = choice?.source === 'local'
  const naming = choice?.source === 'store' && installed(choice).length > 0

  function reset() {
    model.error = ''
    setName('')
    setExisting(null)
    setChoice(null)
  }

  function load(item) {
    reset()
    picker.select(() => picker.getPackage(item, picker.controller.signal))
  }

  function section({ title, items, empty }) {
    return (
      <section key={title} className="store-section" aria-label={t(title)}>
        <h2>{t(title)} <span>{items.length}</span></h2>
        {items.length ? (
          <div className="store-grid">
            {items.map(item => {
              const present = installed(item).length > 0
              return (
                <button type="button" className="store-card" key={item.root}
                  disabled={busy || checking || picker.loadingPackage}
                  onClick={() => present ? setExisting(item) : load(item)}>
                  <AppIcon app={item} />
                  <span className="store-name">
                    <strong>{item.manifest.name}</strong>
                    <small>{publisherName(item.publisherId)} · {item.manifest.version}</small>
                  </span>
                  {present ? <span className="store-installed">{t('Installed')}</span> : null}
                  <span className="store-description">{listingText(item,language).description}</span>
                </button>
              )
            })}
          </div>
        ) : <p>{picker.query.trim() || picker.tag ? t('No matching apps.') : t(empty)}</p>}
      </section>
    )
  }

  if (submitView) return (
    <main className="malt-app__bucket-picker" aria-label={t('App submissions')}>
      <div className="collection">
        <Submissions key={model.account.id} baseURL={model.baseURL} account={model.account}
          onClose={() => setSubmitView(false)} />
      </div>
    </main>
  )

  return (
    <main className="malt-app__bucket-picker" aria-label={t('App Store')}>
      <div className="collection store-page">
        <div className="collection-title">
          <h1>{t('App Store')}</h1>
          <div className="collection-actions store-actions">
            <div className="source" data-apppicker="">
              <LocalPreview model={picker} disabled={busy || checking} />
            </div>
            <button type="button" disabled={busy || picker.loadingPackage} onClick={() => setSubmitView(true)}>
              <ConsoleIcon name="plus" /> {t('Submit app')}
            </button>
          </div>
        </div>
        <AppFilters model={picker} disabled={busy} />
        {picker.failure || (model.error && !choice && !existing) ? (
          <p role="alert" className="malt-app__error"><Problem message={picker.failure || model.error} /></p>
        ) : null}
        {picker.loading || picker.loadingPackage || checking ? (
          <p role="status">{picker.loading ? t('Loading catalog…') : checking ? t('Checking installed apps…') : t('Checking package…')}</p>
        ) : null}
        {model.appDiscovery === 'partial' ? (
          <p role="status">{t('Some Buckets could not be checked. Refresh the list before installing to avoid duplicate instances.')}</p>
        ) : null}
        {!picker.loading && (!picker.failure || picker.catalog.length > 0) ? picker.groups.map(section) : null}
        {choice || existing ? (
          <dialog className="bucket-dialog store-dialog" ref={model.editorDialogRef}
            aria-label={existing ? existing.manifest.name : choice.pkg.manifest.name}
            onCancel={event => {
              event.preventDefault()
              if (!busy) reset()
            }}>
            <form className="malt-app__bucket-editor app-store" onSubmit={event => {
              event.preventDefault()
              if (choice) model.submitBucketCreate(choice, name)
            }}>
              {existing ? (
                <section className="app-instances">
                  <header><AppIcon app={existing} />{existing.manifest.name}</header>
                  {instances.map(bucket => (
                    <button key={bucket.id} className={instances.length === 1 ? 'primary' : undefined}
                      type="button" disabled={model.navigationBusy} onClick={() => model.selectBucket(bucket)}>
                      {instances.length === 1 ? t('Open') : t('Open') + ' ' + instanceLabel(bucket, model.appBuckets.get(bucket.id))}
                    </button>
                  ))}
                  <button type="button" disabled={busy || checking} onClick={() => load(existing)}>
                    <ConsoleIcon name="plus" /> {t('New instance')}
                  </button>
                </section>
              ) : <AppReview release={choice} />}
              {preview ? <small>{t('Read-only preview in this tab. No code is installed.')}</small> : null}
              {naming ? (
                <label>
                  {t('Instance name')}
                  <input autoFocus required maxLength={256} value={name} disabled={busy}
                    onChange={event => setName(event.currentTarget.value)} />
                </label>
              ) : null}
              {model.error ? <p role="alert" className="malt-app__error"><Problem message={model.error} /></p> : null}
              <div className={choice ? 'malt-app__button-row' : 'store-navigation'}>
                {choice ? (
                  <button type="submit" disabled={busy || checking || (naming && !name.trim())}>
                    {preview ? t('Create & preview') : naming ? t('Create instance') : t('Install')}
                  </button>
                ) : null}
                <button type="button" disabled={busy} onClick={reset}>{t('Cancel')}</button>
              </div>
            </form>
          </dialog>
        ) : null}
      </div>
    </main>
  )
})
