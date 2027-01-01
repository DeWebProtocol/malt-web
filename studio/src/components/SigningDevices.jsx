import React, { Fragment } from 'react'
import { observer } from 'mobx-react-lite'

import './SigningDevices.css'
import { useModel } from '../state/store.js'
import { createSigningDevicesModel } from './SigningDevicesModel.js'

export default observer(function SigningDevices(props) {
  const model = useModel(createSigningDevicesModel, props)
  return (
    <>
      <section data-signingdevices="" aria-label="Signing devices" className="devices malt-app__passkeys">
        <div data-signingdevices="">
          <h3 data-signingdevices="">Signing devices</h3>
          <p data-signingdevices="">
            Removing a label only hides its name. Revoke a login below to stop device access. Earlier signatures stay verifiable.
          </p>
        </div>
        {model.browser ? (
          <details data-signingdevices="">
            <summary data-signingdevices="">
              {'This browser · '}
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
                  <strong data-signingdevices="">{key.name || 'Unnamed key'}</strong>
                  {key.id === model.browser?.id ? <Fragment>{' · This browser'}</Fragment> : null}
                  <small data-signingdevices="">
                    {key.format === 'ssh' ? 'SSH Ed25519' : 'Ed25519'}{' '}
                    {key.method ? (
                      <Fragment>
                        {' · '}
                        {model.deviceSource(key.method)}
                      </Fragment>
                    ) : null}
                    {' · '}
                    {key.labeled ? 'Labeled' : 'No label'}
                  </small>
                  {key.labeled && key.observed_name && key.observed_name !== key.name ? (
                    <small data-signingdevices="">
                      {' Last device · '}
                      {key.observed_name}
                    </small>
                  ) : null}
                  <code data-signingdevices="">{key.id}</code>
                  <small data-signingdevices="">
                    {' Added '}
                    {model.displayTime(key.created_at)}{' '}
                    {key.last_seen_at ? (
                      <Fragment>
                        {' · Last used '}
                        {model.displayTime(key.last_seen_at)}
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
                    {key.labeled ? 'Rename' : 'Label'}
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
                      Remove label
                    </button>
                  ) : null}
                </div>
              </div>
            ))}
          </div>
        ) : !model.busy && !model.failure ? (
          <p data-signingdevices="" className="malt-app__empty">
            Keys appear here when you push a commit.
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
                {' Public key '}
                <input
                  data-signingdevices=""
                  required
                  maxLength="1024"
                  autoComplete="off"
                  spellCheck="false"
                  disabled={props.disabled || model.busy}
                  placeholder="Paste malt signing-key output or an Ed25519 public key"
                  value={model.pasted}
                  onChange={(event) => {
                    model.pasted = event.currentTarget.value
                  }}
                />
              </label>
            )}
            <label data-signingdevices="">
              {' Device label '}
              <input
                data-signingdevices=""
                maxLength="64"
                required
                autoComplete="off"
                disabled={props.disabled || model.busy}
                placeholder="Work laptop"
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
                Save label
              </button>
              <button
                data-signingdevices=""
                type="button"
                disabled={model.busy}
                onClick={(event) => {
                  model.edit(null)
                }}
              >
                Cancel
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
              Label a public key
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
                {' Label this browser '}
              </button>
            ) : null}
          </div>
        )}
        <div data-signingdevices="">
          <h3 data-signingdevices="">Device logins</h3>
          <p data-signingdevices="">
            Revoking a login disables that credential. Earlier signed commits stay verifiable.
          </p>
        </div>
        {model.devices.length ? (
          <div data-signingdevices="" className="malt-app__passkey-list">
            {model.devices.map((device) => (
              <div data-signingdevices="" key={device.id}>
                <span data-signingdevices="">
                  <strong data-signingdevices="">{device.name}</strong>
                  <small data-signingdevices="">
                    {'Login ID · '}
                    {device.id}
                  </small>
                  <code data-signingdevices="">{device.fingerprint}</code>
                  <small data-signingdevices="">
                    {'Added '}
                    {model.displayTime(device.created_at)}
                  </small>
                  {device.revoked_at ? (
                    <small data-signingdevices="">
                      {'Revoked '}
                      {model.displayTime(device.revoked_at)}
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
                          Confirm revocation
                        </button>
                        <button
                          data-signingdevices=""
                          type="button"
                          disabled={model.busy}
                          onClick={(event) => {
                            model.revoking = ''
                          }}
                        >
                          Cancel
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
                        Revoke login
                      </button>
                    )}
                  </div>
                ) : null}
              </div>
            ))}
          </div>
        ) : !model.busy && !model.failure ? (
          <p data-signingdevices="" className="malt-app__empty">
            No device logins.
          </p>
        ) : null}
        {model.failure ? (
          <p data-signingdevices="" role="alert" className="malt-app__error">
            {model.failure}{' '}
            <button
              data-signingdevices=""
              type="button"
              disabled={props.disabled || model.busy}
              onClick={model.refresh}
            >
              Refresh devices
            </button>
          </p>
        ) : null}
      </section>
    </>
  )
})
