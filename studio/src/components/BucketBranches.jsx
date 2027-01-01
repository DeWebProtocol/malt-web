import { useText } from '../i18n.js'
import React, { Fragment } from 'react'
import { observer } from 'mobx-react-lite'
import ConsoleIcon from './ConsoleIcon.jsx'
import './BucketBranches.css'
import { useModel } from '../state/store.js'
import { createBucketBranchesModel } from './BucketBranchesModel.js'

export default observer(function BucketBranches(props) {
  const tr = useText()
  const model = useModel(createBucketBranchesModel, props)
  return (
    <>
      <button
        data-bucketbranches=""
        type="button"
        aria-haspopup="dialog"
        onClick={model.open}
        className="branches-trigger"
      >
        <svg
          data-bucketbranches=""
          width="16"
          height="16"
          viewBox="0 0 16 16"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.5"
          aria-hidden="true"
        >
          <circle data-bucketbranches="" cx="4" cy="3" r="2" />
          <circle data-bucketbranches="" cx="4" cy="13" r="2" />
          <circle data-bucketbranches="" cx="12" cy="3" r="2" />
          <path data-bucketbranches="" d="M4 5v6M12 5c0 6-8 1-8 6" />
        </svg>
        {' Branches '}
        {props.conflict ? (
          <span
            data-bucketbranches=""
            role="status"
            title="View saved conflict branches"
            className="conflict-count"
          >
            {props.conflictCount || 1} {props.conflictCount > 1 ? 'conflicts' : 'conflict'}
          </span>
        ) : null}
      </button>
      <dialog
        data-bucketbranches=""
        ref={model.dialogRef}
        aria-label="Bucket branches"
        onClose={model.cancel}
        className="branch-dialog"
      >
        <header data-bucketbranches="">
          <h2 data-bucketbranches="">Branches</h2>
          <button
            data-bucketbranches=""
            type="button"
            title="Refresh branches"
            aria-label="Refresh branches"
            disabled={model.saving}
            className="icon"
            onClick={(event) => {
              model.run((access) => model.refresh(access, model.selected?.name))
            }}
          >
            <ConsoleIcon name="refresh" />
          </button>
          <button
            data-bucketbranches=""
            type="button"
            aria-label="Close"
            title="Close"
            className="icon"
            onClick={(event) => {
              model.dialog.close()
            }}
          >
            <ConsoleIcon name="close" />
          </button>
        </header>
        <div data-bucketbranches="" className="branch-body">
          <nav data-bucketbranches="" aria-label="Compare branches">
            {model.branches.map((item) => (
              <button
                data-bucketbranches=""
                key={item.name}
                type="button"
                disabled={model.saving}
                aria-pressed={item.name === model.selected?.name}
                onClick={(event) => {
                  model.select(item)
                }}
              >
                <span data-bucketbranches="">{item.name}</span>
                <small data-bucketbranches="">
                  {item.kind === 'conflict' ? (
                    <b data-bucketbranches="">Conflict</b>
                  ) : item.kind === 'main' ? (
                    <Fragment>Default</Fragment>
                  ) : (
                    <Fragment>Named</Fragment>
                  )}
                  {' · Rev '}
                  {item.revision}
                </small>
              </button>
            ))}
          </nav>
          {model.selected ? (
            <select
              data-bucketbranches=""
              aria-label="Inspect branch"
              disabled={model.saving}
              value={model.selected.name}
              className="branch-switch"
              onChange={(event) => {
                model.select(model.branches.find((item) => item.name === event.target.value))
              }}
            >
              {model.branches.map((item) => (
                <option data-bucketbranches="" key={item.name} value={item.name}>
                  {item.name}
                  {' · Rev '}
                  {item.revision}
                </option>
              ))}
            </select>
          ) : null}
          <section data-bucketbranches="" key={model.selected?.name} aria-label="Branch details">
            {model.created ? (
              <p data-bucketbranches="" role="status" className="success">
                {'Created '}
                {model.created}. The original branch is unchanged.
              </p>
            ) : null}
            {model.selected ? (
              <div data-bucketbranches="" className="branch-title">
                <h3 data-bucketbranches="">{model.selected.name}</h3>
                {model.selected.root && model.selected.root === props.root ? (
                  <span data-bucketbranches="" title="This root is open in the file browser">
                    Current root
                  </span>
                ) : null}
              </div>
            ) : null}
            {model.selected?.kind === 'conflict' ? (
              <p data-bucketbranches="" className="notice">
                {' This version is saved on a conflict branch. '}
                {props.writable ? (
                  <Fragment>Create a named branch here to keep both main and the saved conflict intact.</Fragment>
                ) : null}
              </p>
            ) : null}
            {model.commit ? (
              <Fragment>
                <p data-bucketbranches="" className="commit-message">
                  {model.commit.message || 'Latest commit'}
                  {model.commit.author ? (
                    <span data-bucketbranches="">
                      {' · '}
                      {model.commit.author}
                    </span>
                  ) : null}
                </p>
                <details data-bucketbranches="" className="signature">
                  <summary data-bucketbranches="">
                    <ConsoleIcon name="proof" size={16} />{' '}
                    {model.commit.signer === 'gateway' ? 'Gateway merge' : 'Client signed'}{' '}
                    <code data-bucketbranches="">{model.commit.id.slice(0, 12)}</code>
                  </summary>
                  <div data-bucketbranches="" className="signing-device">
                    <code data-bucketbranches="">
                      {'Commit · '}
                      {model.commit.id}
                    </code>
                    {model.commit.signing_device ? (
                      <Fragment>
                        <strong data-bucketbranches="">
                          {model.commit.signing_device.label || model.commit.signing_device.name || 'Signing key'}
                        </strong>
                        {' · '}
                        {model.commit.format === 'ssh' ? 'SSH Ed25519' : 'Ed25519'}{' '}
                        {model.commit.signing_device.label &&
                        model.commit.signing_device.name &&
                        model.commit.signing_device.label !== model.commit.signing_device.name ? (
                          <small data-bucketbranches="">
                            {' Device · '}
                            {model.commit.signing_device.name}
                          </small>
                        ) : null}
                        <code data-bucketbranches="">{model.commit.signing_device.key_id}</code>
                        {model.commit.signing_device.method ? (
                          <small data-bucketbranches="">
                            {' Gateway record · '}
                            {model.deviceSource(model.commit.signing_device.method)}{' '}
                            {model.commit.signing_device.credential_id ? (
                              <Fragment>
                                {' · '}
                                {model.commit.signing_device.credential_id}
                              </Fragment>
                            ) : null}
                            {model.commit.signing_device.method !== 'gateway' ? (
                              <Fragment>{' · Device names are descriptive only.'}</Fragment>
                            ) : null}
                          </small>
                        ) : null}
                      </Fragment>
                    ) : null}
                  </div>
                </details>
              </Fragment>
            ) : null}
            {props.writable && model.commit ? (
              <form
                data-bucketbranches=""
                onSubmit={(event) => {
                  event.preventDefault()
                  model.create(event)
                }}
              >
                <input
                  data-bucketbranches=""
                  required
                  maxLength="128"
                  aria-label="New branch name"
                  disabled={model.saving}
                  placeholder="New branch name"
                  autoCapitalize="off"
                  spellCheck={false}
                  value={model.name}
                  onChange={(event) => {
                    model.name = event.currentTarget.value
                  }}
                />
                <button data-bucketbranches="" type="submit" disabled={model.busy || !model.name.trim()}>
                  Create branch
                </button>
              </form>
            ) : null}
            {model.failure ? (
              <p data-bucketbranches="" role="alert">
                {model.failure}
              </p>
            ) : null}
            {model.busy && !model.expanded ? (
              <p data-bucketbranches="" role="status">
                {model.saving ? 'Creating branch…' : 'Loading branch details…'}
              </p>
            ) : !model.commit && !model.failure ? (
              <p data-bucketbranches="">No commits yet.</p>
            ) : null}
            {model.commit ? (
              <div data-bucketbranches="" className="changes-heading">
                <h4 data-bucketbranches="">{model.latest ? tr('Latest version') : tr('Version history')}</h4>
                {model.selected?.kind !== 'main' && model.main && props.writable ? (
                  <label data-bucketbranches="">
                    <input
                      data-bucketbranches=""
                      type="checkbox"
                      disabled={model.saving}
                      checked={model.compareMain && model.expanded === model.commit}
                      onChange={(event) => model.toggleVersion(model.commit, event.currentTarget.checked)}
                    />
                    Compare latest with main
                  </label>
                ) : null}
              </div>
            ) : null}
            {model.versions.map(version => (
              <div data-bucketbranches="" key={version.id} className="branch-version">
                <button
                  type="button"
                  data-bucketbranches=""
                  className="version-toggle"
                  aria-expanded={model.expanded === version}
                  disabled={model.saving}
                  onClick={() => model.toggleVersion(version, model.expanded === version && model.compareMain)}
                >
                  <span data-bucketbranches="">{version.message || 'Commit'}</span>
                  <code data-bucketbranches="">{version.id.slice(0, 12)}</code>
                  <small data-bucketbranches="">
                    {version === model.commit ? 'Latest · ' : ''}
                    {version.author} {version.created_at ? new Date(version.created_at).toLocaleString() : ''}
                  </small>
                </button>
                {model.expanded === version ? (
                  <div data-bucketbranches="" className="version-delta">
                    {props.openVersion && version.root !== props.root ? (
                      <button type="button" disabled={props.selectionLocked || model.saving}
                        onClick={() => {
                          model.dialog.close()
                          props.openVersion(version.root)
                        }}>
                        {version.root === model.main?.root ? 'Return to main' : 'Open read-only'}
                      </button>
                    ) : null}
                    <small data-bucketbranches="">
                      {model.compareMain ? 'Compared with main' : version.parents?.length === 2
                        ? 'Merge changes from first parent' : version.base_root ? 'Changes in this version' : 'Initial version'}
                      {model.changes ? ' · ' + model.changes.length : ''}
                    </small>
                    {!props.writable ? (
                      <p data-bucketbranches="">The Gateway requires write access to read version deltas.</p>
                    ) : model.progress ? (
                      <div data-bucketbranches="" className="delta-progress">
                        <span data-bucketbranches="" role="status">{model.progress}</span>
                        <button data-bucketbranches="" type="button"
                          onClick={() => model.toggleVersion(version, model.compareMain)}>{tr('Cancel')}</button>
                      </div>
                    ) : model.changes ? (
                      <Fragment>
                        {model.changes.length > 12 ? (
                          <input
                            data-bucketbranches=""
                            type="search"
                            aria-label="Filter changed paths"
                            placeholder="Filter changed paths"
                            value={model.query}
                            className="path-search"
                            onChange={(event) => {
                              model.query = event.currentTarget.value
                            }}
                          />
                        ) : null}
                        {!model.changes.length ? (
                          <p data-bucketbranches="">No file or directory changes.</p>
                        ) : !model.filtered.length ? (
                          <p data-bucketbranches="">No paths match your search.</p>
                        ) : null}
                        {model.filtered.slice(0, model.limit).map((row) => (
                          <details data-bucketbranches="" key={row.path} className="change">
                            <summary data-bucketbranches="">
                              <b data-bucketbranches="" className={row.status}>
                                {row.status}
                              </b>{' '}
                              <span data-bucketbranches="">{row.path}</span>
                            </summary>
                            {row.from ? (
                              <code data-bucketbranches="">
                                {'Before · '}
                                {row.from}
                              </code>
                            ) : null}
                            {row.to ? (
                              <code data-bucketbranches="">
                                {'After · '}
                                {row.to}
                              </code>
                            ) : null}
                          </details>
                        ))}
                        {model.filtered.length > model.limit ? (
                          <button
                            data-bucketbranches=""
                            type="button"
                            className="more"
                            onClick={(event) => {
                              model.limit += model.pageSize
                            }}
                          >
                            {' Show more ('}
                            {model.filtered.length - model.limit}
                            {' remaining) '}
                          </button>
                        ) : null}
                      </Fragment>
                    ) : null}
                  </div>
                ) : null}
              </div>
            ))}
            {model.hasPrevious ? (
              <button type="button" data-bucketbranches="" className="more previous-version"
                disabled={model.busy} onClick={model.previous}>
                {model.busy && !model.progress ? 'Loading versions…' : model.latest ? tr('Show history') : `Load up to ${model.versionsPerPage} older versions`}
              </button>
            ) : null}
          </section>
        </div>
      </dialog>
    </>
  )
})
