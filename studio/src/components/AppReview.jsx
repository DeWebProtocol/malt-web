import { useText, useLocale } from '../i18n.js'
import { listingText } from '../i18n/todo-listing.js'
import React from 'react'
import AppIcon from './AppIcon.jsx'
import { supportsWrites } from '../apps/access.js'

import './AppReview.css'
export default function AppReview({ release }) {
  const t = useText()
  const language = useLocale()
  const manifest = release.pkg.manifest
  return (
    <>
      <div data-appreview="" className="app-review">
        <header data-appreview="">
          <AppIcon app={release} />
          <strong data-appreview="">{manifest.name}</strong>
          <span data-appreview="">{manifest.version}</span>
        </header>
        <small data-appreview="">
          {manifest.id}
          {' · '}
          {release.source === 'local' ? t('Local build') : release.publisherId || t('Embedded app')}
        </small>
        {release.source === 'store' ? (
          <p data-appreview="">{t('Package digest and release Root match the catalog.')} {t('Data version')} {manifest.dataVersion}</p>
        ) : null}
        <p data-appreview="">{listingText(release,language).description}</p>
        <section className="app-permissions" aria-label={t('Application access')}>
          <strong data-appreview="">{t('Application access')}</strong>
          <ul>
            <li>{t('Read this app’s JSON records in the selected Bucket.')}</li>
            <li>
              {release.source === 'local'
                ? t('Preview starts read-only. You can enable edits for this session.')
                : supportsWrites(release)
                  ? t('Request changes to these records when you have write access.')
                  : t('Read only. This package cannot save edits.')}
            </li>
            <li>{t('Ask to open an HTTPS link. You review each destination first.')}</li>
            {release.source === 'store' ? (
              <li>{t('Foreground reminders start off. Use the bell to allow them for this session.')}</li>
            ) : null}
          </ul>
          <p data-appreview="">
            {t('The app runs in an isolated frame without direct network access or account credentials.')}
          </p>
        </section>
        {release.releaseNotes ? <p data-appreview="">{listingText(release,language).releaseNotes}</p> : null}
        {release.release ? (
          <details data-appreview="">
            <summary data-appreview="">
              {t('Release Root') + ' · '}
              {release.release.slice(0, 15)}…
            </summary>
            <code data-appreview="">{release.release}</code>
            <p data-appreview="">{t('Package SHA-256')}</p>
            <code data-appreview="">{release.sha256}</code>
          </details>
        ) : (
          <details data-appreview="">
            <summary data-appreview="">
              {t('Package SHA-256') + ' · '}
              {release.sha256.slice(0, 12)}…
            </summary>
            <code data-appreview="">{release.sha256}</code>
          </details>
        )}
        <p data-appreview="">{t('Only open apps you trust. Data is unencrypted and readable by content CID.')}</p>
      </div>
    </>
  )
}
