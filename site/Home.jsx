import { useText } from './Language.jsx'
import React, { useRef, useState } from 'react'
import Icon from './Icon.jsx'
import { Ownership, Architecture, Comparison, Example, UserView } from './Ownership.jsx'
import { href } from './config.js'

export function StudioTour({ base, tour }) {
  const t = useText()
  const [selected, select] = useState(0)
  const dialog = useRef(null)
  const step = tour[selected]
  const src = base + 'visuals/studio-' + step.image + '.png'
  return (
    <>
      <section className="showcase">
        <div className="switcher" role="group" aria-label={t('Studio preview')}>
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
          aria-label={t('Enlarge Studio preview')}
        >
          <img
            src={src}
            loading="lazy"
            width="1755"
            height="1050"
            alt={t('Studio screenshot with sample data') + ' · ' + step.name}
          />
          <span>
            <Icon name="expand" />
          </span>
        </button>
        <dialog ref={dialog} className="zoom" aria-label={t('Studio screenshot with sample data')}>
          <button onClick={() => dialog.current.close()} aria-label={t('Close preview')}>
            <Icon name="close" />
          </button>
          <img src={src} loading="lazy" alt={t('Studio screenshot with sample data') + ' · ' + step.name} />
        </dialog>
        <small>{t('Studio preview with sample data')}</small>
      </section>
      <section>
        <h2>{t('One app, separate lists')}</h2>
        <p>
          {t(
            'Two people can use the same task app and each keep their own records. Check off a task for Maya, then switch to Leo to see his list.'
          )}
        </p>
        <Example />
      </section>
    </>
  )
}

function Snippet({ code }) {
  const t = useText()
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
    <div className="snippet">
      <div>
        <span>main.js</span>
        <button onClick={copy} aria-live="polite">
          <Icon name={status === 'Copied' ? 'check' : 'copy'} size={15} /> {t(status)}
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
  )
}

function StudioDiagram() {
  const t = useText()
  return (
    <figure className="studio-diagram" aria-label={t('How MALT Studio saves a task')}>
      <div className="studio-frame">
        <div className="frame-title">
          <Icon name="device" size={21} /> MALT Studio <span>{t('In your browser')}</span>
        </div>
        <div className="layer">
          <Icon name="tasks" size={24} />
          <strong>{t('Task app')}</strong>
          <span>{t('Updates a task via the Studio SDK')}</span>
        </div>
        <div className="layer runtime">
          <Icon name="lock" size={24} />
          <strong>MALT Runtime</strong>
          <span>{t('Checks the app’s permissions')}</span>
        </div>
        <div className="layer sdk">
          <Icon name="code" size={24} />
          <strong>MALT SDK</strong>
          <span>{t('Verifies reads and prepares writes')}</span>
        </div>
      </div>
      <div className="layer target">
        <Icon name="storage" size={24} />
        <strong>{t('Your data pool')}</strong>
        <span>{t('Your own storage or MALT storage')}</span>
      </div>
    </figure>
  )
}

export default function Home({
  page: {
    base,
    front: { hero, comparison, closing },
    before
  }
}) {
  const t = useText()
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

      <Comparison copy={comparison} link={href(base, '/how-it-works#root-and-path')} />
      <section className="wrap split studio-intro">
        <div>
          <p className="eyebrow">MALT Studio</p>
          <div dangerouslySetInnerHTML={{ __html: before }} />
        </div>
        <StudioDiagram />
      </section>
      <section className="privacy-intro">
        <div className="wrap">
          <Icon name="lock" size={32} />
          <div>
            <h2>{t('Only you can unlock your encrypted files')}</h2>
            <p>
              {t(
                'MALT Extension encrypts files on your device before upload. With your recovery key kept private, neither MALT nor app developers can read them. Ordinary Studio app records are outside this protection.'
              )}
            </p>
          </div>
          <a className="more" href={href(base, '/privacy')}>
            {t('How encryption works')} <Icon name="arrow" />
          </a>
        </div>
      </section>
      <section className="closing">
        <p>{closing}</p>
      </section>
    </main>
  )
}

export function Topic({ page: { front, base, before, code } }) {
  const copy = <div className="topic-copy" dangerouslySetInnerHTML={{ __html: before }} />
  if (front.model)
    return (
      <main id="main" className="home topic">
        <Architecture model={front.model} />
        <section className="wrap split">
          {copy}
          <UserView />
        </section>
      </main>
    )
  return (
    <main id="main" className="home topic">
      <div className="wrap split">
        <div className="topic-lead">
          <p className="eyebrow">{front.title}</p>
          <h1>{front.headline}</h1>
          <p>{front.intro}</p>
          <a className="cta" href={href(base, front.link)}>
            {front.action} <Icon name="arrow" />
          </a>
        </div>
        {code ? <Snippet code={code} /> : copy}
      </div>
      {code && <section className="wrap references">{copy}</section>}
    </main>
  )
}
