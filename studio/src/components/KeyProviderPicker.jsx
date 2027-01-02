import { useText } from '../i18n.js'
import React, { Fragment } from 'react'
import { observer } from 'mobx-react-lite'

import './KeyProviderPicker.css'
import { useModel } from '../state/store.js'
import { createKeyProviderPickerModel } from './KeyProviderPickerModel.js'

export default observer(function KeyProviderPicker(props) {
  const t = useText()
  const model = useModel(createKeyProviderPickerModel, props)
  return (
    <>
      <section data-keyproviderpicker="" aria-label={t('Key provider')} className="providers malt-app__passkeys">
        <div data-keyproviderpicker="">
          <h3 data-keyproviderpicker="">{t('Key provider')}</h3>
          {model.managed ? (
            <p data-keyproviderpicker="">
              {t('Your host manages signing with')}{' '}
              <strong data-keyproviderpicker="">{props.customName || t('a custom provider')}</strong>
            </p>
          ) : (
            <p data-keyproviderpicker="">{t('Choose where this browser keeps your signing keys.')}</p>
          )}
        </div>
        {!model.managed ? (
          <Fragment>
            <div data-keyproviderpicker="" className="malt-app__passkey-list">
              <div data-keyproviderpicker="">
                <div data-keyproviderpicker="">
                  <strong data-keyproviderpicker="">MALT Extension</strong>{' '}
                  <span data-keyproviderpicker="" className="recommended">
                    {t('Recommended')}
                  </span>
                  <p data-keyproviderpicker="">{t('Keep keys separate from the Console.')}</p>
                  <small data-keyproviderpicker="">
                    <a
                      data-keyproviderpicker=""
                      href="https://github.com/DeWebProtocol/malt-extension/tree/e95476f9493c38fda995145beffcf68cb828680b#build-and-install"
                      target="_blank"
                      rel="noopener noreferrer"
                    >
                      {t('Installation guide')}
                    </a>
                    {' · '}{t('Developer preview')}{' · '}{t('Load unpacked')}
                  </small>
                </div>
                <button
                  data-keyproviderpicker=""
                  type="button"
                  aria-label={t('Use MALT Extension')}
                  aria-pressed={props.modelValue === 'extension'}
                  disabled={props.disabled || props.modelValue === 'extension' || model.detection !== 'available'}
                  onClick={(event) => {
                    props.onUpdateModelValue('extension')
                  }}
                >
                  {t(props.modelValue === 'extension' ? 'Selected' : 'Use extension')}
                </button>
              </div>
              <div data-keyproviderpicker="">
                <div data-keyproviderpicker="">
                  <strong data-keyproviderpicker="">{t('Built-in provider')}</strong>
                  <p data-keyproviderpicker="">{t('Store keys in this browser. No installation needed.')}</p>
                </div>
                <button
                  data-keyproviderpicker=""
                  type="button"
                  aria-label={t('Use built-in provider')}
                  aria-pressed={props.modelValue === 'builtin'}
                  disabled={props.disabled || props.modelValue === 'builtin'}
                  onClick={(event) => {
                    props.onUpdateModelValue('builtin')
                  }}
                >
                  {t(props.modelValue === 'builtin' ? 'Selected' : 'Use built-in')}
                </button>
              </div>
            </div>
            <div data-keyproviderpicker="" className="availability">
              <span data-keyproviderpicker="" role="status">
                {model.detection === 'checking' ? (
                  <Fragment>{t('Checking for MALT Extension…')}</Fragment>
                ) : model.detection === 'available' ? (
                  <Fragment>{t('MALT Extension detected.')}</Fragment>
                ) : model.detection === 'failed' ? (
                  <Fragment>{t('Could not reach MALT Extension.')}</Fragment>
                ) : (
                  <Fragment>{t('MALT Extension not detected.')}</Fragment>
                )}
              </span>
              <button
                data-keyproviderpicker=""
                type="button"
                disabled={props.disabled || model.detection === 'checking'}
                onClick={model.refresh}
              >
                {t('Check again')}
              </button>
            </div>
            <p data-keyproviderpicker="">
              {t('Finish pending writes before switching. Each provider has its own keys and app permissions. Encrypted Buckets always open in MALT Extension, regardless of this choice.')}
            </p>
          </Fragment>
        ) : null}
      </section>
    </>
  )
})
