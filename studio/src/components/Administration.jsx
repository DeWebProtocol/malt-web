import React, { Fragment } from 'react'
import { observer } from 'mobx-react-lite'

export default observer(function Administration({ model }) {
  return (
    <section aria-label="Administrator console" className="malt-app__account-panel">
      <div className="malt-app__account-panel-head">
        <div>
          <h2>Administration</h2>
          <p>Manage plans and storage quotas for all accounts, including your own.</p>
        </div>
        <button type="button" disabled={model.interactionBusy} onClick={model.closeAccountPanel}>
          Close
        </button>
      </div>
      {model.adminOverview ? (
        <div className="malt-app__admin-stats">
          <span>
            <strong>{model.adminOverview.users ?? model.adminUsers.length}</strong>Users
          </span>
          <span>
            <strong>{model.adminOverview.active_users ?? '—'}</strong>Active
          </span>
          <span>
            <strong>{model.adminOverview.pending_users ?? '—'}</strong>Pending
          </span>
          <span>
            <strong>{model.adminOverview.failed_users ?? '—'}</strong>Failed
          </span>
          <span>
            <strong>{model.formatStorage(model.adminOverview.total_used_bytes)}</strong>
            {' Stored '}
          </span>
          <span>
            <strong>{model.formatStorage(model.adminOverview.reserved_bytes)}</strong>
            {' Reserved '}
          </span>
          <span>
            <strong>{model.formatStorage(model.adminOverview.total_quota_bytes)}</strong>
            {' Allocated quota '}
          </span>
        </div>
      ) : null}
      <p className="malt-app__status-line">
        {
          " Administrators also use an account plan. Changing a plan updates the account's total storage limit. Existing Bucket capacities can be adjusted separately in Buckets → Settings. "
        }
      </p>
      {model.adminStatus ? (
        <p role="status" className="malt-app__status-line">
          {model.adminStatus}
        </p>
      ) : null}
      <div className="malt-app__admin-table-wrap">
        <table className="malt-app__admin-table">
          <thead>
            <tr>
              <th>User</th>
              <th>Registration</th>
              <th>Usage</th>
              <th>Plan</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {model.adminUsers.map((user) => (
              <tr key={user.id}>
                <td>
                  <strong>
                    {user.display_name || user.username}
                    {user.id === model.account?.id ? <Fragment>{' (you)'}</Fragment> : null}
                  </strong>
                  <span>
                    {user.email}
                    {' · @'}
                    {user.username}
                  </span>
                </td>
                <td>
                  <strong>{user.provisioning_state || 'active'}</strong>
                  <span>{user.created_at || '—'}</span>
                </td>
                <td>
                  {model.formatStorage(user.used_bytes)}
                  {' / '}
                  {model.formatStorage(user.quota_bytes)}
                </td>
                <td>
                  <select
                    disabled={model.interactionBusy}
                    aria-label={`Plan for ${user.username}`}
                    value={model.tierDrafts[user.id]}
                    onChange={(event) => {
                      model.tierDrafts = { ...model.tierDrafts, [user.id]: event.currentTarget.value }
                    }}
                  >
                    {model.availableTiers.map((tier) => (
                      <option key={tier} value={tier}>
                        {model.formatTier(tier)}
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
                    {' Save plan '}
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {model.error ? <p className="malt-app__error">{model.error}</p> : null}
    </section>
  )
})
