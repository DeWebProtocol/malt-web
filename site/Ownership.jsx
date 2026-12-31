import React, { useState } from 'react'
import Icon from './Icon.jsx'

// A conceptual example. Each app has its own records, even on the same server.
export function Ownership() {
  return (
    <div
      className="ownership"
      role="img"
      aria-label="Apps work with your data. Choose your own storage or MALT storage."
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
      <div className="examples">
        <span>
          <i>
            <Icon name="note" />
          </i>
          Notes
        </span>
        <span>
          <i>
            <Icon name="tasks" />
          </i>
          Tasks
        </span>
        <span>
          <i>
            <Icon name="photo" />
          </i>
          Photos
        </span>
      </div>
      <div className="owner">
        <Icon name="person" size={42} />
        Your data
      </div>
      <div className="destinations">
        <span>
          <Icon name="storage" size={25} />
          Your own storage
        </span>
        <small>or</small>
        <span>
          <Icon name="cloud" size={25} />
          MALT storage
        </span>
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
  return (
    <section className="comparison wrap" aria-labelledby="comparison-title">
      <h2 id="comparison-title">{copy.title}</h2>
      <div className="comparison-row">
        <div>
          <h3>Traditional C/S</h3>
          <p>{copy.traditional}</p>
        </div>
        <div className="data-route">
          <strong>
            <Icon name="device" size={28} />
            Client
          </strong>
          <DataLink read="Task API" />
          <strong className="logic">
            <Icon name="server" size={28} />
            App server
          </strong>
          <DataLink read="Read / write" />
          <strong>
            <Icon name="storage" size={28} />
            Database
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
            App on your device
          </strong>
          <DataLink read="Read by root + path" write="Commit changes" />
          <strong>
            <Icon name="storage" size={28} />
            Your data pool
          </strong>
        </div>
      </div>
      <div className="lookup">
        <p>{copy.lookup}</p>
        <a className="more" href={link}>
          See a task before and after saving <Icon name="arrow" />
        </a>
      </div>
    </section>
  )
}

function Flow({ app, malt }) {
  return (
    <div className={malt ? 'flow malt' : 'flow'}>
      <h2>{malt ? 'MALT C/Storage' : 'Traditional C/S'}</h2>
      <div className={malt ? 'endpoint logic' : 'endpoint'}>
        <Icon name="device" size={23} />
        {malt ? 'Your device runs the app logic' : 'Your device shows the interface'}
      </div>
      <div className="operations">
        <svg width="16" viewBox="0 0 16 100" preserveAspectRatio="none" aria-hidden="true">
          <path d="M8 2v96M2 9l6-7 6 7M2 91l6 7 6-7" fill="none" stroke="currentColor" strokeWidth="1.6" />
        </svg>
        <div>
          <strong>{malt ? 'Common storage API' : 'App-specific API'}</strong>
          <dl>
            <dt>Read</dt>
            <dd>
              <code>{malt ? 'Resolve(root, path)' : app.read}</code>
            </dd>
            <dt>Write</dt>
            <dd>
              <code>{malt ? 'Commit(tx)' : app.write}</code>
            </dd>
          </dl>
        </div>
      </div>
      <div className={malt ? 'endpoint' : 'endpoint logic'}>
        <Icon name={malt ? 'storage' : 'server'} size={23} />
        {malt ? 'Your data pool' : 'The server runs the app logic'}
      </div>
      <p>
        {malt
          ? 'The Gateway handles storage and access.'
          : 'The server reads and writes the provider’s database.'}
      </p>
    </div>
  )
}

function SnapshotRead({ app }) {
  const [saved, setSaved] = useState(false)
  return (
    <section id="root-and-path" className="snapshot-read" aria-labelledby="snapshot-title">
      <h2 id="snapshot-title">Same path, different root</h2>
      <p>
        A root identifies one version of your data. A path finds a record in that version. Switch between
        snapshots to see what the app reads.
      </p>
      <div className="switcher" role="group" aria-label="Example snapshot">
        <button aria-pressed={!saved} onClick={() => setSaved(false)}>
          Before save
        </button>
        <button aria-pressed={saved} onClick={() => setSaved(true)}>
          After save
        </button>
      </div>
      <dl aria-live="polite" aria-atomic="true">
        <div>
          <dt>Root</dt>
          <dd>{saved ? 'B' : 'A'}</dd>
        </div>
        <div>
          <dt>Path</dt>
          <dd>{app.path}</dd>
        </div>
        <div>
          <dt>Record</dt>
          <dd>{saved ? app.after : app.before}</dd>
        </div>
      </dl>
      <small>A and B stand for example roots. Studio selects the snapshot for the app.</small>
    </section>
  )
}

export function Architecture({ model }) {
  const [selected, select] = useState(0)
  const app = model.apps[selected]
  return (
    <section id="model" className="architecture" aria-labelledby="model-title">
      <div className="wrap">
        <p className="eyebrow">How it works</p>
        <h1 id="model-title">{model.title}</h1>
        <p className="model-intro">{model.intro}</p>
        <div className="switcher" role="group" aria-label="Compare example apps">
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
        <small>Calls shown in pseudocode. Each app uses the same storage operations.</small>
        <SnapshotRead key={app.name} app={app} />
      </div>
    </section>
  )
}

const lists = {
  Maya: ['Plan a weekend hike', 'Pack a rain jacket', 'Download the trail map'],
  Leo: ['Pick up sourdough', 'Make tomato soup', 'Set the table']
}

export function Example() {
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
          <Icon name="tasks" size={22} /> Tasks
        </strong>
        <div className="switcher" role="group" aria-label="Example user">
          {Object.keys(lists).map((name) => (
            <button key={name} aria-pressed={person === name} onClick={() => choose(name)}>
              {name}
            </button>
          ))}
        </div>
      </div>
      <fieldset>
        <legend>{person}’s list</legend>
        {lists[person].map((label, i) => (
          <label key={label}>
            <input type="checkbox" checked={done[person].includes(i)} onChange={() => toggle(i)} />
            <span>{label}</span>
          </label>
        ))}
      </fieldset>
      <small>Interactive example · Changes stay on this page</small>
    </div>
  )
}
