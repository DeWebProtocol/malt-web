import React, { useRef, useState } from 'react'
import Icon from './Icon.jsx'
import { Ownership, Example } from './Ownership.jsx'
import { href } from './config.js'

function Links({ items, base }) {
  return (
    <div className="link-row">
      {items.map(({ title, icon, details, link }) => (
        <a href={href(base, link)} key={title}>
          <span className="symbol">
            <Icon name={icon} size={25} />
          </span>
          <div>
            <h3>
              {title} <Icon name="arrow" size={16} />
            </h3>
            <p>{details}</p>
          </div>
        </a>
      ))}
    </div>
  )
}

export function StudioTour({ base, tour }) {
  const [selected, select] = useState(0)
  const dialog = useRef(null)
  const step = tour[selected]
  const src = base + 'visuals/studio-' + step.image + '.png'
  return (
    <section className="showcase">
      <div className="switcher" role="group" aria-label="Studio preview">
        {tour.map(({ name }, i) => (
          <button key={name} aria-pressed={selected === i} onClick={() => select(i)}>
            {name}
          </button>
        ))}
      </div>
      <p aria-live="polite">{step.text}</p>
      <button
        className="preview"
        onClick={() => dialog.current.showModal()}
        aria-label="Enlarge Studio preview"
      >
        <img
          src={src}
          loading="lazy"
          width="1755"
          height="1050"
          alt={'Studio ' + step.name + ' with sample data'}
        />
        <span>
          <Icon name="expand" />
        </span>
      </button>
      <dialog ref={dialog} className="zoom" aria-label="Studio screenshot with sample data">
        <button onClick={() => dialog.current.close()} aria-label="Close preview">
          <Icon name="close" />
        </button>
        <img src={src} loading="lazy" alt={'Studio ' + step.name + ' with sample data'} />
      </dialog>
      <small>Studio preview with sample data</small>
    </section>
  )
}

function Developer({ base, code }) {
  const [status, setStatus] = useState('Copy')
  async function copy() {
    try {
      await navigator.clipboard.writeText(code)
      setStatus('Copied')
    } catch {
      setStatus('Select code to copy')
    }
    setTimeout(() => setStatus('Copy'), 3000)
  }
  return (
    <section id="developers" className="developer">
      <div className="wrap split">
        <div>
          <p className="eyebrow">Developers</p>
          <h2>Build a task app</h2>
          <p>
            Define a task once. Your code reads and updates the current user’s records through the Studio SDK.
            You can ship the same app to everyone without collecting their lists on your own server.
          </p>
          <a className="cta" href={base + 'docs/apps'}>
            Try the tutorial <Icon name="arrow" />
          </a>
        </div>
        <div className="snippet">
          <div>
            <span>task.js</span>
            <button onClick={copy} aria-live="polite">
              <Icon name={status === 'Copied' ? 'check' : 'copy'} size={15} /> {status}
            </button>
          </div>
          <pre>
            <code>
              {code.split(/(\b(?:import|from|const|await|try|finally)\b|'[^']*')/g).map((part, i) =>
                i % 2 ? (
                  <span key={i} className={part.startsWith("'") ? 'string' : ''}>
                    {part}
                  </span>
                ) : (
                  part
                )
              )}
            </code>
          </pre>
        </div>
      </div>
    </section>
  )
}

export default function Home({ page: { base, front, code } }) {
  const { hero, features } = front
  return (
    <main id="main" className="home">
      <section className="hero">
        <div className="wrap">
          <div className="intro">
            <h1>
              {hero.title}
              <br />
              <em>{hero.emphasis}</em>
            </h1>
            <p>{hero.tagline}</p>
            <div className="actions">
              {hero.actions.map(({ text, link, icon }) => (
                <a className="cta" key={link} href={href(base, link)}>
                  {text}
                  <Icon name={icon} />
                </a>
              ))}
            </div>
          </div>
          <Ownership />
        </div>
      </section>
      <div className="benefits">
        <div className="wrap">
          <Links items={features} base={base} />
        </div>
      </div>
      <section className="wrap split" id="model">
        <div>
          <p className="eyebrow">The data model</p>
          <h2>One app. Two people. Separate lists.</h2>
          <p>
            A developer defines a task with a title and a checkbox. Maya and Leo install the same app. Each
            gets a separate list that the app reads and updates in their browser.
          </p>
          <p>Check off a task for Maya, then switch to Leo. His list stays the same.</p>
          <a className="more" href={base + 'studio'}>
            See how Studio works <Icon name="arrow" />
          </a>
        </div>
        <Example />
      </section>
      <section id="storage" className="storage">
        <div className="wrap split">
          <div>
            <p className="eyebrow">Storage</p>
            <h2>You choose where your data lives</h2>
            <p>
              Developers write their apps against the MALT data model. You decide who runs the storage behind
              it.
            </p>
          </div>
          <div className="options">
            <div>
              <Icon name="server" size={26} />
              <h3>Run your own server</h3>
              <p>Host a MALT Gateway on infrastructure you manage. You handle storage, access and backups.</p>
              <a className="more" href={base + 'docs/runtime#gateway'}>
                Explore self-hosting <Icon name="arrow" />
              </a>
            </div>
            <div>
              <Icon name="cloud" size={26} />
              <h3>Let MALT host it</h3>
              <p>Open Studio and use MALT’s storage service without setting up a server.</p>
              <a className="more" href="https://gateway.deweb.world">
                Open Studio <Icon name="external" />
              </a>
            </div>
          </div>
        </div>
      </section>
      <section className="wrap split" id="privacy">
        <div>
          <p className="eyebrow">Privacy</p>
          <h2>Your data should be yours alone to read</h2>
          <p>
            MALT Extension encrypts files on your device before upload. As long as you alone hold the recovery
            key, neither MALT nor app developers can decrypt those files.
          </p>
          <a className="more" href={base + 'extension#manage-encrypted-files'}>
            Encrypt your files <Icon name="arrow" />
          </a>
        </div>
        <div className="answers">
          <h3>What can MALT see?</h3>
          <p>
            For encrypted files, the storage provider sees ciphertext and metadata such as sizes and activity.
            It never receives your recovery key.
          </p>
          <h3>What can an app developer see?</h3>
          <p>
            Publishing an app gives its developer no access to your encrypted files. The extension keeps
            decrypted contents out of Studio.
          </p>
          <h3>Are all app records encrypted?</h3>
          <p>
            Ordinary Studio records are not end-to-end encrypted. The app you run can read its records. Use
            non-sensitive data for now.
          </p>
        </div>
      </section>
      <Developer base={base} code={code} />
      <section className="research" id="research">
        <div className="wrap">
          <p className="eyebrow">Research</p>
          <h2>Inside MALT</h2>
          <p>Explore how MALT authenticates relationships in a graph while keeping file storage separate.</p>
          <div className="actions">
            <a className="more" href={base + 'narrative/problem'}>
              The problem <Icon name="arrow" />
            </a>
            <a className="more" href={base + 'narrative/system-design'}>
              System design <Icon name="arrow" />
            </a>
            <a className="more" href={base + 'narrative/evaluation-story'}>
              Evaluation <Icon name="arrow" />
            </a>
          </div>
        </div>
      </section>
      <div className="wrap closing">
        <h2>Try MALT</h2>
        <a className="cta" href="https://gateway.deweb.world">
          Open Studio <Icon name="external" />
        </a>
      </div>
    </main>
  )
}
