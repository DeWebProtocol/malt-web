import React, { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { LanguageProvider, LanguagePicker, useLanguage, useText } from './Language.jsx'
import config, { href } from './config.js'
import Home, { StudioTour, Topic } from './Home.jsx'
import Icon from './Icon.jsx'
import { Resolve, Verify } from './tools/Tools.jsx'

const { nav, sidebar, logo, footer, editLink } = config.themeConfig

function Search({ base }) {
  const t = useText()
  const dialog = useRef(null)
  const [query, setQuery] = useState('')
  const [index, setIndex] = useState([])
  const [error, setError] = useState(false)
  const terms = query.trim().toLowerCase().split(/\s+/)
  const lang = useLanguage()
  const results = index
    .map((item) => (lang === 'zh' ? { path: item.path, ...item.zh } : item))
    .filter((page) => terms.every((term) => (page.title + ' ' + page.text).toLowerCase().includes(term)))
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
      <button
        className="search-button"
        onClick={open}
        aria-label={t('Search documentation')}
        title={t('Search documentation (Ctrl or ⌘ K)')}
      >
        <svg width="18" height="18" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.6">
          <circle cx="8" cy="8" r="6" />
          <path d="m13 13 5 5" />
        </svg>
      </button>
      <dialog ref={dialog} aria-label={t('Search documentation')} className="search-box">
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
            aria-label={t('Search terms')}
            placeholder={t('Search documentation')}
          />
          <button type="button" onClick={() => dialog.current.close()}>
            {t('Close')}
          </button>
        </form>
        {error ? (
          <p>{t('Search is unavailable. Try again.')}</p>
        ) : (
          index.length > 0 && !results.length && <p>{t('No results')}</p>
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
  const t = useText()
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
    <a
      key={link}
      href={href(base, link)}
      onClick={() => setExpanded(false)}
      aria-current={link === path ? 'page' : undefined}
    >
      {t(text)}
      {link.startsWith('https:') && <span aria-hidden="true"> ↗</span>}
    </a>
  )
  return (
    <>
      <header className="site-header">
        <div className="header-inner">
          <a className="brand" href={base}>
            <img width="34" height="34" alt="" src={href(base, logo)} />
            MALT
          </a>
          <nav aria-label={t('Main')}>{nav.map(link)}</nav>
          <Search base={base} />
          <LanguagePicker />
          <button className="scheme" aria-label={t('Dark theme')} aria-pressed={dark} onClick={toggle}>
            <Icon name={dark ? 'sun' : 'moon'} size={19} />
          </button>
          <a className="github" href="https://github.com/DeWebProtocol" aria-label="GitHub">
            <svg width="21" height="21" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
              <path d="M12 .4a12 12 0 0 0-3.8 23.4c.6.1.8-.3.8-.6v-2.3c-3.3.7-4-1.4-4-1.4-.5-1.4-1.3-1.8-1.3-1.8-1-.7.1-.7.1-.7 1.2.1 1.9 1.3 1.9 1.3 1 1.9 2.8 1.4 3.4 1.1.1-.8.4-1.4.8-1.7-2.7-.3-5.5-1.3-5.5-6a4.6 4.6 0 0 1 1.3-3.2c-.1-.3-.6-1.5.1-3.2 0 0 1-.3 3.3 1.2a11 11 0 0 1 6 0c2.3-1.5 3.3-1.2 3.3-1.2.7 1.7.2 2.9.1 3.2a4.6 4.6 0 0 1 1.2 3.2c0 4.7-2.8 5.7-5.5 6 .4.4.8 1.1.8 2.2v3.3c0 .3.2.7.8.6A12 12 0 0 0 12 .4Z" />
            </svg>
          </a>
          <a className="launch" href="https://gateway.deweb.world">
            {t('Open Studio')} <Icon name="external" size={15} />
          </a>
          <button
            className="menu-toggle"
            aria-label={expanded ? t('Close menu') : t('Menu')}
            aria-expanded={expanded}
            aria-controls="menu"
            onClick={() => setExpanded(!expanded)}
          >
            <Icon name={expanded ? 'close' : 'menu'} size={22} />
          </button>
        </div>
      </header>
      <nav
        id="menu"
        className={'sidebar' + (expanded ? ' expanded' : '') + (front.layout ? ' mobile-only' : '')}
        aria-label={t('Documentation')}
      >
        <section className="mobile-only">{nav.map(link)}</section>
        {sidebar.map(({ text, items }) => (
          <section key={text}>
            <strong>{t(text)}</strong>
            {items.map(link)}
          </section>
        ))}
      </nav>
    </>
  )
}

function Article({ page }) {
  const t = useText()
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
        {front.tour && <StudioTour base={base} tour={front.tour} />}
        {Tool && <Tool base={base} />}
        {after && <div dangerouslySetInnerHTML={{ __html: after }} />}
        {path === '/404' ? (
          <a href={base}>{t('Back to home')}</a>
        ) : (
          <a className="edit" href={editLink.pattern.replace(':path', file)}>
            {t(editLink.text)} ↗
          </a>
        )}
        {index >= 0 && (
          <nav className="pager" aria-label={t('Previous and next pages')}>
            {[items[index - 1], items[index + 1]].map(
              (item, i) =>
                item && (
                  <a key={item.link} href={href(base, item.link)}>
                    <small>{i ? t('Next page →') : t('← Previous page')}</small>
                    {t(item.text)}
                  </a>
                )
            )}
          </nav>
        )}
      </article>
      {!!toc.length && (
        <nav className="toc" aria-label={t('On this page')}>
          <strong>{t('On this page')}</strong>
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
    <LanguageProvider>
      <SiteContent source={page} />
    </LanguageProvider>
  )
}

function SiteContent({ source }) {
  const t = useText()
  const lang = useLanguage()
  const page = lang === 'zh' ? { ...source, ...source.zh } : source
  useLayoutEffect(() => {
    document.documentElement.lang = lang === 'zh' ? 'zh-CN' : 'en-US'
    document.title = page.front.title ? page.front.title + ' | MALT' : 'MALT'
  }, [lang, page.front.title])
  const Page = { home: Home, topic: Topic }[page.front.layout] || Article
  return (
    <>
      <a className="skip" href="#main">
        {t('Skip to content')}
      </a>
      <Navigation page={page} />
      <Page page={page} />
      {page.front.layout && (
        <footer className="site-footer">
          <div className="wrap">
            <a href={page.base} className="brand">
              <img width="28" height="24" alt="" src={href(page.base, logo)} /> MALT
            </a>
            <nav aria-label={t('Footer')}>
              {footer.map(({ link, text }) => (
                <a key={link} href={href(page.base, link)}>
                  {t(text)}
                  {link.startsWith('https:') && ' ↗'}
                </a>
              ))}
            </nav>
          </div>
        </footer>
      )}
    </>
  )
}
