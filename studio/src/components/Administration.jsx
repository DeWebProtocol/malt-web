import Problem from './Problem.jsx'
import { useText } from '../i18n.js'
import AccountTime from './AccountTime.jsx'
import React, { Fragment, useState } from 'react'
import { observer } from 'mobx-react-lite'
import Submissions from './Submissions.jsx'

const registrationLabels = new Map([['pending', 'Pending'], ['failed', 'Failed'], ['active', 'Active']])

const CapacityRow = observer(function CapacityRow({ model, plan }) {
  const t = useText()
  const [draft, setDraft] = useState(String(plan.quota_bytes / 1024 ** 3))
  const [review, setReview] = useState(false)
  const bytes = Number(draft) * 1024 ** 3
  const valid = Number.isSafeInteger(bytes) && bytes > 0
  const name = model.formatTier(plan.id)
  const members = model.adminOverview.by_tier?.[plan.id] ?? 0
  return (
    <div className="plan-capacity-row">
      <label>
        <strong>{name}</strong>
        <input type="number" aria-label={t('{name} capacity in GB', { name })} min="0" step="any"
          value={draft} disabled={model.interactionBusy}
          onChange={(event) => { setDraft(event.currentTarget.value); setReview(false) }} />
        GB
      </label>
      <span>{t(members === 1 ? '{count} account' : '{count} accounts', { count: members })}</span>
      {review ? (
        <>
          <span>{model.formatTier(plan.id, plan.quota_bytes)} → {model.formatTier(plan.id, bytes)}</span>
          <button type="button" disabled={model.interactionBusy} onClick={() => setReview(false)}>{t('Cancel')}</button>
          <button type="button" disabled={model.interactionBusy} onClick={() => {
            setReview(false)
            model.changePlanCapacity(plan, bytes)
          }}>{t('Apply to all {name} accounts', { name })}</button>
        </>
      ) : (
        <button type="button" disabled={model.interactionBusy || !valid || bytes === plan.quota_bytes}
          onClick={() => setReview(true)}>{t('Review change')}</button>
      )}
      {!valid && <span>{t('Enter a positive capacity that converts to a whole number of bytes.')}</span>}
    </div>
  )
})

export default observer(function Administration({ model }) {
  const t = useText()
  const [reviewing, setReviewing] = useState(false)
  if (reviewing) return (
    <section aria-label={t('App review')} className="malt-app__account-panel">
      <Submissions key={model.account.id} baseURL={model.baseURL} account={model.account}
        admin onClose={() => setReviewing(false)} />
    </section>
  )
  return (
    <section aria-label={t('Administrator console')} className="malt-app__account-panel">
      <div className="malt-app__account-panel-head">
        <div>
          <h2>{t('Administration')}</h2>
          <p>{t('Manage plans and storage quotas for all accounts, including your own.')}</p>
        </div>
        <button type="button" disabled={model.interactionBusy} onClick={() => setReviewing(true)}>
          {t('Review apps')}
        </button>
        <button type="button" disabled={model.interactionBusy} onClick={model.closeAccountPanel}>
          {t('Close')}
        </button>
      </div>
      {model.adminOverview ? (
        <div className="malt-app__admin-stats">
          <span>
            <strong>{model.adminOverview.users ?? model.adminUsers.length}</strong>{t('Users')}
          </span>
          <span>
            <strong>{model.adminOverview.active_users ?? '—'}</strong>{t('Active')}
          </span>
          <span>
            <strong>{model.adminOverview.pending_users ?? '—'}</strong>{t('Pending')}
          </span>
          <span>
            <strong>{model.adminOverview.failed_users ?? '—'}</strong>{t('Failed')}
          </span>
          <span>
            <strong>{model.formatStorage(model.adminOverview.total_used_bytes)}</strong>
            {' ' + t('Stored') + ' '}
          </span>
          <span>
            <strong>{model.formatStorage(model.adminOverview.reserved_bytes)}</strong>
            {' ' + t('Reserved') + ' '}
          </span>
          <span>
            <strong>{model.formatStorage(model.adminOverview.total_quota_bytes)}</strong>
            {' ' + t('Allocated quota') + ' '}
          </span>
        </div>
      ) : null}
      {model.availableTiers.length > 0 && (
        <details className="plan-capacities">
          <summary>{t('Plan capacities')}</summary>
          <p>{t('Changes apply to current and future accounts. If usage exceeds the new limit, files stay available and additional storage is blocked.')}</p>
          {model.availableTiers.map((plan) => (
            <CapacityRow key={`${plan.id}-${plan.quota_bytes}`} plan={plan} model={model} />
          ))}
        </details>
      )}
      <p className="malt-app__status-line">
        {
          ' ' + t('Administrators also use an account plan. Changing a plan updates the account\'s total storage limit. Existing Bucket capacities can be adjusted separately in Buckets → Settings.') + ' '
        }
      </p>
      {model.adminStatus ? (
        <p role="status" className="malt-app__status-line">
          {t(model.adminStatus)}
        </p>
      ) : null}
      <div className="malt-app__admin-table-wrap">
        <table className="malt-app__admin-table">
          <thead>
            <tr>
              <th>{t('User')}</th>
              <th>{t('Registration')}</th>
              <th>{t('Usage')}</th>
              <th>{t('Plan')}</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {model.adminUsers.map((user) => (
              <tr key={user.id}>
                <td>
                  <strong>
                    {user.display_name || user.username}
                    {user.id === model.account?.id ? <Fragment>{' ' + t('(you)')}</Fragment> : null}
                  </strong>
                  <span>
                    {user.email}
                    {' · @'}
                    {user.username}
                  </span>
                </td>
                <td>
                  <strong>{t(registrationLabels.get(user.provisioning_state || 'active') || user.provisioning_state)}</strong>
                  <span><AccountTime value={user.created_at} /></span>
                </td>
                <td>
                  {model.formatStorage(user.used_bytes)}
                  {' / '}
                  {model.formatStorage(user.quota_bytes)}
                </td>
                <td>
                  <select
                    disabled={model.interactionBusy}
                    aria-label={t('Plan for {user}', { user: user.username })}
                    value={model.tierDrafts[user.id]}
                    onChange={(event) => {
                      model.tierDrafts = { ...model.tierDrafts, [user.id]: event.currentTarget.value }
                    }}
                  >
                    {model.availableTiers.map((tier) => (
                      <option key={tier.id} value={tier.id}>
                        {model.formatTier(tier.id, tier.quota_bytes)}
                      </option>
                    ))}
                  </select>
                </td>
                <td>
                  <button
                    type="button"
                    disabled={model.interactionBusy || model.tierDrafts[user.id] === user.tier}
                    onClick={(event) => {
                      model.changeUserTier(user)
                    }}
                  >
                    {' ' + t('Save plan') + ' '}
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {model.error ? <p className="malt-app__error"><Problem message={model.error} /></p> : null}
    </section>
  )
})
