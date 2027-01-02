import { translate } from '../i18n.js'
import logo from '../assets/malt-wordmark.svg'
import './obsidian.css'
import { cell, derived, afterRender, bindings } from '../state/store.js'
export function createObsidianWorkspaceModel(props, effects) {
  const meta = document.querySelector('meta[name="malt-desktop"]')
  const code = cell(meta?.content || '')
  const state = cell(null)
  const vaults = derived(() => state.value?.Vaults || [])
  const current = cell(null)
  const files = cell({})
  const paths = derived(() => Object.keys(files.value).sort())
  const path = cell('')
  const attachmentSize = derived(() => atob(files.value[path.value] || '').length)
  const draft = cell('')
  const initial = cell('')
  const newNote = cell(false)
  const editor = cell(null)
  // A composition in progress is a local edit even before the browser commits the text.
  const composing = cell(false)
  const dirty = derived(() => composing.value || newNote.value || draft.value !== initial.value)
  const text = derived(() => /\.md$/i.test(path.value))
  const name = cell('')
  const dialog = cell('')
  const dialogInput = cell(null)
  const pair = cell('')
  const status = cell('')
  const error = cell('')
  const pollError = cell('')
  const loading = cell(false)
  const editorLocked = cell(false)
  const outdated = cell(false)
  const needsCode = cell(!code.value)
  let timer

  const shorten = (root) => (root.slice(0, 9) + '…' + root.slice(-8))
  function bytes(input) {
    const a = Uint8Array.from(atob(input), (c) => c.charCodeAt(0))
    return new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(a)
  }
  function encode(value) {
    let raw = ''
    const data = new TextEncoder().encode(value)
    for (let i = 0; i < data.length; i += 16384) raw += String.fromCharCode(...data.subarray(i, i + 16384))
    return btoa(raw)
  }
  function finishComposition() {
    if (composing.value && editor.value) draft.value = editor.value.value
    composing.value = false
  }
  function reconnect(message) {
    finishComposition()
    needsCode.value = true
    code.value = pair.value = dialog.value = ''
    throw new Error(message)
  }
  async function request(Action, props = {}) {
    const r = await fetch('/__obsidian', {
      method: 'POST',
      redirect: 'error',
      credentials: 'omit',
      cache: 'no-store',
      headers: { 'Content-Type': 'application/json', 'X-Malt-Desktop': code.value.trim() },
      body: JSON.stringify({ Action, ...props })
    })
    if (r.status === 403) reconnect('Invalid or expired code. Enter the current code from this device.')
    if (!r.ok) throw new Error('The local service is unavailable.')
    const data = await r.json()
    if (data.Error) throw new Error(data.Error)
    const previous = state.value
    if (previous && ['Bucket', 'Tenant', 'Owner'].some((k) => data[k] !== previous[k])) {
      reconnect('The account or Bucket changed. Connect to the original instance or back up the draft before reopening the page.')
    }
    return data
  }
  async function task(fn, { background = false } = {}) {
    if (loading.value) return
    loading.value = true
    editorLocked.value = !background
    if (!background) error.value = ''
    try {
      await fn()
      pollError.value = ''
    } catch (e) {
      if (background && !needsCode.value) pollError.value = e.message
      else error.value = e.message
    } finally {
      loading.value = editorLocked.value = false
    }
  }
  function show(p) {
    const raw = files.value[p]
    let body = ''
    if (raw !== undefined && /\.md$/i.test(p)) {
      try {
        body = bytes(raw)
      } catch {
        error.value = 'This Markdown file is not valid UTF-8. The original bytes were preserved.'
        path.value = ''
        return
      }
    }
    newNote.value = false
    path.value = p
    initial.value = draft.value = body
  }
  function install(data, prefer = '') {
    if (state.value && state.value.Revision !== data.Revision) status.value = ''
    current.value = data.Selected
    files.value = data.Files || {}
    state.value = data
    outdated.value = false
    show(
      Object.hasOwn(files.value, prefer)
        ? prefer
        : paths.value.find((p) => /\.md$/i.test(p)) || paths.value[0] || ''
    )
  }
  async function refresh(force = false) {
    const data = await request('list')
    needsCode.value = false
    const existing = data.Vaults?.find((v) => v.ID === current.value?.ID)
    const v = existing || data.Vaults?.[0]
    if (!v) {
      state.value = data
      return
    }
    if (force || v.Root !== current.value?.Root || !existing) {
      if (dirty.value) {
        outdated.value = true
        return
      }
      const snap = await request('read', { Vault: v.ID })
      if (dirty.value) {
        outdated.value = true
        return
      }
      install(snap, path.value)
      if (existing && !force) status.value = { text: 'Synced remote changes', revision: snap.Revision }
    } else {
      if (state.value.Revision !== data.Revision) status.value = ''
      state.value = data
      current.value = v
    }
  }
  function choose(id) {
    if (dirty.value || loading.value) return
    task(async () => {
      const next = await request('read', { Vault: id })
      if (dirty.value) return
      install(next)
      status.value = ''
    })
  }
  function openDialog(value) {
    name.value = value === 'rename' ? current.value.Name : ''
    pair.value = error.value = ''
    dialog.value = value
    afterRender(() => dialogInput.value?.focus())
  }
  // Match the desktop companion's portable filename and directory rules.
  // Check before opening the editor, while the name can still be changed.
  function validNotePath(p) {
    const utf8 = new TextEncoder()
    const parts = p.split('/')
    if (parts.length > 25 || utf8.encode(p).length > 700) return false
    const reserved = /^(?:con|prn|aux|nul|com[1-9¹²³]|lpt[1-9¹²³])(?:\.|$)|^(?:desktop\.ini|thumbs\.db)$/i
    for (const part of parts) {
      if (
        !part ||
        part !== part.trim() ||
        part.startsWith('.') ||
        part.endsWith('.') ||
        utf8.encode(part).length > 128 ||
        /[<>:"\\|?*\p{Cc}\p{Mn}]/u.test(part) ||
        reserved.test(part)
      )
        return false
    }
    for (const existing of paths.value) {
      const other = existing.split('/')
      let i = 0
      while (i < parts.length && i < other.length && parts[i] === other[i]) i++
      // One path cannot be a file and a directory, or differ only in case.
      if (i === parts.length || i === other.length || parts[i].toLowerCase() === other[i].toLowerCase())
        return false
    }
    return true
  }
  async function submit() {
    const op = dialog.value
    if (loading.value || dirty.value || !['note', 'create', 'rename'].includes(op)) return
    const value = name.value.trim()
    if (op === 'note') {
      const p = /\.md$/i.test(value) ? value : value + '.md'
      if (!value || !validNotePath(p)) {
        error.value = 'Path unavailable. Check for reserved names, length, special characters and conflicts.'
        return
      }
      error.value = ''
      show(p)
      newNote.value = true
      dialog.value = ''
      return
    }
    await task(async () => {
      const changed = await request(op, {
        Vault: op === 'rename' ? current.value.ID : undefined,
        Expected: state.value.Root,
        Name: value
      })
      dialog.value = ''
      const next = await request('read', { Vault: changed.Selected.ID })
      if (dirty.value) return
      install(next, op === 'rename' ? path.value : '')
      status.value = { text: op === 'create' ? 'Encrypted vault created' : 'Name updated' }
    })
  }
  function save() {
    if (!dirty.value || composing.value || outdated.value) return
    const p = path.value
    const body = draft.value
    task(async () => {
      try {
        const data = await request('write', {
          Vault: current.value.ID,
          Expected: current.value.Root,
          Changes: { [p]: encode(body) }
        })
        const latest = draft.value
        install(data, p)
        if (latest !== body) {
          draft.value = latest
          status.value = { text: 'Earlier version synced. You still have unsaved edits.' }
          return
        }
        status.value = { text: 'Published and verified', revision: data.Revision }
      } catch (e) {
        if (e.message.includes('版本已更新')) outdated.value = true
        throw e
      }
    })
  }
  function openPair() {
    openDialog('pair')
    task(async () => {
      pair.value = (await request('pair', { Vault: current.value.ID })).Code
    })
  }
  function revoke(device) {
    if (!confirm(translate('Disconnect just this device? Local files and remote notes will be kept.'))) return
    task(async () => {
      await request('revoke', { Vault: current.value.ID, Device: device.split(':')[0] })
      await refresh()
    })
  }
  async function copyPair() {
    try {
      await navigator.clipboard.writeText(pair.value)
      status.value = { text: 'Pairing code copied' }
    } catch {
      error.value = 'Select the pairing code and copy it manually.'
    }
  }
  function beforeLeave(e) {
    if (dirty.value) {
      e.preventDefault()
      e.returnValue = true
    }
  }
  effects.start(() => {
    document.title = 'Obsidian · MALT Studio'
    if (code.value) task(() => refresh())
    timer = setInterval(() => {
      if (state.value && !needsCode.value && !dialog.value && !document.hidden)
        task(() => refresh(), { background: true })
    }, 7000)
    window.addEventListener('beforeunload', beforeLeave)
  })
  effects.stop(() => {
    clearInterval(timer)
    window.removeEventListener('beforeunload', beforeLeave)
  })
  return bindings(
    {
      code,
      state,
      vaults,
      current,
      files,
      paths,
      path,
      attachmentSize,
      draft,
      initial,
      newNote,
      editor,
      composing,
      dirty,
      text,
      name,
      dialog,
      dialogInput,
      pair,
      status,
      error,
      pollError,
      loading,
      editorLocked,
      outdated,
      needsCode
    },
    {
      meta,
      shorten,
      finishComposition,
      task,
      show,
      refresh,
      choose,
      openDialog,
      submit,
      save,
      openPair,
      revoke,
      copyPair,
      logo
    },
    ['editor', 'dialogInput']
  )
}
