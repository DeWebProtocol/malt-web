import Problem from './Problem.jsx'
import { useText } from '../i18n.js'
import Language from './Language.jsx'
import React, { Fragment } from 'react'
import { observer } from 'mobx-react-lite'
import GoogleAccess from './GoogleAccess.jsx'

export default observer(function Login({ model }) {
  const t = useText()
  return (
    <section aria-label={t('Account access')} className="malt-app__login">
      <div className="malt-app__login-brand">
        <div className="malt-app__login-name">
          <img
            src={new URL('../assets/malt-wordmark.svg', import.meta.url).href}
            alt="MALT"
            width="98"
            height="24"
          />
          <span>Studio</span>
        </div>
        <svg viewBox="0 0 480 450" aria-hidden="true" className="malt-app__login-art">
          <g stroke="#111215" strokeLinejoin="round" strokeWidth="2">
            <path
              d="M38 304 240 405 442 304M38 148V304M442 148V304M240 249V405"
              fill="none"
              strokeDasharray="3 6"
            />
            {[144, 72, 0].map((offset) => (
              <g key={offset} transform={`translate(0 ${offset})`}>
                <path d="M40 135v18l200 100 200-100v-18L240 235Z" fill="#111215" />
                <path d="M40 135 240 35l200 100-200 100Z" fill={offset ? '#ceff62' : '#faffed'} />
                <path d="M70 159l8 4m9 4.5 8 4m9 4.5 8 4" stroke="#ceff62" strokeWidth="4" />
              </g>
            ))}
          </g>
          <image
            href={new URL('../assets/malt-mark.svg', import.meta.url).href}
            width="120"
            height="120"
            transform="matrix(1 .5 -1 .5 240 75)"
          />
        </svg>
      </div>
      <div className="malt-app__login-panel">
        <Language />
        <h1>{model.authView === 'login' ? t('Sign in to MALT') : t('Create account')}</h1>
        <p className="malt-app__login-switch">
          {model.authView === 'login' ? t('New to MALT?') : t('Already have an account?')}{' '}
          <button
            type="button"
            disabled={model.interactionBusy}
            onClick={model.switchAuthView}
          >
            {model.authView === 'login' ? t('Register') : t('Sign in')}
          </button>
        </p>
        <GoogleAccess disabled={model.interactionBusy} />
        {model.authView === 'login' ? (
          <form
            className="malt-app__auth-form"
            onSubmit={(event) => {
              event.preventDefault()
              model.submitAccountLogin(event)
            }}
          >
            <label>
              <span>{t('Email or username')}</span>
              <input
                disabled={model.interactionBusy}
                autoComplete="username"
                autoCapitalize="none"
                spellCheck="false"
                maxLength="254"
                required
                value={model.loginInput}
                onChange={(event) => {
                  model.loginInput = event.currentTarget.value
                }}
              />
            </label>
            <label>
              <span>{t('Password')}</span>
              <input
                disabled={model.interactionBusy}
                type="password"
                autoComplete="current-password"
                maxLength="1024"
                required
                value={model.passwordInput}
                onChange={(event) => {
                  model.passwordInput = event.currentTarget.value
                }}
              />
            </label>
            <button type="submit" disabled={model.interactionBusy}>
              {model.busy ? t('Signing in…') : t('Sign in')}{' '}
              <svg
                width="18"
                height="18"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
                aria-hidden="true"
              >
                <path d="M3 12h17m-7-7 7 7-7 7" />
              </svg>
            </button>
            {model.canUsePasskeys ? (
              <Fragment>
                <div className="malt-app__login-divider">{t('or')}</div>
                <button type="button" disabled={model.interactionBusy} onClick={model.submitPasskeyLogin}>
                  <svg
                    width="20"
                    height="20"
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="1.8"
                    aria-hidden="true"
                  >
                    <circle cx="8.5" cy="6.5" r="3.5" />
                    <path d="M2 20v-1.5c0-6 7-6.5 10-5" />
                    <circle cx="18" cy="12" r="3" />
                    <path d="M18 15v7m0-4h3m-3 3h2" />
                  </svg>
                  {' ' + t('Sign in with a passkey') + ' '}
                </button>
              </Fragment>
            ) : null}
          </form>
        ) : (
          <form
            className="malt-app__auth-form"
            onSubmit={(event) => {
              event.preventDefault()
              model.submitRegistration(event)
            }}
          >
            <label>
              <span>{t('Email')}</span>
              <input
                disabled={model.interactionBusy}
                type="email"
                autoComplete="email"
                spellCheck="false"
                maxLength="254"
                required
                value={model.registrationEmail}
                onChange={(event) => {
                  model.registrationEmail = event.currentTarget.value
                }}
              />
            </label>
            <label>
              <span>{t('Username')}</span>
              <input
                disabled={model.interactionBusy}
                autoComplete="username"
                autoCapitalize="none"
                spellCheck="false"
                minLength="3"
                maxLength="64"
                title={t('Start with a letter or number. Use 3–64 letters, numbers, periods, underscores or hyphens.')}
                pattern={'[A-Za-z0-9][A-Za-z0-9._\\-]{2,63}'}
                required
                value={model.registrationUsername}
                onChange={(event) => {
                  model.registrationUsername = event.currentTarget.value
                }}
              />
            </label>
            <label>
              <span>
                {t('Display name') + ' '}
                <small>{t('(optional)')}</small>
              </span>
              <input
                disabled={model.interactionBusy}
                autoComplete="name"
                maxLength="128"
                value={model.registrationDisplayName}
                onChange={(event) => {
                  model.registrationDisplayName = event.currentTarget.value
                }}
              />
            </label>
            <label>
              <span>
                {t('Password') + ' '}
                <small>{t('(at least 10 characters)')}</small>
              </span>
              <input
                disabled={model.interactionBusy}
                type="password"
                autoComplete="new-password"
                minLength="10"
                maxLength="1024"
                required
                value={model.registrationPassword}
                onChange={(event) => {
                  model.registrationPassword = event.currentTarget.value
                }}
              />
            </label>
            <button type="submit" disabled={model.interactionBusy}>
              {model.busy ? t('Creating account…') : t('Create account')}
            </button>
          </form>
        )}
        {model.error ? (
          <p role="alert" className="malt-app__error">
            <Problem message={model.error} />
          </p>
        ) : null}
      </div>
    </section>
  )
})
