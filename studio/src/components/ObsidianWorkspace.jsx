import Problem from './Problem.jsx'
import { useText, useLocale } from '../i18n.js'
import Language from './Language.jsx'
import React, { Fragment } from 'react'
import { observer } from 'mobx-react-lite'

import { useModel } from '../state/store.js'
import { createObsidianWorkspaceModel } from './ObsidianWorkspaceModel.js'

export default observer(function ObsidianWorkspace(props) {
  const t = useText()
  const language = useLocale()
  React.useLayoutEffect(() => { document.documentElement.lang = language }, [language])
  const model = useModel(createObsidianWorkspaceModel, props)
  const paths = React.useMemo(() => [...model.paths].sort(new Intl.Collator(language, { numeric: true }).compare), [model.paths, language])
  return (
    <>
      <div className="obs-app">
        <header>
          <img src={model.logo} alt="MALT" width="86" />
          <b>Studio</b>
          <span className="divider">/</span>
          <b className="product">Obsidian</b>
          <Language />
          {model.state && !model.needsCode ? (
            <span className="right">
              {!model.pollError ? <span className="dot" /> : null}
              {model.pollError ? t('Retrying') : t('Connected locally')}
              {' · '}
              {model.state.Owner}
            </span>
          ) : null}
        </header>
        {!model.meta || model.needsCode || !model.state ? (
          <main className="connect">
            <h1>{t('Connect to MALT Sync')}</h1>
            {!model.meta ? (
              <Fragment>
                <p>
                  {t('Start the MALT Sync desktop client. Confirm the account and Bucket in the local window before creating or connecting a vault. This page will not forward your sign-in details.')}
                </p>
                <a href="http://127.0.0.1:43147/?app=obsidian" rel="noreferrer">
                  {t('Open local Studio ↗')}
                </a>
                <p>{t('If you changed the port, use the address shown by the client.')}</p>
              </Fragment>
            ) : model.needsCode ? (
              <form
                onSubmit={(event) => {
                  event.preventDefault()
                  model.task(() => model.refresh())
                }}
              >
                <label>
                  {t('Enter the code from studio-code.txt in the local instance directory')}
                  <input
                    type="password"
                    disabled={model.loading}
                    autoComplete="off"
                    required
                    value={model.code}
                    onChange={(event) => {
                      model.code = event.currentTarget.value
                    }}
                  />
                </label>
                <button disabled={model.loading} className="primary">
                  {t('Connect locally')}
                </button>
                {model.dirty ? (
                  <label>
                    {t('Unsaved draft. Copy it first to keep a backup.')}
                    <textarea readOnly value={model.draft} />
                  </label>
                ) : null}
              </form>
            ) : (
              <button
                disabled={model.loading}
                onClick={(event) => {
                  model.task(() => model.refresh())
                }}
              >
                {model.loading ? t('Checking version…') : t('Reconnect')}
              </button>
            )}
            {model.error ? <p role="alert"><Problem message={model.error} /></p> : null}
          </main>
        ) : (
          <main inert={!!model.dialog}>
            <div className="heading">
              <div>
                <small>{t('OBSIDIAN · ENCRYPTED BUCKET')}</small>
                <h1>{model.state.Name}</h1>
              </div>
              <div className="actions">
                <button
                  disabled={model.loading || model.dirty}
                  onClick={(event) => {
                    model.task(() => model.refresh(true))
                  }}
                >
                  {t('Refresh')}
                </button>
                <button
                  disabled={model.loading || model.dirty}
                  className="primary"
                  onClick={(event) => {
                    model.openDialog('create')
                  }}
                >
                  {t('＋ New vault')}
                </button>
              </div>
            </div>
            {(model.error || model.pollError) && !model.dialog ? (
              <div role="alert"><Problem message={model.error || model.pollError} /></div>
            ) : null}
            {!model.current ? (
              <div className="welcome">
                <h2>{t('Create your first vault here')}</h2>
                <p>{t('Each vault has its own file tree and can connect to Obsidian independently.')}</p>
              </div>
            ) : (
              <div className="shell">
                <aside>
                  <small>
                    {t('Vaults') + '　'}
                    {model.vaults.length}
                  </small>
                  {model.vaults.map((v) => (
                    <button
                      key={v.ID}
                      aria-pressed={model.current.ID === v.ID}
                      disabled={model.loading || model.dirty}
                      className="item"
                      onClick={(event) => {
                        model.choose(v.ID)
                      }}
                    >
                      <span className="glyph">
                        <svg viewBox="0 0 24 24" width="20" fill="none" stroke="currentColor" strokeWidth="1.7">
                          <path d="M3 5Q9 3 12 6Q16 3 21 5V20Q16 18 12 21Q9 18 3 20ZM12 6V21" />
                        </svg>
                      </span>
                      <span>
                        {v.Name}
                        <small>
                          {t(v.Devices?.length === 1 ? '{count} device' : '{count} devices', { count: v.Devices?.length || 0 })}
                        </small>
                      </span>
                    </button>
                  ))}
                  <details>
                    <summary>{t('App version')} · r{model.state.Revision}</summary>
                    <small>{t('Bucket ID')}</small>
                    <code>{model.state.Bucket}</code>
                    <small>{t('App Root')}</small>
                    <code>{model.state.Root}</code>
                  </details>
                </aside>
                <article>
                  <div className="heading">
                    <div>
                      <h2>{model.current.Name}</h2>
                      <small>
                        {t(model.paths.length === 1 ? '{count} file' : '{count} files', { count: model.paths.length })} ·{' '}
                        {model.current.Root ? model.shorten(model.current.Root) : t('Waiting for first commit')}
                      </small>
                    </div>
                    <div className="actions">
                      <button
                        disabled={model.loading || model.dirty}
                        onClick={(event) => {
                          model.openDialog('rename')
                        }}
                      >
                        {t('Rename')}
                      </button>
                      <button disabled={model.loading || model.dirty} onClick={model.openPair} className="dark">
                        {t('Connect desktop plugin')}
                      </button>
                    </div>
                  </div>
                  <div className="library">
                    <section className="index">
                      <button
                        disabled={model.loading || model.dirty}
                        className="new"
                        onClick={(event) => {
                          model.openDialog('note')
                        }}
                      >
                        {t('＋ New note')}
                      </button>
                      {paths.map((p) => (
                        <button
                          key={p}
                          aria-pressed={p === model.path}
                          disabled={model.loading || model.dirty}
                          className="file"
                          onClick={(event) => {
                            model.show(p)
                          }}
                        >
                          {p}
                        </button>
                      ))}
                    </section>
                    {model.path ? (
                      <section className="editor">
                        <h3>{model.path}</h3>
                        {model.text ? (
                          <Fragment>
                            <textarea
                              ref={model.editorRef}
                              spellCheck="false"
                              aria-label={t('Markdown body')}
                              readOnly={model.editorLocked}
                              onCompositionEnd={model.finishComposition}
                              placeholder={t('Enter Markdown…')}
                              value={model.draft}
                              onBlur={model.finishComposition}
                              onCompositionStart={(event) => {
                                model.composing = true
                              }}
                              onInput={(event) => {
                                model.draft = event.currentTarget.value
                              }}
                            />
                            {model.outdated ? (
                              <p role="alert">{t('The remote version changed. Your draft is still here. Copy it, then discard your edits and refresh.')}</p>
                            ) : null}
                            <div className="actions">
                              <small>{model.dirty ? t('Local draft') : t('Verified')}</small>
                              {model.dirty ? (
                                <button
                                  disabled={model.loading || model.composing}
                                  onClick={(event) => {
                                    model.show(Object.hasOwn(model.files, model.path) ? model.path : '')
                                    model.task(() => model.refresh(true))
                                  }}
                                >
                                  {t('Discard changes')}
                                </button>
                              ) : null}
                              <button
                                disabled={!model.dirty || model.loading || model.composing || model.outdated}
                                onClick={model.save}
                                className="primary"
                              >
                                {t('Save and sync')}
                              </button>
                            </div>
                          </Fragment>
                        ) : (
                          <p>
                            {t('Verified attachment · {size} bytes. Open it in Obsidian.', { size: model.attachmentSize.toLocaleString(language) })}
                          </p>
                        )}
                      </section>
                    ) : (
                      <section className="welcome">
                        <h3>{t('No notes yet')}</h3>
                        <p>{t('Upload from the local plugin or create a Markdown note.')}</p>
                      </section>
                    )}
                  </div>
                  <div className="devices">
                    <small>{t('Connected devices')}</small>
                    {!model.current.Devices?.length ? <span>{t('None')}</span> : null}
                    {model.current.Devices?.map((d) => (
                      <button
                        key={d}
                        disabled={model.loading}
                        onClick={(event) => {
                          model.revoke(d)
                        }}
                      >
                        {d.slice(65)}
                        {' · ' + t('Disconnect')}
                      </button>
                    ))}
                  </div>
                </article>
              </div>
            )}
            <footer>
              <span>{t('End-to-end encryption · Only this device decrypts content and file names')}</span>
              <span role="status">
                {model.loading ? t('Checking…') : model.status
                  ? t(model.status.text) + (model.status.revision == null ? '' : ' · r' + model.status.revision)
                  : t('Checked') + ' · r' + model.state.Revision}
              </span>
            </footer>
          </main>
        )}
        {model.dialog ? (
          <div
            className="shade"
            onKeyDown={(event) => {
              if (event.key !== 'Escape') return
              !model.loading && (model.dialog = model.pair = '')
            }}
          >
            <form
              role="dialog"
              aria-modal="true"
              className="popup"
              onSubmit={(event) => {
                event.preventDefault()
                model.submit(event)
              }}
            >
              <h2>
                {
                  { create: t('New vault'), rename: t('Rename vault'), note: t('New note'), pair: t('Connect desktop plugin') }[
                    model.dialog
                  ]
                }
              </h2>
              {model.dialog === 'pair' ? (
                <Fragment>
                  <p>
                    {t('Enable MALT Sync in the local vault for “{name}”. Paste the single-use pairing code in the plugin settings within 10 minutes.', { name: model.current.Name })}
                  </p>
                  <input
                    ref={model.dialogInputRef}
                    aria-label={t('Pairing code')}
                    value={model.pair}
                    readOnly
                    onFocus={(event) => {
                      event.target.select()
                    }}
                  />
                  <p>{t('The first sync merges files from both sides. Resolve files with the same name and different content manually.')}</p>
                </Fragment>
              ) : (
                <label>
                  {model.dialog === 'note' ? t('Relative path, e.g. Paper/Outline.md') : t('Vault name')}{' '}
                  <input
                    ref={model.dialogInputRef}
                    required
                    maxLength="96"
                    disabled={model.loading}
                    value={model.name}
                    onChange={(event) => {
                      model.name = event.currentTarget.value
                    }}
                  />
                </label>
              )}
              {model.error ? <p role="alert"><Problem message={model.error} /></p> : null}
              <div className="actions">
                <button
                  type="button"
                  disabled={model.loading}
                  onClick={(event) => {
                    model.dialog = ''
                    model.pair = ''
                    model.error = ''
                  }}
                >
                  {t('Close')}
                </button>
                {model.dialog === 'pair' ? (
                  <button type="button" disabled={!model.pair} onClick={model.copyPair} className="primary">
                    {t('Copy pairing code')}
                  </button>
                ) : (
                  <button disabled={model.loading || !model.name.trim()} className="primary">
                    {t('Confirm')}
                  </button>
                )}
              </div>
            </form>
          </div>
        ) : null}
      </div>
    </>
  )
})
