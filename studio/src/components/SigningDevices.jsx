import Problem from './Problem.jsx'
import { useText } from '../i18n.js'
import React, { Fragment } from 'react'
import { observer } from 'mobx-react-lite'

import './SigningDevices.css'
import AccountTime from './AccountTime.jsx'
import { useModel } from '../state/store.js'
import { createSigningDevicesModel } from './SigningDevicesModel.js'

export default observer(function SigningDevices(props) {
  const t = useText()
  const model = useModel(createSigningDevicesModel, props)
  return (
    <>
      <section data-signingdevices="" aria-label={t('Signing devices')} className="devices malt-app__passkeys">
        <div data-signingdevices="">
          <h3 data-signingdevices="">{t('Signing devices')}</h3>
          <p data-signingdevices="">
            {t('Removing a label only hides its name. Revoke a login below to stop device access. Earlier signatures stay verifiable.')}
          </p>
        </div>
        {model.browser ? (
          <details data-signingdevices="">
            <summary data-signingdevices="">
              {t('This browser')}{' · '}
              {model.browser.name}
            </summary>
            <code data-signingdevices="">{model.browser.id}</code>
            <code data-signingdevices="">
              {model.browser.format} {model.browser.public_key}
            </code>
          </details>
        ) : null}
        {model.keys.length ? (
          <div data-signingdevices="" className="malt-app__passkey-list">
            {model.keys.map((key) => (
              <div data-signingdevices="" key={key.id}>
                <span data-signingdevices="">
                  <strong data-signingdevices="">{key.name || t('Unnamed key')}</strong>
                  {key.id === model.browser?.id ? <Fragment>{' · '}{t('This browser')}</Fragment> : null}
                  <small data-signingdevices="">
                    {key.format === 'ssh' ? 'SSH Ed25519' : 'Ed25519'}{' '}
                    {key.method ? (
                      <Fragment>
                        {' · '}
                        {t(model.deviceSource(key.method))}
                      </Fragment>
                    ) : null}
                    {' · '}
                    {t(key.labeled ? 'Labeled' : 'No label')}
                  </small>
                  {key.labeled && key.observed_name && key.observed_name !== key.name ? (
                    <small data-signingdevices="">
                      {t('Last device')}{' · '}
                      {key.observed_name}
                    </small>
                  ) : null}
                  <code data-signingdevices="">{key.id}</code>
                  <small data-signingdevices="">
                    {t('Added')}{' '}
                    <AccountTime value={key.created_at} />{' '}
                    {key.last_seen_at ? (
                      <Fragment>
                        {' · '}{t('Last used')}{' '}
                        <AccountTime value={key.last_seen_at} />
                      </Fragment>
                    ) : null}
                  </small>
                </span>
                <div data-signingdevices="" className="actions">
                  <button
                    data-signingdevices=""
                    type="button"
                    disabled={props.disabled || model.busy}
                    onClick={(event) => {
                      model.edit(key)
                    }}
                  >
                    {t(key.labeled ? 'Rename' : 'Add label')}
                  </button>
                  {key.labeled ? (
                    <button
                      data-signingdevices=""
                      type="button"
                      disabled={props.disabled || model.busy}
                      onClick={(event) => {
                        model.clearLabel(key.id)
                      }}
                    >
                      {t('Remove label')}
                    </button>
                  ) : null}
                </div>
              </div>
            ))}
          </div>
        ) : !model.busy && !model.failure ? (
          <p data-signingdevices="" className="malt-app__empty">
            {t('Keys appear here when you push a commit.')}
          </p>
        ) : null}
        {model.editing ? (
          <form
            data-signingdevices=""
            onSubmit={(event) => {
              event.preventDefault()
              model.save(event)
            }}
          >
            {model.editing.id ? (
              <code data-signingdevices="">{model.editing.id}</code>
            ) : (
              <label data-signingdevices="">
                {t('Public key')}
                <input
                  data-signingdevices=""
                  required
                  maxLength="1024"
                  autoComplete="off"
                  spellCheck="false"
                  disabled={props.disabled || model.busy}
                  placeholder={t('Paste malt signing-key output or an Ed25519 public key')}
                  value={model.pasted}
                  onChange={(event) => {
                    model.pasted = event.currentTarget.value
                  }}
                />
              </label>
            )}
            <label data-signingdevices="">
              {t('Device label')}
              <input
                data-signingdevices=""
                maxLength="64"
                required
                autoComplete="off"
                disabled={props.disabled || model.busy}
                placeholder={t('Work laptop')}
                value={model.name}
                onChange={(event) => {
                  model.name = event.currentTarget.value
                }}
              />
            </label>
            <div data-signingdevices="" className="actions">
              <button
                data-signingdevices=""
                type="submit"
                disabled={props.disabled || model.busy || !model.name.trim()}
              >
                {t('Save label')}
              </button>
              <button
                data-signingdevices=""
                type="button"
                disabled={model.busy}
                onClick={(event) => {
                  model.edit(null)
                }}
              >
                {t('Cancel')}
              </button>
            </div>
          </form>
        ) : (
          <div data-signingdevices="" className="actions">
            <button
              data-signingdevices=""
              type="button"
              disabled={props.disabled || model.busy}
              onClick={(event) => {
                model.edit({})
              }}
            >
              {t('Label a public key')}
            </button>
            {model.browser && !model.keys.some((key) => key.id === model.browser.id) ? (
              <button
                data-signingdevices=""
                type="button"
                disabled={props.disabled || model.busy}
                onClick={(event) => {
                  model.edit(model.browser)
                }}
              >
                {t('Label this browser')}
              </button>
            ) : null}
          </div>
        )}
        <div data-signingdevices="">
          <h3 data-signingdevices="">{t('Device logins')}</h3>
          <p data-signingdevices="">
            {t('Revoking a login disables that credential. Earlier signed commits stay verifiable.')}
          </p>
        </div>
        {model.devices.length ? (
          <div data-signingdevices="" className="malt-app__passkey-list">
            {model.devices.map((device) => (
              <div data-signingdevices="" key={device.id}>
                <span data-signingdevices="">
                  <strong data-signingdevices="">{device.name}</strong>
                  <small data-signingdevices="">
                    {t('Login ID')}{' · '}
                    {device.id}
                  </small>
                  <code data-signingdevices="">{device.fingerprint}</code>
                  <small data-signingdevices="">
                    {t('Added')}{' '}
                    <AccountTime value={device.created_at} />
                  </small>
                  {device.revoked_at ? (
                    <small data-signingdevices="">
                      {t('Revoked')}{' '}
                      <AccountTime value={device.revoked_at} />
                    </small>
                  ) : null}
                </span>
                {!device.revoked_at ? (
                  <div data-signingdevices="" className="actions">
                    {model.revoking === device.id ? (
                      <Fragment>
                        <button
                          data-signingdevices=""
                          type="button"
                          disabled={props.disabled || model.busy}
                          onClick={(event) => {
                            model.revoke(device.id)
                          }}
                        >
                          {t('Confirm revocation')}
                        </button>
                        <button
                          data-signingdevices=""
                          type="button"
                          disabled={model.busy}
                          onClick={(event) => {
                            model.revoking = ''
                          }}
                        >
                          {t('Cancel')}
                        </button>
                      </Fragment>
                    ) : (
                      <button
                        data-signingdevices=""
                        type="button"
                        disabled={props.disabled || model.busy}
                        onClick={(event) => {
                          model.revoking = device.id
                        }}
                      >
                        {t('Revoke login')}
                      </button>
                    )}
                  </div>
                ) : null}
              </div>
            ))}
          </div>
        ) : !model.busy && !model.failure ? (
          <p data-signingdevices="" className="malt-app__empty">
            {t('No device logins.')}
          </p>
        ) : null}
        {model.failure ? (
          <p data-signingdevices="" role="alert" className="malt-app__error">
            <Problem message={model.failure} />{' '}
            <button
              data-signingdevices=""
              type="button"
              disabled={props.disabled || model.busy}
              onClick={model.refresh}
            >
              {t('Refresh devices')}
            </button>
          </p>
        ) : null}
      </section>
    </>
  )
})
