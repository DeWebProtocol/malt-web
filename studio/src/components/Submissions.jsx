import { useLocale } from '../i18n.js'
import React, { useEffect, useRef, useState } from 'react'
import { listAppSubmissions, reviewSubmission, submitApp } from '../lib/malt-client.mjs'
import ConsoleIcon from './ConsoleIcon.jsx'
import './Submissions.css'

const labels = { pending: 'In review', approved: 'Approved', rejected: 'Changes requested' }

function Decision({ item, busy, onReview }) {
  const [feedback, setFeedback] = useState('')
  const [decision, setDecision] = useState('')
  return (
    <form className="review-decision" onSubmit={event => {
      event.preventDefault()
      if (decision && feedback.trim()) onReview(item.id, decision, feedback.trim())
    }}>
      <label>
        Feedback for the author
        <textarea value={feedback} required maxLength={1200} rows={3} disabled={busy}
          placeholder="Explain what you checked or what needs to change."
          onChange={e => setFeedback(e.target.value)} />
      </label>
      {decision ? (
        <div className="submission-actions">
          <strong>{decision === 'approved' ? 'Approve this commit for release checks?' : 'Return this submission for changes?'}</strong>
          <button type="submit" className="primary" disabled={busy || !feedback.trim()}>Confirm decision</button>
          <button type="button" disabled={busy} onClick={() => setDecision('')}>Cancel</button>
        </div>
      ) : (
        <div className="submission-actions">
          <button type="button" className="primary" disabled={busy || !feedback.trim()} onClick={() => setDecision('approved')}>Approve</button>
          <button type="button" disabled={busy || !feedback.trim()} onClick={() => setDecision('rejected')}>Request changes</button>
        </div>
      )}
    </form>
  )
}

function Submission({ item, admin, account, busy, onReview, onReuse }) {
  const language = useLocale()
  const { repository, commit, manifest, listing } = item.proposal
  const path = repository.replace('https://github.com/', '')
  const source = 'https://github.com/' + path + '/tree/' + commit
  const reviewing = admin && item.status === 'pending'
  return (
    <details className="submission-card">
      <summary>
        <span className="submission-name"><strong>{manifest.name}</strong> <small>v{manifest.version}</small>
          <span>{path} · {admin ? '@' + item.username + ' · ' : ''}{new Date(item.submitted_at).toLocaleDateString(language)}</span>
        </span>
        <span className={'submission-status ' + item.status}>{labels[item.status]}</span>
        <ConsoleIcon name="down" size={16} />
      </summary>
      <div className="submission-details">
        <p>{manifest.description}</p>
        <dl>
          <dt>App ID</dt><dd><code>{manifest.id}</code></dd>
          <dt>Source</dt><dd><a href={source} target="_blank" rel="noopener noreferrer">{path} @ {commit.slice(0, 12)} ↗</a></dd>
          <dt>Studio API</dt><dd>{manifest.api} · Data version {manifest.dataVersion}</dd>
          {listing.tagIds.length > 0 && <><dt>Tags</dt><dd>{listing.tagIds.join(', ')}</dd></>}
          {listing.releaseNotes && <><dt>Release notes</dt><dd>{listing.releaseNotes}</dd></>}
          {admin && <><dt>Publisher ID</dt><dd><code>{item.publisher}</code></dd></>}
        </dl>
        {item.feedback && <div className="review-feedback">
          <strong>Review feedback · {new Date(item.reviewed_at).toLocaleDateString(language)}</strong>
          <p>{item.feedback}</p>
          {item.status === 'approved' && <small>Publication is a separate step. Approval alone does not list the app.</small>}
        </div>}
        {!admin && item.status === 'rejected' &&
          <button type="button" disabled={busy} onClick={() => onReuse(repository)}>Use repository again</button>}
        {reviewing && (item.username === account.username ? <p>Another administrator must review your submission.</p> :
          <>
            <p>Verify the publisher’s right to submit this repository and inspect the linked commit before approving. Approval does not publish code.</p>
            <Decision item={item} busy={busy} onReview={onReview} />
          </>)}
      </div>
    </details>
  )
}

