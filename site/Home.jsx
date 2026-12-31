import React, { useRef, useState } from 'react'
import Icon from './Icon.jsx'
import Wave from './Wave.jsx'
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

function StudioTour({ base, tour }) {
  const [selected, select] = useState(0)
  const dialog = useRef(null)
  const step = tour[selected]
  const src = base + 'visuals/studio-' + step.image + '.png'
  return (
    <section className="showcase wrap" id="products">
      <div className="section-title">
        <div>
          <p className="eyebrow">MALT Studio</p>
          <h2>Explore your workspace</h2>
        </div>
        <div className="switcher" role="group" aria-label="Studio preview">
          {tour.map(({ name }, i) => (
            <button key={name} aria-pressed={selected === i} onClick={() => select(i)}>
              {name}
            </button>
          ))}
        </div>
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
          <h2>Build with the MALT SDK</h2>
          <p>
            Create an in-memory Bucket in your browser. Explore branches and test your app without a Gateway
            account.
          </p>
          <a className="cta" href={base + 'docs/sdk'}>
            Read the SDK guide <Icon name="arrow" />
          </a>
        </div>
        <div className="snippet">
          <div>
            <span>quickstart.ts</span>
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
  const { hero, features, tour, products } = front
  return (
    <main id="main" className="home">
      <section className="hero">
        <div className="wrap">
          <div className="intro">
            <h1>
              Your data.
              <br />
              Independently
              <br />
              <em>verifiable.</em>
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
          <Wave />
        </div>
      </section>
      <div className="benefits">
        <div className="wrap">
          <Links items={features} base={base} />
        </div>
      </div>
      <StudioTour base={base} tour={tour} />
      <div className="wrap">
        <Links items={products} base={base} />
      </div>
      <Developer base={base} code={code} />
      <section className="wrap split principle" id="technology">
        <div>
          <p className="eyebrow">Technology</p>
          <h2>How verification works</h2>
          <p>Suppose you open a photo from a backup. How do you know it’s the file you saved at that path?</p>
          <a className="more" href={base + 'tools/verify'}>
            Verify a proof <Icon name="arrow" />
          </a>
          <a className="more" href={base + 'tools/resolve'}>
            Resolve a path <Icon name="arrow" />
          </a>
        </div>
        <ol>
          <li>
            <strong>Choose a snapshot</strong>Start with a root you trust. It identifies a specific version of
            your data.
          </li>
          <li>
            <strong>Check the path</strong>Your device checks the server’s proof against that root and the
            path you requested.
          </li>
          <li>
            <strong>Check the bytes</strong>Your device checks the downloaded blocks against the content IDs
            from the verified result.
          </li>
        </ol>
      </section>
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
        <a className="cta" href={hero.actions[0].link}>
          Open Studio <Icon name="external" />
        </a>
      </div>
    </main>
  )
}
