import Problem from './Problem.jsx'
import { useText } from '../i18n.js'
import React, { Fragment } from 'react'
import { observer } from 'mobx-react-lite'
import AccountTime from './AccountTime.jsx'
import KeyProviderPicker from './KeyProviderPicker.jsx'
import SigningDevices from './SigningDevices.jsx'
import Sharing from './Members.jsx'
import { AccessTokens } from './Access.jsx'
import GoogleAccess from './GoogleAccess.jsx'
export default observer(function AccountSettings({ model }) {
  const t = useText()
  return (
    <section aria-label={t('Profile')} className="malt-app__account-panel">
      <div className="malt-app__account-panel-head">
        <div>
          <h2>{t('Profile')}</h2>
          <p>{t('Manage your account, signing devices and sign-in methods.')}</p>
        </div>
        <button type="button" disabled={model.interactionBusy} onClick={model.closeAccountPanel}>
          {t('Close')}
        </button>
      </div>
      {model.error ? (
        <p role="alert" className="malt-app__error">
          <Problem message={model.error} />
        </p>
      ) : null}
      <div className="profile-sections">
        <form
          className="malt-app__profile-form"
          onSubmit={(event) => {
            event.preventDefault()
            model.saveProfile(event)
          }}
        >
          <h3>{t('Account details')}</h3>
          <label>
            <span>{t('Display name')}</span>
            <input
              disabled={model.interactionBusy}
              autoComplete="name"
              value={model.profileDraft.display_name}
              onChange={(event) => {
                model.profileDraft = { ...model.profileDraft, display_name: event.currentTarget.value }
              }}
            />
          </label>
          <label>
            <span>{t('Email')}</span>
            <input
              disabled
              type="email"
              value={model.profileDraft.email}
              onChange={(event) => {
                model.profileDraft = { ...model.profileDraft, display_name: event.currentTarget.value }
              }}
            />
          </label>
          <label>
            <span>{t('Username')}</span>
            <input value={model.account?.username} disabled />
          </label>
          <label>
            <span>{t('IPA writer performance')}</span>
            <select
              disabled={model.interactionBusy}
              onChange={(event) => {
                model.ipaWriterPreference = event.currentTarget.value
                model.updateIPAWriterPreference(event)
              }}
              value={model.ipaWriterPreference}
            >
              <option value="auto">{t('Auto (recommended)')}</option>
              <option value="direct">{t('Direct · lowest memory')}</option>
              <option value="compact">{t('Compact · balanced')}</option>
              <option value="fast">{t('Fast · high-memory opt-in')}</option>
            </select>
            <small>
              {t('Fast is used only when the browser reports at least 8 GiB memory and 8 logical processors. IPA failures fall back to smaller IPA profiles, never to KZG.')}
            </small>
          </label>
          <div className="malt-app__profile-facts">
            <span>
              <strong>{t('Plan')}</strong>
              {model.formatTier(model.account?.tier, model.account?.quota_bytes)}{' '}
              {model.isAdmin ? (
                <button type="button" disabled={model.interactionBusy} onClick={model.openConsole}>
                  {t('Change plan')}
                </button>
              ) : null}
            </span>
            <span>
              <strong>{t('Storage used')}</strong>
              {model.formatStorage(model.account?.used_bytes)}
            </span>
            <span>
              <strong>{t('Storage quota')}</strong>
              {model.formatStorage(model.account?.quota_bytes)}
            </span>
          </div>
          <div className="malt-app__button-row">
            <button type="submit" disabled={model.interactionBusy}>
              {t('Save profile')}
            </button>
          </div>
        </form>
        <div className="profile-security">
          <GoogleAccess key={model.account?.id} account={model.account?.id} link disabled={model.interactionBusy} />
          {model.sessionAuthenticated && model.identity ? (
            <KeyProviderPicker
              modelValue={model.providerChoice}
              probe={model.signing.probeExtension}
              disabled={model.interactionBusy}
              customName={model.kmsProps.kmsProviderName}
              onUpdateModelValue={model.selectProvider}
            />
          ) : null}
          {model.sessionAuthenticated && model.identity ? (
            <SigningDevices
              key={model.activeProfile + '-' + model.providerChoice}
              publicKey={model.selectedPublicKey}
              baseURL={model.baseURL}
              expectedAccount={model.account?.id}
              author={model.identity.principal_id}
              tenant={model.identity.tenant_id}
              disabled={model.interactionBusy}
            />
          ) : null}
        </div>
        {model.sessionAuthenticated && model.account && (
          <Fragment key={model.account.id}>
            <AccessTokens account={model.account.id} buckets={model.buckets.slice()} />
            <Sharing account={model.account.id} buckets={model.buckets.slice()} reload={model.refreshBuckets} />
          </Fragment>
        )}
        <section aria-label={t('Passkeys')} className="malt-app__passkeys">
          <div>
            <h3>{t('Passkeys')}</h3>
            <p>{t('Keep another working sign-in method before removing a passkey. This does not remove keys used to sign commits or decrypt files.')}</p>
            <p>{t('Use your device screen lock, fingerprint, or security key for phishing-resistant sign-in.')}</p>
          </div>
          {model.canUsePasskeys ? (
            <div className="malt-app__passkey-create">
              <input
                disabled={model.interactionBusy}
                maxLength="64"
                autoComplete="off"
                placeholder={t('This device')}
                aria-label={t('Passkey name')}
                value={model.passkeyName}
                onChange={(event) => {
                  model.passkeyName = event.currentTarget.value
                }}
              />
              <button type="button" disabled={model.interactionBusy} onClick={model.addPasskey}>
                {t('Add passkey')}
              </button>
            </div>
          ) : (
            <p className="malt-app__status-line">
              {t('Passkeys require HTTPS and a browser with WebAuthn support.')}
            </p>
          )}
          {model.passkeys.length ? (
            <div className="malt-app__passkey-list">
              {model.passkeys.map((passkey) => (
                <div key={passkey.id}>
                  <span>
                    <strong>{passkey.name}</strong>
                    <small>
                      {t('Added')} <AccountTime value={passkey.created_at} />
                      {passkey.last_used_at ? (
                        <Fragment>
                          {' · '}{t('Last used')} <AccountTime value={passkey.last_used_at} />
                        </Fragment>
                      ) : null}
                    </small>
                  </span>
                  <button
                    type="button"
                    disabled={model.interactionBusy}
                    onClick={(event) => {
                      model.removePasskey(passkey)
                    }}
                  >
                    {t('Remove')}
                  </button>
                </div>
              ))}
            </div>
          ) : (
            <p className="malt-app__empty">{t('No passkeys registered yet.')}</p>
          )}
        </section>
      </div>
    </section>
  )
})
