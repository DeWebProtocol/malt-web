import React, { Fragment } from 'react'
import { observer } from 'mobx-react-lite'

export default observer(function UploadResult({ model }) {
  return (
    <section className="malt-app__result">
      <dl>
        <div>
          <dt>Candidate root</dt>
          <dd>{model.uploadResult.candidateRoot}</dd>
        </div>
        <div>
          <dt>Changes</dt>
          <dd>{model.uploadResult.files.length}</dd>
        </div>
        {model.uploadResult.gatewayPush?.branch ? (
          <div>
            <dt>Conflict branch</dt>
            <dd>{model.uploadResult.gatewayPush.branch.name}</dd>
          </div>
        ) : null}
      </dl>
      {!model.uploadResult.selected ? (
        <p className="malt-app__status-line">
          {model.uploadResult.gatewayPush?.status === 'branched' ? (
            <Fragment>
              {' This candidate is preserved on a conflict branch. Opening it locally does not replace main. '}
            </Fragment>
          ) : (
            <Fragment>
              {' Write receipts do not authenticate a root transition. Review this candidate before opening it. '}
            </Fragment>
          )}
        </p>
      ) : null}
      {!model.uploadResult.selected ? (
        <div className="malt-app__button-row">
          <button type="button" disabled={model.interactionBusy} onClick={model.openCandidateRoot}>
            {model.uploadResult.gatewayPush?.status === 'branched'
              ? 'Open conflict candidate'
              : 'Open candidate root'}
          </button>
        </div>
      ) : null}
      <div className="malt-app__panel">
        <h2>Changes</h2>
        <pre>{model.uploadText}</pre>
      </div>
    </section>
  )
})
