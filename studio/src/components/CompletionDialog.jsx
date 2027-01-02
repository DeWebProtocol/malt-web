import React, { useEffect, useRef, useState } from 'react'
import { observer } from 'mobx-react-lite'
import { useLocale, useText } from '../i18n.js'
import { completionText } from '../apps/completion-copy.mjs'
import './CompletionDialog.css'

// Escape directional formatting in untrusted display values. Keep record
// previews literal and never pass them through a rich text renderer.
const display = value => String(value).replace(/[\u0000-\u001f\u007f\u061c\u200e\u200f\u202a-\u202e\u2066-\u2069]/g,
  c => '\\u'+c.charCodeAt(0).toString(16).padStart(4,'0'))

function Info({rows}) {
  return <dl>{rows.map(([label,value]) => value == null ? null :
    <React.Fragment key={label}><dt>{label}</dt><dd><bdi>{display(value)}</bdi></dd></React.Fragment>)}</dl>
}

// Show the changed fields first. On ticket pages trim only the identical
// prefix and suffix, retaining the original order and all changed rows.
function delta(before, after) {
  const same = (left,right) => JSON.stringify(left) === JSON.stringify(right)
  if (Array.isArray(after)) {
    const prev = before ?? []
    let start = 0
    let end = 0
    const count = Math.min(prev.length,after.length)
    while (start < count && same(prev[start],after[start])) start++
    while (start + end < count && same(prev.at(-1-end),after.at(-1-end))) end++
    return [prev,after].map(rows=>rows.slice(start,rows.length-end))
  }
  const changed = Object.keys({...before,...after}).filter(k=>!same(before[k],after[k]))
  return [before,after].map(record=>Object.fromEntries(changed.filter(k=>Object.hasOwn(record,k)).map(k=>[k,record[k]])))
}

function Records({t,values}) {
  return <div className="completion-changes">
    {values.map((value,index)=><div key={index}>
      <small>{index ? t.after : t.before}</small>
      <pre dir="ltr">{JSON.stringify(value,null,2).split('\n').map(display).join('\n')}</pre>
    </div>)}
  </div>
}

function Edit({t,edit:{path,before,after}}) {
  return <section className="completion-edit">
    <strong>{path}</strong>
    <Records t={t} values={delta(before,after)}/>
    <details>
      <summary>{t.record}</summary>
      <Records t={t} values={[before,after]}/>
    </details>
  </section>
}

