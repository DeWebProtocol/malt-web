import { useText } from './Language.jsx'
import React, { useState } from 'react'
import Icon from './Icon.jsx'

const apps = [
  { name: 'Notes', icon: 'note' },
  { name: 'Tasks', icon: 'tasks' },
  { name: 'Photos', icon: 'photo' }
]

function AppIcons() {
  const t = useText()
  return apps.map(({ name, icon }) => (
    <span key={name}>
      <i>
        <Icon name={icon} />
      </i>
      {t(name)}
    </span>
  ))
}

// A conceptual example. Each app has its own records, even on the same server.
export function Ownership() {
  const t = useText()
  return (
    <div
      className="ownership"
      role="img"
      aria-label={t('Apps work with your data. Choose your own storage or MALT storage.')}
    >
      <svg className="routes" viewBox="0 0 1000 260" preserveAspectRatio="none" aria-hidden="true">
        <path d="M165 34H240C330 34 306 130 410 130H500M165 130H500M165 226H240C330 226 306 130 410 130H500M500 130H590C694 130 670 68 760 68H825M590 130C694 130 670 192 760 192H825" />
        {[
          [276, 41],
          [361, 130],
          [305, 197],
          [661, 113],
          [724, 188]
        ].map(([cx, cy]) => (
          <circle key={cx} cx={cx} cy={cy} r="4.5" />
        ))}
      </svg>
      <div className="examples app-icons">
        <AppIcons />
      </div>
      <div className="owner">
        <Icon name="person" size={42} />
        {t('Your data')}
      </div>
      <div className="destinations">
        <span>
          <Icon name="storage" size={25} />
          {t('Your own storage')}
        </span>
        <small>{t('or')}</small>
        <span>
          <Icon name="cloud" size={25} />
          {t('MALT storage')}
        </span>
      </div>
    </div>
  )
}

function Branches({ separate = false }) {
  return (
    <svg className="branches" viewBox="0 0 600 50" preserveAspectRatio="none" aria-hidden="true">
      <path
        d={
          separate
            ? 'M100 0V50 M300 0V50 M500 0V50'
            : 'M300 0V50 M300 0C300 40 100 10 100 50 M300 0C300 40 500 10 500 50'
        }
      />
    </svg>
  )
}

function UserRoute({ malt }) {
  const t = useText()
  return (
    <figure className={malt ? 'user-route pooled' : 'user-route'}>
      <figcaption>{malt ? t('With MALT') : t('Traditional apps')}</figcaption>
      <div className="user-node">
        <Icon name="person" size={20} />
        {t('You')}
      </div>
      <Branches />
      <div className="user-apps app-icons">
        <AppIcons />
      </div>
      <Branches separate={!malt} />
      {malt ? (
        <div className="user-pool">
          <Icon name="storage" size={24} />
          {t('Your data pool')}
        </div>
      ) : (
        <div className="app-servers">
          {apps.map(({ name }) => (
            <span key={name}>
              <Icon name="server" size={22} />
              {t(name + ' server')}
            </span>
          ))}
        </div>
      )}
      <p>
        {malt
          ? t('You choose where all three apps store your data. Each app can access only its own records.')
          : t(
              'Your notes, tasks and photos are split across three servers. Each app provider controls its own database.'
            )}
      </p>
    </figure>
  )
}

export function UserView() {
  const t = useText()
  const [pooled, setPooled] = useState(false)
  return (
    <div className="user-view">
      <div className="switcher" role="group" aria-label={t('Compare storage for the same user')}>
        <button aria-pressed={!pooled} onClick={() => setPooled(false)}>
          {t('Traditional apps')}
        </button>
        <button aria-pressed={pooled} onClick={() => setPooled(true)}>
          {t('With MALT')}
        </button>
      </div>
      <div aria-live="polite">
        <UserRoute malt={pooled} />
      </div>
    </div>
  )
}

function DataLink({ read, write }) {
  return (
    <span className="data-link">
      {read}
      <svg width="100%" height="12" aria-hidden="true">
        <line x1="1" x2="100%" y1="6" y2="6" />
        <path d="M7 1 1 6l6 5" />
        <path className="return-arrow" d="M7 1 1 6l6 5" />
      </svg>
      {write}
    </span>
  )
}

export function Comparison({ copy, link }) {
  const t = useText()
  return (
    <section className="comparison wrap" aria-labelledby="comparison-title">
      <p className="eyebrow">{t('How it works')}</p>
      <h2 id="comparison-title">{copy.title}</h2>
      <p className="user-question">{copy.question}</p>
      <div className="user-comparison">
        <UserRoute />
        <UserRoute malt />
      </div>
      <div className="comparison-row">
        <div>
          <h3>{t('Traditional C/S')}</h3>
          <p>{copy.traditional}</p>
        </div>
        <div className="data-route">
          <strong>
            <Icon name="device" size={28} />
            {t('Client')}
          </strong>
          <DataLink read={t('Task API')} />
          <strong className="logic">
            <Icon name="server" size={28} />
            {t('App server')}
          </strong>
          <DataLink read={t('Read / write')} />
          <strong>
            <Icon name="storage" size={28} />
            {t('Database')}
          </strong>
        </div>
      </div>
      <div className="comparison-row malt">
        <div>
          <h3>MALT C/Storage</h3>
          <p>{copy.malt}</p>
        </div>
        <div className="data-route">
          <strong className="logic">
            <Icon name="device" size={28} />
            {t('App on your device')}
          </strong>
          <DataLink read={t('Read by root + path')} write={t('Commit changes')} />
          <strong>
            <Icon name="storage" size={28} />
            {t('Your data pool')}
          </strong>
        </div>
      </div>
      <div className="lookup">
        <p>{copy.lookup}</p>
        <a className="more" href={link}>
          {t('See a task before and after saving')} <Icon name="arrow" />
        </a>
      </div>
    </section>
  )
}

