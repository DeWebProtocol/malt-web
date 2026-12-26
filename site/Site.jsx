import React, { useEffect, useRef, useState } from 'react'
import config from './config.js'
import { Resolve, Verify } from './tools/Tools.jsx'

const { nav, sidebar, logo, footer, editLink, socialLinks } = config.themeConfig
const href = (base, path) => (path.startsWith('/') ? base + path.slice(1) : path)

function Search({ base }) {
  const dialog = useRef(null)
  const [query, setQuery] = useState('')
  const [index, setIndex] = useState([])
  const [error, setError] = useState(false)
  const terms = query.trim().toLowerCase().split(/\s+/)
  const results = index.filter((page) =>
    terms.every((term) => (page.title + ' ' + page.text).toLowerCase().includes(term))
  )
  function open() {
    dialog.current.showModal()
    dialog.current.querySelector('input').focus()
    if (!index.length)
      fetch(base + 'search.json')
        .then((r) => r.json())
        .then((data) => {
          setIndex(data)
          setError(false)
        })
        .catch(() => setError(true))
  }
  useEffect(() => {
    function key(event) {
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'k') {
        event.preventDefault()
        open()
      }
    }
    document.addEventListener('keydown', key)
    return () => document.removeEventListener('keydown', key)
  })
  return (
    <>
      <button className="search-button" onClick={open} aria-label="Search documentation">
        <svg width="18" height="18" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.6">
          <circle cx="8" cy="8" r="6" />
          <path d="m13 13 5 5" />
        </svg>
        <span>Search</span>
        <kbd>Ctrl K</kbd>
      </button>
      <dialog ref={dialog} aria-label="Search documentation" className="search-box">
        <form
          onSubmit={(event) => {
            event.preventDefault()
            if (results[0]) location.href = href(base, results[0].path)
          }}
        >
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            aria-label="Search terms"
            placeholder="Search documentation"
          />
          <button type="button" onClick={() => dialog.current.close()}>
            Close
          </button>
        </form>
        {error ? (
          <p>Search is unavailable. Try again.</p>
        ) : (
          index.length > 0 && !results.length && <p>No results</p>
        )}
        {results.map((page) => {
          const start = Math.max(0, page.text.toLowerCase().indexOf(terms[0]) - 40)
          return (
            <a key={page.path} href={href(base, page.path)}>
              <strong>{page.title}</strong>
              <small>{page.text.slice(start, start + 150)}…</small>
            </a>
          )
        })}
      </dialog>
    </>
  )
}

function Navigation({ page: { path, base, front } }) {
  const [expanded, setExpanded] = useState(false)
  const [dark, setDark] = useState(false)
  useEffect(() => setDark(document.documentElement.classList.contains('dark')), [])
  function toggle() {
    const value = document.documentElement.classList.toggle('dark')
    setDark(value)
    try {
      localStorage.theme = value ? 'dark' : 'light'
    } catch {}
  }
  const link = ({ text, link }) => (
    <a key={link} href={href(base, link)} aria-current={link === path ? 'page' : undefined}>
      {text}
      {link.startsWith('https:') && <span aria-hidden="true"> ↗</span>}
    </a>
  )
  return (
    <>
      <header className="site-header">
        <a className="brand" href={base}>
          <img width="26" height="26" alt="" src={href(base, logo)} />
          MALT
        </a>
        <Search base={base} />
        <nav aria-label="Main">{nav.map(link)}</nav>
        <button className="scheme" aria-label="Dark theme" aria-pressed={dark} onClick={toggle}>
          {dark ? '☾' : '☼'}
        </button>
        <button
          className="menu-toggle"
          aria-expanded={expanded}
          aria-controls="menu"
          onClick={() => setExpanded(!expanded)}
        >
          {expanded ? 'Close' : 'Menu'}
        </button>
      </header>
      <nav
        id="menu"
        className={'sidebar' + (expanded ? ' expanded' : '') + (front.layout ? ' mobile-only' : '')}
        aria-label="Documentation"
      >
        <section className="mobile-only">{nav.map(link)}</section>
        {sidebar.map(({ text, items }) => (
          <section key={text}>
            <strong>{text}</strong>
            {items.map(link)}
          </section>
        ))}
      </nav>
    </>
  )
}

function Home({
  page: {
    front: { hero, features },
    before,
    base
  }
}) {
  return (
    <main className="home" id="main">
      <div className="home-inner">
        <h1>
          <span>{hero.name}</span>
          {hero.text}
        </h1>
        <p className="tagline">{hero.tagline}</p>
        <div className="actions">
          {hero.actions.map((action) => (
            <a key={action.link} className={action.theme} href={href(base, action.link)}>
              {action.text}
            </a>
          ))}
        </div>
        <div className="features">
          {features.map((item) => (
            <section key={item.title}>
              <h2>{item.title}</h2>
              <p>{item.details}</p>
            </section>
          ))}
        </div>
      </div>
      <div dangerouslySetInnerHTML={{ __html: before }} />
    </main>
  )
}

function Article({ page }) {
  const { before, after, base, path, front, file, toc } = page
  const items = [
    ...new Map(
      sidebar
        .flatMap((group) => group.items)
        .filter((i) => i.link.startsWith('/'))
        .map((i) => [i.link, i])
    ).values()
  ]
  const index = items.findIndex((item) => item.link === path)
  const Tool = { '/tools/verify': Verify, '/tools/resolve': Resolve }[path]
  return (
    <main id="main" className={'document' + (front.layout === 'page' ? ' wide' : '')}>
      <article>
        <div dangerouslySetInnerHTML={{ __html: before }} />
        {Tool && <Tool base={base} />}
        {after && <div dangerouslySetInnerHTML={{ __html: after }} />}
        {path === '/404' ? (
          <a href={base}>Back to home</a>
        ) : (
          <a className="edit" href={editLink.pattern.replace(':path', file)}>
            {editLink.text} ↗
          </a>
        )}
        {index >= 0 && (
          <nav className="pager" aria-label="Previous and next pages">
            {[items[index - 1], items[index + 1]].map(
              (item, i) =>
                item && (
                  <a key={item.link} href={href(base, item.link)}>
                    <small>{i ? 'Next page →' : '← Previous page'}</small>
                    {item.text}
                  </a>
                )
            )}
          </nav>
        )}
      </article>
      {!!toc.length && (
        <nav className="toc" aria-label="On this page">
          <strong>On this page</strong>
          {toc.map((item) => (
            <a href={'#' + item.id} key={item.id}>
              {item.title}
            </a>
          ))}
        </nav>
      )}
    </main>
  )
}

export default function Site({ page }) {
  return (
    <>
      <a className="skip" href="#main">
        Skip to content
      </a>
      <Navigation page={page} />
      {page.front.layout === 'home' ? <Home page={page} /> : <Article page={page} />}
      {page.front.layout && (
        <footer className="site-footer">
          <p>{footer.message}</p>
          <p>{footer.copyright}</p>
          {socialLinks.map((item) => (
            <a key={item.link} href={item.link}>
              {item.link.split('/').at(-1)} ↗
            </a>
          ))}
        </footer>
      )}
    </>
  )
}
