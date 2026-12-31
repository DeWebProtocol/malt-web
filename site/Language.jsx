import React, { createContext, useContext, useLayoutEffect, useState } from 'react'
import Icon from './Icon.jsx'
import chinese from './zh.js'

const preferenceKey = 'malt.site.language'
const Language = createContext(null)

function readPreference() {
  if (typeof window === 'undefined') return 'auto'
  try {
    const value = localStorage.getItem(preferenceKey)
    if (value === 'zh' || value === 'en') return value
  } catch {}
  return 'auto'
}

function systemLanguage() {
  if (typeof window === 'undefined') return 'en'
  const locales = navigator.languages?.length ? navigator.languages : [navigator.language]
  for (const locale of locales) {
    const code = locale?.toLowerCase().split('-')[0]
    if (code === 'zh' || code === 'en') return code
  }
  return 'en'
}

const english = (text) => text
const translate = (text) => (Object.hasOwn(chinese, text) ? chinese[text] : text)

export function useText() {
  return useContext(Language).t
}

export function LanguageProvider({ children }) {
  // Hydrate with the same defaults as the static HTML, then sync the select and page together.
  const [preference, setPreference] = useState('auto')
  const [system, setSystem] = useState('en')
  const lang = preference === 'auto' ? system : preference
  const t = lang === 'zh' ? translate : english

  function choose(value) {
    setPreference(value)
    try {
      if (value === 'auto') localStorage.removeItem(preferenceKey)
      else localStorage.setItem(preferenceKey, value)
    } catch {}
  }

  useLayoutEffect(() => {
    function refresh() {
      setSystem(systemLanguage())
      setPreference(readPreference())
    }
    function systemChanged() {
      setSystem(systemLanguage())
    }
    function storageChanged(event) {
      if (event.key === preferenceKey || event.key === null) refresh()
    }
    refresh()
    window.addEventListener('storage', storageChanged)
    window.addEventListener('languagechange', systemChanged)
    window.addEventListener('pageshow', refresh)
    return () => {
      window.removeEventListener('storage', storageChanged)
      window.removeEventListener('languagechange', systemChanged)
      window.removeEventListener('pageshow', refresh)
    }
  }, [])
  return <Language.Provider value={{ lang, t, preference, choose }}>{children}</Language.Provider>
}

export function LanguagePicker() {
  const { lang, t, preference, choose } = useContext(Language)
  return (
    <label className="language-picker" title="Language / 语言">
      <Icon name="globe" size={18} />
      <span aria-hidden="true">{lang === 'zh' ? '中文' : 'EN'}</span>
      <select
        aria-label="Language / 语言"
        value={preference}
        onChange={(event) => choose(event.target.value)}
      >
        <option value="auto">{t('Follow system')}</option>
        <option value="en" lang="en">
          English
        </option>
        <option value="zh" lang="zh-CN">
          简体中文
        </option>
      </select>
    </label>
  )
}

export function useLanguage() {
  return useContext(Language).lang
}