export default observer(function CompletionDialog({model}) {
  const language = useLocale()
  const t = completionText(language)
  const tr = useText()
  const modal = useRef(null)
  const controller = useRef(null)
  const [flow,setFlow] = useState(null)
  const [busy,setBusy] = useState(false)
  const [step,setStep] = useState('')
  const [error,setError] = useState('')
  const [text,setText] = useState('')
  const [preview,setPreview] = useState(null)
  const [outcome,setOutcome] = useState(null)
  const [copied,setCopied] = useState(false)
  useEffect(()=>()=>controller.current?.abort(),[])
  useEffect(()=>{
    const article = modal.current?.querySelector('article')
    if (article) article.scrollTop = 0
  },[step])

  function open() {
    setError('')
    setText('')
    setPreview(null)
    setOutcome(null)
    setCopied(false)
    setBusy(false)
    setFlow(null)
    setStep('')
    controller.current = new AbortController()
    try {
      const review = model.beginAgentReview(controller.current.signal)
      setFlow(review)
      if (review.pending) setOutcome({...review.pending,status:'unconfirmed'})
      setStep(review.pending ? 'pending' : review.enrolled ? 'paste' : 'enroll')
    } catch { setError('failed') }
    modal.current.showModal()
  }

  async function perform(action) {
    const {signal} = controller.current
    if (busy || signal.aborted) return
    setBusy(true)
    setError('')
    try {
      if (action === 'archive') {
        if (window.confirm(t.archivePrompt)) {
          await flow.archive()
          modal.current.close()
        }
      } else if (action === 'enroll') {
        await flow.enroll()
        setStep('paste')
      } else if (action === 'inspect') {
        setPreview(await flow.inspect(text))
        setStep('approve')
      } else {
        const result = action === 'approve' ? await flow.approve(preview.fingerprint) : await flow.reconcile()
        setOutcome(result)
        setStep(result.status === 'unconfirmed' ? 'pending' : 'complete')
      }
    } catch (e) {
      setError(action === 'pending' ? 'unconfirmed' : e.message === 'INVALID_INTENT' ? 'invalid' :
        e.message === 'STALE_APPROVAL' ? 'stale' :
          ['INVALID_TODO_VIEW','INELIGIBLE_TASK','UNSAFE_COMPLETION'].includes(e.code) ? 'unsafe' : 'failed')
      if (action === 'approve') setStep('')
    } finally { setBusy(false) }
  }

  const base = flow?.base
  return <>
    <button type="button" data-testid="agent-approval" className="completion-open"
      disabled={model.appBusy || model.appEditing || model.newerHeadAvailable} onClick={open}>{t.open}</button>
    <dialog className="completion-dialog" ref={modal} aria-label={t.title}
      onCancel={event=>{if(busy) event.preventDefault()}} onClose={()=>{
        controller.current?.abort()
        setStep('')
        setError('')
        setFlow(null)
        setText('')
        setPreview(null)
        setOutcome(null)
      }}>
      <article>
        <small>Studio · Todo</small><h2>{t.title}</h2>
        {base && <Info rows={[[tr('Gateway'),base.service],[tr('Bucket'),base.bucket],
          [t.account,base.account+' / '+base.principal]]}/>}
        {step === 'enroll' && <p>{t.key}</p>}
        {step === 'paste' && <>
          <p>{t.request}</p>
          <div className="completion-code"><code data-testid="challenge">{base.request}</code>
            <button type="button" onClick={async()=>{
              try { await navigator.clipboard.writeText(base.request); setCopied(true) }
              catch { modal.current.querySelector('code')?.focus() }
            }}>{copied?t.copied:t.copy}</button></div>
          <label>{t.paste}<textarea data-testid="proposal" value={text} maxLength={2048}
            spellCheck={false} disabled={busy} onChange={e=>setText(e.target.value)} /></label>
        </>}
        {step === 'approve' && <>
          <div className="completion-target">
            <small>{t.completeState} · {preview.day}</small>
            <h3><bdi>{display(preview.title)}</bdi></h3>
            <span>{t.project} <bdi>{preview.intent.project}</bdi> · {t.task} <bdi>{preview.intent.task}</bdi> · Todo {base.version}</span>
          </div>
          <p>{t.review}</p>
          {preview.edits.map(edit=><Edit key={edit.path} edit={edit} t={t}/>)}
          <details className="completion-binding">
            <summary>{t.binding}</summary>
            <Info rows={[[t.version,base.version+' · '+base.release],[t.base,base.revision+' · '+base.commit],
              [tr('Root'),base.root],['ID',base.request],[t.keyId,preview.signer],[t.hash,preview.fingerprint]]}/>
          </details>
        </>}
        {base && ['paste','approve'].includes(step) && <p>{t.expires} · {new Date(base.expires).toLocaleString(language)} · {base.zone}</p>}
        {outcome && <div role="status" data-testid="outcome" data-status={outcome.status}>
          <h3>{t[outcome.status]}</h3>
          <Info rows={[['ID',outcome.request],[outcome.branch || tr('Commit'),outcome.commit],
            [tr('Root'),outcome.root],['main',outcome.main === outcome.commit ? null : outcome.main]]}/>
        </div>}
        {step === 'pending' && !outcome && !error && <p>{t.unconfirmed}</p>}
        {error && <p role="alert">{t[error]}</p>}
      </article>
      <footer>
        <button type="button" disabled={busy} onClick={()=>modal.current.close()}>{t.close}</button>
        {step === 'pending' && flow?.pending && <button type="button" disabled={busy}
          onClick={()=>void perform('archive')}>{t.archive}</button>}
        {step === 'complete' ? <button type="button" className="primary" onClick={()=>location.reload()}>{t.refresh}</button> :
          step && <button type="button" className="primary" data-testid={step === 'paste'?'inspect':step}
            disabled={busy || (step === 'paste' && !text.trim())}
            onClick={event=>{if(event.nativeEvent.isTrusted) void perform(step === 'paste'?'inspect':step)}}>
            {busy?t.waiting:t[step === 'paste'?'inspect':step]}
          </button>}
      </footer>
    </dialog>
  </>
})
