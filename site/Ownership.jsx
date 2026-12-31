import React, { useState } from 'react'
import Icon from './Icon.jsx'

// A conceptual example. Each app has its own records, even on the same server.
export function Ownership() {
  return (
    <div
      className="ownership"
      role="img"
      aria-label="Apps work with your data. You can store it on your own server or with MALT."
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
          <Icon name="server" size={25} />
          Your server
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
