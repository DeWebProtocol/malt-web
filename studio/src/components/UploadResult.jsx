import { useText } from '../i18n.js'
import React, { Fragment } from 'react'
import { observer } from 'mobx-react-lite'

export default observer(function UploadResult({ model }) {
  const t = useText()
  return (
    <section className="malt-app__result">
      <dl>
        <div>
          <dt>{t('Candidate root')}</dt>
          <dd>{model.uploadResult.candidateRoot}</dd>
        </div>
        <div>
          <dt>{t('Changes')}</dt>
          <dd>{model.uploadResult.files.length}</dd>
        </div>
        {model.uploadResult.gatewayPush?.branch ? (
          <div>
            <dt>{t('Conflict branch')}</dt>
            <dd>{model.uploadResult.gatewayPush.branch.name}</dd>
          </div>
        ) : null}
      </dl>
      {!model.uploadResult.selected ? (
        <p className="malt-app__status-line">
          {model.uploadResult.gatewayPush?.status === 'branched' ? (
            <Fragment>
              {' ' + t('This candidate is preserved on a conflict branch. Opening it locally does not replace main.') + ' '}
            </Fragment>
          ) : (
            <Fragment>
              {' ' + t('Write receipts do not authenticate a root transition. Review this candidate before opening it.') + ' '}
            </Fragment>
          )}
        </p>
      ) : null}
      {!model.uploadResult.selected ? (
        <div className="malt-app__button-row">
          <button type="button" disabled={model.interactionBusy} onClick={model.openCandidateRoot}>
            {model.uploadResult.gatewayPush?.status === 'branched'
              ? t('Open conflict candidate')
              : t('Open candidate root')}
          </button>
        </div>
      ) : null}
      <div className="malt-app__panel">
        <h2>{t('Changes')}</h2>
        <pre>{model.uploadText}</pre>
      </div>
    </section>
  )
})