function Flow({ app, malt }) {
  const t = useText()
  return (
    <div className={malt ? 'flow malt' : 'flow'}>
      <h2>{malt ? 'MALT C/Storage' : t('Traditional C/S')}</h2>
      <div className={malt ? 'endpoint logic' : 'endpoint'}>
        <Icon name="device" size={23} />
        {malt ? t('Your device runs the app logic') : t('Your device shows the interface')}
      </div>
      <div className="operations">
        <svg width="16" viewBox="0 0 16 100" preserveAspectRatio="none" aria-hidden="true">
          <path d="M8 2v96M2 9l6-7 6 7M2 91l6 7 6-7" fill="none" stroke="currentColor" strokeWidth="1.6" />
        </svg>
        <div>
          <strong>{malt ? t('Common storage API') : t('App-specific API')}</strong>
          <dl>
            <dt>{t('Read')}</dt>
            <dd>
              <code>{malt ? 'Resolve(root, path)' : app.read}</code>
            </dd>
            <dt>{t('Write')}</dt>
            <dd>
              <code>{malt ? 'Commit(tx)' : app.write}</code>
            </dd>
          </dl>
        </div>
      </div>
      <div className={malt ? 'endpoint' : 'endpoint logic'}>
        <Icon name={malt ? 'storage' : 'server'} size={23} />
        {malt ? t('Your data pool') : t('The server runs the app logic')}
      </div>
      <p>
        {malt
          ? t('The Gateway handles storage and access.')
          : t('The server reads and writes the provider’s database.')}
      </p>
    </div>
  )
}

function SnapshotRead({ app }) {
  const t = useText()
  const [saved, setSaved] = useState(false)
  return (
    <section id="root-and-path" className="snapshot-read" aria-labelledby="snapshot-title">
      <h2 id="snapshot-title">{t('Same path, different root')}</h2>
      <p>
        {t(
          'A root identifies one version of your data. A path finds a record in that version. Switch between snapshots to see what the app reads.'
        )}
      </p>
      <div className="switcher" role="group" aria-label={t('Example snapshot')}>
        <button aria-pressed={!saved} onClick={() => setSaved(false)}>
          {t('Before save')}
        </button>
        <button aria-pressed={saved} onClick={() => setSaved(true)}>
          {t('After save')}
        </button>
      </div>
      <dl aria-live="polite" aria-atomic="true">
        <div>
          <dt>{t('Root')}</dt>
          <dd>{saved ? 'B' : 'A'}</dd>
        </div>
        <div>
          <dt>{t('Path')}</dt>
          <dd>{app.path}</dd>
        </div>
        <div>
          <dt>{t('Record')}</dt>
          <dd>{saved ? app.after : app.before}</dd>
        </div>
      </dl>
      <small>{t('A and B stand for example roots. Studio selects the snapshot for the app.')}</small>
    </section>
  )
}

export function Architecture({ model }) {
  const t = useText()
  const [selected, select] = useState(0)
  const app = model.apps[selected]
  return (
    <section id="model" className="architecture" aria-labelledby="model-title">
      <div className="wrap">
        <p className="eyebrow">{t('How it works')}</p>
        <h1 id="model-title">{model.title}</h1>
        <p className="model-intro">{model.intro}</p>
        <div className="switcher" role="group" aria-label={t('Compare example apps')}>
          {model.apps.map(({ name, icon }, i) => (
            <button key={name} aria-pressed={i === selected} onClick={() => select(i)}>
              <Icon name={icon} />
              {name}
            </button>
          ))}
        </div>
        <div className="flows" aria-live="polite">
          <Flow app={app} />
          <Flow malt />
        </div>
        <small>{t('Calls shown in pseudocode. Each app uses the same storage operations.')}</small>
        <SnapshotRead key={app.icon} app={app} />
      </div>
    </section>
  )
}

const lists = {
  Maya: ['Plan a weekend hike', 'Pack a rain jacket', 'Download the trail map'],
  Leo: ['Pick up sourdough', 'Make tomato soup', 'Set the table']
}

export function Example() {
  const t = useText()
  const [person, choose] = useState('Maya')
  const [done, setDone] = useState({ Maya: [1], Leo: [0, 1] })
  function toggle(i) {
    const current = done[person]
    const next = current.includes(i) ? current.filter((n) => n !== i) : [...current, i]
    setDone({ ...done, [person]: next })
  }
  return (
    <div className="demo">
      <div className="section-title">
        <strong>
          <Icon name="tasks" size={22} /> {t('Tasks')}
        </strong>
        <div className="switcher" role="group" aria-label={t('Example user')}>
          {Object.keys(lists).map((name) => (
            <button key={name} aria-pressed={person === name} onClick={() => choose(name)}>
              {name}
            </button>
          ))}
        </div>
      </div>
      <fieldset>
        <legend>
          {person}
          {t('’s list')}
        </legend>
        {lists[person].map((label, i) => (
          <label key={label}>
            <input type="checkbox" checked={done[person].includes(i)} onChange={() => toggle(i)} />
            <span>{t(label)}</span>
          </label>
        ))}
      </fieldset>
      <small>{t('Interactive example · Changes stay on this page')}</small>
    </div>
  )
}
