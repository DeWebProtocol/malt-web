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

function Flow({ app, malt }) {
  return (
    <div className={malt ? 'flow malt' : 'flow'}>
      <h2>{malt ? 'MALT client/storage' : 'Traditional client/server'}</h2>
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
        {malt ? 'Storage gateway' : 'The server runs the app logic'}
      </div>
      <p>{malt ? 'You choose who stores your data.' : 'The app provider manages the database.'}</p>
    </div>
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
        <p className="takeaway">
          Each app uses the same interface to read and write the data you let it access.
        </p>
        <small>Calls shown in pseudocode.</small>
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
