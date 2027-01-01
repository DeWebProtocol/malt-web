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
  const paths = derived(() => Object.keys(files.value).sort((a, b) => a.localeCompare(b, 'zh')))
  const path = cell('')
  const attachmentSize = derived(() => atob(files.value[path.value] || '').length.toLocaleString())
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

  const shorten = (root) => (root ? root.slice(0, 9) + '…' + root.slice(-8) : '等待首次提交')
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
    if (r.status === 403) reconnect('连接码无效或已失效，请输入当前本机连接码')
    if (!r.ok) throw new Error('本机服务暂不可用')
    const data = await r.json()
    if (data.Error) throw new Error(data.Error)
    const previous = state.value
    if (previous && ['Bucket', 'Tenant', 'Owner'].some((k) => data[k] !== previous[k])) {
      reconnect('账户或 Bucket 已变更。请连接原实例，或备份草稿后重新打开页面。')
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
        error.value = '当前 Markdown 文件不是有效的 UTF-8，已保留原始字节。'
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
      if (existing && !force) status.value = '已同步远端修改 · r' + snap.Revision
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
        error.value = '路径不可用。请检查保留名称、长度、特殊字符和文件名冲突。'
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
      status.value = op === 'create' ? '已创建加密笔记库' : '已更新名称'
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
          status.value = '先前版本已同步，仍有新修改'
          return
        }
        status.value = '已发布并验证 · r' + data.Revision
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
    if (!confirm('只断开此设备？本地文件和远端笔记都将保留。')) return
    task(async () => {
      await request('revoke', { Vault: current.value.ID, Device: device.split(':')[0] })
      await refresh()
    })
  }
  async function copyPair() {
    try {
      await navigator.clipboard.writeText(pair.value)
      status.value = '配对码已复制'
    } catch {
      error.value = '请选中配对码并手动复制'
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
    document.documentElement.lang = 'zh-CN'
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