export default function Submissions({ baseURL, account, admin = false, onClose }) {
  const [queue, setQueue] = useState(admin ? 'pending' : '')
  const [repository, setRepository] = useState('')
  const [page, setPage] = useState(null)
  const [busy, setBusy] = useState('')
  const [message, setMessage] = useState('')
  const [error, setError] = useState('')
  const current = useRef(null)
  const input = useRef(null)

  async function run(action, request, apply) {
    current.current?.abort()
    const controller = new AbortController()
    current.current = controller
    setError('')
    setMessage('')
    setBusy(action)
    try {
      const result = await request(AbortSignal.any([controller.signal, AbortSignal.timeout(35000)]))
      if (!controller.signal.aborted) apply(result)
    } catch (err) {
      if (!controller.signal.aborted) setError(err.message || 'Request failed. Refresh and try again.')
    } finally {
      if (!controller.signal.aborted) setBusy('')
    }
  }

  function load(before) {
    return run('loading', signal => listAppSubmissions({ baseURL, expectedAccount: queue ? undefined : account.id, queue, before, signal }),
      result => setPage(previous => before
        ? { ...result, submissions: [...previous.submissions, ...result.submissions] } : result))
  }

  useEffect(() => {
    setPage(null)
    load()
    return () => current.current?.abort()
  }, [baseURL, queue])

  function submit(event) {
    event.preventDefault()
    if (busy || !repository.trim()) return
    run('submitting', signal => submitApp({ baseURL, expectedAccount: account.id, repository: repository.trim(), signal }), ({ submission }) => {
      setRepository('')
      setPage(previous => ({ next: previous?.next, submissions: [submission, ...(previous?.submissions ?? [])] }))
      setMessage(submission.proposal.manifest.name + ' submitted for review.')
    })
  }

  function review(id, status, feedback) {
    run('reviewing', signal => reviewSubmission({ baseURL, id, status, feedback, signal }), () => {
      setPage(previous => ({ ...previous, submissions: previous.submissions.filter(row => row.id !== id) }))
      setMessage('Decision recorded. You can find it in Reviewed.')
    })
  }

  return (
    <div className="submissions">
      <div className="collection-title">
        <h1>{admin ? 'App review' : 'Submit an app'}</h1>
        <button type="button" onClick={onClose} disabled={busy === 'submitting' || busy === 'reviewing'}>
          {admin ? 'Back to administration' : 'Back to App Store'}
        </button>
      </div>
      {!admin && (
        <form className="repo-intake" onSubmit={submit}>
          <label htmlFor="submission-url">Public GitHub repository</label>
          <div>
            <input id="submission-url" type="url" required maxLength={512} value={repository} ref={input}
              placeholder="https://github.com/owner/app" autoComplete="off"
              onChange={e => setRepository(e.target.value)} disabled={busy === 'submitting'} />
            <button type="submit" className="primary" disabled={!!busy || !repository.trim()}>
              {busy === 'submitting' ? 'Reading repository…' : 'Submit for review'}
            </button>
          </div>
          <p>We read <code>manifest.json</code> and optional <code>listing.json</code> from the repository root.
            Review covers the current commit on the default branch. Only submit apps you have permission to publish.</p>
        </form>
      )}
      <div className="submission-actions submission-heading">
        {admin ? ['pending', 'history'].map(name => (
          <button type="button" key={name} disabled={!!busy} aria-pressed={queue === name}
            onClick={() => setQueue(name)}>{name === 'pending' ? 'Pending' : 'Reviewed'}</button>
        )) : <h2>My submissions</h2>}
        <button type="button" className="icon-tool" disabled={!!busy} onClick={() => load()} aria-label="Refresh submissions">
          <ConsoleIcon name="refresh" />
        </button>
      </div>
      {error && <p className="malt-app__error" role="alert">{error}</p>}
      {message && <p className="submission-message" role="status">{message}</p>}
      {page?.submissions.map(item => (
        <Submission key={item.id} item={item} admin={admin} account={account} busy={!!busy}
          onReview={review} onReuse={url => { setRepository(url); input.current.focus() }} />
      ))}
      {busy === 'loading' && <p role="status">Loading submissions…</p>}
      {!busy && !error && !page?.next && page?.submissions.length === 0 &&
        <p className="submission-empty">{!admin ? 'Your submissions and review feedback will appear here.' :
          queue === 'pending' ? 'No apps waiting for review.' : 'No reviews yet.'}</p>}
      {page?.next && <button type="button" disabled={!!busy} onClick={() => load(page.next)}>Load more</button>}
    </div>
  )
}
