import Problem from './Problem.jsx'
import { useText } from '../i18n.js'
import React from 'react'
import { observer } from 'mobx-react-lite'

export default observer(function ProofPanel({ model, filePath }) {
  const t = useText()
  const file = filePath !== undefined
  const view = !file || model.proofView?.path === filePath ? model.proofView : null
  const panel = React.useRef(null)
  React.useEffect(() => {
    // A row command can be far below the start of the directory.
    if (model.proofOpen) panel.current?.scrollIntoView?.({ block: 'nearest' })
  }, [model.proofOpen, view?.path])
  const writer = view?.authentication?.source === 'Writer ArcSet'
  const valid = view?.verification?.valid
  const portable = valid && (writer ? view.gatewayProof : view.authentication)?.node
  return (
    <aside
      id="verification-panel"
      ref={panel}
      style={model.proofOpen ? undefined : { display: 'none' }}
      aria-label={file ? t('File ProofList') : t('Directory ProofList')}
      className="malt-app__proof-sidebar"
    >
      <div className="malt-app__proof-head">
        <h2>{writer ? t('Local Writer') : portable ? t('Gateway ProofList') : t('Verification')}</h2>
        <span className={valid ? 'is-valid' : undefined}>{t(model.proofVerificationLabel(view))}</span>
      </div>
      {view ? (
        <>
          <dl>
            <div>
              <dt>{t('Path')}</dt>
              <dd>{view.path || '/'}</dd>
            </div>
            {model.proofOpen && model.root ? (
              <>
                {model.localHead?.root === model.root ? (
                  <div>
                    <dt>{t('Main revision')}</dt>
                    <dd>{model.localHead.revision}</dd>
                  </div>
                ) : null}
                <div>
                  <dt>{t('Root')}</dt>
                  <dd>{model.root}</dd>
                </div>
              </>
            ) : null}
          </dl>
          {view.pending ? <p role="status">{t('Checking the path and content locally…')}</p> : null}
          {view.readError ? <p role="alert"><Problem message={view.readError} /></p> : null}
          {writer && valid ? (
            <>
              <p>{t('Your browser verified this path and its content using the local Writer ArcSet.')}</p>
              <div className="malt-app__proof-head">
                <h2>{t('Gateway ProofList')}</h2>
                {portable ? <span className="is-valid">{t('Verified locally')}</span> : null}
              </div>
              {view.fetchingProof ? <p role="status">{t('Fetching and verifying the ProofList…')}</p> : null}
              {view.proofError ? <p role="alert"><Problem message={view.proofError} /></p> : null}
              {!portable && !view.fetchingProof ? (
                <button type="button" disabled={model.interactionBusy} onClick={model.requestGatewayProof}>
                  {view.proofError ? t('Retry ProofList') : t('Get ProofList')}
                </button>
              ) : null}
            </>
          ) : null}
          {portable ? (
            <>
              {!writer ? <p>{t('Your browser verified the Gateway proof and the content locally.')}</p> : null}
              <div className="proof-actions">
                <button type="button" disabled={model.interactionBusy} onClick={model.downloadAuthenticationProof}>
                  {t('Download proof JSON')}
                </button>
                {model.docsURL ? (
                  <button type="button" disabled={model.interactionBusy} onClick={model.openVerifierPage}>
                    {t('Verify page')}
                  </button>
                ) : null}
              </div>
              {model.proofOpen ? <pre className="malt-app__proof-json">{model.proofText}</pre> : null}
            </>
          ) : null}
        </>
      ) : (
        <p>{t(file ? 'No verification details are available for this file.' : 'No verification details are available for this directory.')}</p>
      )}
    </aside>
  )
})
