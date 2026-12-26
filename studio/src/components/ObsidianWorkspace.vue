<script setup>
import { computed, nextTick, onMounted, onUnmounted, ref, shallowRef } from 'vue'
import logo from '../assets/malt-wordmark.svg'
import './obsidian.css'

const meta = document.querySelector('meta[name="malt-desktop"]')
const code = ref(meta?.content || '')
const state = shallowRef(null)
const vaults = computed(() => state.value?.Vaults || [])
const current = shallowRef(null)
const files = shallowRef({})
const paths = computed(() => Object.keys(files.value).sort((a, b) => a.localeCompare(b, 'zh')))
const path = ref('')
const attachmentSize = computed(() => atob(files.value[path.value] || '').length.toLocaleString())
const draft = ref('')
const initial = ref('')
const newNote = ref(false)
const editor = ref(null)
// Vue defers v-model updates until the input method commits its text.
const composing = ref(false)
const dirty = computed(() => composing.value || newNote.value || draft.value !== initial.value)
const text = computed(() => /\.md$/i.test(path.value))
const name = ref('')
const dialog = ref('')
const dialogInput = ref(null)
const pair = ref('')
const status = ref('')
const error = ref('')
const pollError = ref('')
const loading = ref(false)
const editorLocked = ref(false)
const outdated = ref(false)
const needsCode = ref(!code.value)
let timer

const shorten = root => root ? root.slice(0, 9) + '…' + root.slice(-8) : '等待首次提交'
function bytes(input) {
  const a = Uint8Array.from(atob(input), c => c.charCodeAt(0))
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
    method: 'POST', redirect: 'error', credentials: 'omit', cache: 'no-store',
    headers: { 'Content-Type': 'application/json', 'X-Malt-Desktop': code.value.trim() },
    body: JSON.stringify({ Action, ...props })
  })
  if (r.status === 403) reconnect('连接码无效或已失效，请输入当前本机连接码')
  if (!r.ok) throw new Error('本机服务暂不可用')
  const data = await r.json()
  if (data.Error) throw new Error(data.Error)
  const previous = state.value
  if (previous && ['Bucket', 'Tenant', 'Owner'].some(k => data[k] !== previous[k])) {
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
    try { body = bytes(raw) } catch { error.value = '当前 Markdown 文件不是有效的 UTF-8，已保留原始字节。'; path.value = ''; return }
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
  show(Object.hasOwn(files.value, prefer) ? prefer : paths.value.find(p => /\.md$/i.test(p)) || paths.value[0] || '')
}
async function refresh(force = false) {
  const data = await request('list')
  needsCode.value = false
  const existing = data.Vaults?.find(v => v.ID === current.value?.ID)
  const v = existing || data.Vaults?.[0]
  if (!v) { state.value = data; return }
  if (force || v.Root !== current.value?.Root || !existing) {
    if (dirty.value) { outdated.value = true; return }
    const snap = await request('read', { Vault: v.ID })
    if (dirty.value) { outdated.value = true; return }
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
  nextTick(() => dialogInput.value?.focus())
}
// Match the desktop companion's portable filename and directory rules.
// Check before opening the editor, while the name can still be changed.
function validNotePath(p) {
  const utf8 = new TextEncoder()
  const parts = p.split('/')
  if (parts.length > 25 || utf8.encode(p).length > 700) return false
  const reserved = /^(?:con|prn|aux|nul|com[1-9¹²³]|lpt[1-9¹²³])(?:\.|$)|^(?:desktop\.ini|thumbs\.db)$/i
  for (const part of parts) {
    if (!part || part !== part.trim() || part.startsWith('.') || part.endsWith('.') ||
        utf8.encode(part).length > 128 || /[<>:"\\|?*\p{Cc}\p{Mn}]/u.test(part) || reserved.test(part)) return false
  }
  for (const existing of paths.value) {
    const other = existing.split('/')
    let i = 0
    while (i < parts.length && i < other.length && parts[i] === other[i]) i++
    // One path cannot be a file and a directory, or differ only in case.
    if (i === parts.length || i === other.length || parts[i].toLowerCase() === other[i].toLowerCase()) return false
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
      error.value = '路径不可用。请检查保留名称、长度、特殊字符和文件名冲突。'; return
    }
    error.value = ''
    show(p); newNote.value = true; dialog.value = ''; return
  }
  await task(async () => {
    const changed = await request(op, { Vault: op === 'rename' ? current.value.ID : undefined, Expected: state.value.Root, Name: value })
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
      const data = await request('write', { Vault: current.value.ID, Expected: current.value.Root, Changes: { [p]: encode(body) } })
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
  task(async () => { pair.value = (await request('pair', { Vault: current.value.ID })).Code })
}
function revoke(device) {
  if (!confirm('只断开此设备？本地文件和远端笔记都将保留。')) return
  task(async () => {
    await request('revoke', { Vault: current.value.ID, Device: device.split(':')[0] })
    await refresh()
  })
}
async function copyPair() {
  try { await navigator.clipboard.writeText(pair.value); status.value = '配对码已复制' }
  catch { error.value = '请选中配对码并手动复制' }
}
function beforeLeave(e) { if (dirty.value) {e.preventDefault(); e.returnValue = true} }
onMounted(() => {
  document.title = 'Obsidian · MALT Studio'
  document.documentElement.lang = 'zh-CN'
  if (code.value) task(() => refresh())
  timer = setInterval(() => {
    if (state.value && !needsCode.value && !dialog.value && !document.hidden) task(() => refresh(), { background: true })
  }, 7000)
  window.addEventListener('beforeunload', beforeLeave)
})
onUnmounted(() => {clearInterval(timer); window.removeEventListener('beforeunload', beforeLeave)})
</script>

<template>
 <div class="obs-app">
  <header><img :src="logo" alt="MALT" width="86"><b>Studio</b><span class="divider">/</span><b class="product">Obsidian</b>
    <span class="right" v-if="state && !needsCode"><span class="dot" v-if="!pollError"></span>{{ pollError ? '正在重试' : '本机已连接' }} · {{ state.Owner }}</span></header>
  <main v-if="!meta || needsCode || !state" class="connect">
    <h1>连接 MALT Sync</h1>
    <template v-if="!meta">
      <p>先启动 MALT Sync 桌面客户端。请在本机窗口核对账户和 Bucket，再创建或连接 Vault。网页不会转交你的登录信息。</p>
      <a href="http://127.0.0.1:43147/?app=obsidian" rel="noreferrer">打开本机 Studio ↗</a>
      <p>如果更改过端口，请使用客户端显示的地址。</p>
    </template>
    <form v-else-if="needsCode" @submit.prevent="task(() => refresh())">
      <label>输入本机实例目录中 studio-code.txt 的连接码<input type="password" v-model="code" :disabled="loading" autocomplete="off" required></label>
      <button class="primary" :disabled="loading">连接本机</button>
      <label v-if="dirty">未保存的草稿，可先复制备份<textarea readonly :value="draft"></textarea></label>
    </form>
    <button v-else :disabled="loading" @click="task(() => refresh())">{{ loading ? '正在核对版本…' : '重新连接' }}</button>
    <p role="alert" v-if="error">{{ error }}</p>
  </main>
  <main v-else :inert="!!dialog">
    <div class="heading">
      <div><small>OBSIDIAN · 加密 BUCKET</small><h1>{{ state.Name }}</h1></div>
      <div class="actions">
       <button :disabled="loading || dirty" @click="task(() => refresh(true))">刷新</button>
       <button class="primary" :disabled="loading || dirty" @click="openDialog('create')">＋ 新建 Vault</button>
      </div>
    </div>
    <div v-if="(error || pollError) && !dialog" role="alert">{{ error || pollError }}</div>
    <div v-if="!current" class="welcome">
      <h2>在这里创建第一个 Vault</h2><p>每个笔记库都有独立的文件树，可以分别连接到 Obsidian。</p>
    </div>
    <div class="shell" v-else>
      <aside>
        <small>笔记库　{{ vaults.length }}</small>
        <button class="item" v-for="v in vaults" :key="v.ID" :aria-pressed="current.ID===v.ID" :disabled="loading || dirty" @click="choose(v.ID)">
          <span class="glyph"><svg viewBox="0 0 24 24" width="20" fill="none" stroke="currentColor" stroke-width="1.7"><path d="M3 5Q9 3 12 6Q16 3 21 5V20Q16 18 12 21Q9 18 3 20ZM12 6V21"/></svg></span>
          <span>{{ v.Name }}<small>{{ v.Devices?.length || 0 }} 台设备</small></span>
        </button>
        <details>
          <summary>应用版本 · r{{ state.Revision }}</summary>
          <small>Bucket ID</small><code>{{ state.Bucket }}</code><small>应用 Root</small><code>{{ state.Root }}</code>
        </details>
      </aside>
      <article>
        <div class="heading">
          <div><h2>{{ current.Name }}</h2><small>{{ paths.length }} 个文件　·　{{ shorten(current.Root) }}</small></div>
          <div class="actions">
            <button :disabled="loading || dirty" @click="openDialog('rename')">重命名</button>
            <button class="dark" :disabled="loading || dirty" @click="openPair">连接桌面插件</button>
          </div>
        </div>
        <div class="library">
          <section class="index">
            <button class="new" :disabled="loading || dirty" @click="openDialog('note')">＋ 新建笔记</button>
            <button v-for="p in paths" :key="p" class="file" :aria-pressed="p===path" :disabled="loading || dirty" @click="show(p)">{{ p }}</button>
          </section>
          <section class="editor" v-if="path">
            <h3>{{ path }}</h3>
            <template v-if="text">
              <textarea ref="editor" spellcheck="false" aria-label="Markdown 正文" v-model="draft" :readonly="editorLocked"
                @compositionstart="composing=true" @compositionend="finishComposition" @change="finishComposition"
                placeholder="输入 Markdown…"></textarea>
              <p v-if="outdated" role="alert">远端版本有变化，草稿仍保留在此处。复制草稿后放弃修改并刷新。</p>
              <div class="actions">
                <small>{{ dirty ? '本地草稿' : '已验证' }}</small>
                <button v-if="dirty" :disabled="loading || composing" @click="show(Object.hasOwn(files,path) ? path : ''); task(() => refresh(true))">放弃修改</button>
                <button class="primary" :disabled="!dirty || loading || composing || outdated" @click="save">保存并同步</button>
              </div>
            </template>
            <p v-else>已验证附件 · {{ attachmentSize }} 字节。请在 Obsidian 中打开。</p>
          </section>
          <section v-else class="welcome"><h3>还没有笔记</h3><p>从本机插件上传，或直接新建一份 Markdown。</p></section>
        </div>
        <div class="devices"><small>已连接的设备</small>
          <span v-if="!current.Devices?.length">暂无</span>
          <button v-for="d in current.Devices" :key="d" :disabled="loading" @click="revoke(d)">{{ d.slice(65) }} · 断开</button>
        </div>
      </article>
    </div>
    <footer><span>端到端加密　·　内容和文件名仅在本机解密</span><span role="status">{{ loading ? '正在核对…' : status || '已核对 · r' + state.Revision }}</span></footer>
  </main>
  <div v-if="dialog" class="shade" @keydown.esc="!loading && (dialog=pair='')">
    <form role="dialog" aria-modal="true" class="popup" @submit.prevent="submit">
      <h2>{{ {create:'新建 Vault',rename:'重命名 Vault',note:'新建笔记',pair:'连接桌面插件'}[dialog] }}</h2>
      <template v-if="dialog==='pair'">
        <p>在「{{ current.Name }}」对应的本地 Vault 中启用 MALT Sync，打开插件设置，粘贴一次性配对码。10 分钟内有效。</p>
        <input ref="dialogInput" aria-label="配对码" :value="pair" readonly @focus="$event.target.select()">
        <p>首次同步会合并两侧文件。不同内容的同名文件需手动处理。</p>
      </template>
      <label v-else>{{ dialog==='note' ? '相对路径，例如 论文/提纲.md' : '笔记库名称' }}
        <input ref="dialogInput" v-model="name" required maxlength="96" :disabled="loading">
      </label>
      <p v-if="error" role="alert">{{ error }}</p>
      <div class="actions">
        <button type="button" :disabled="loading" @click="dialog='';pair='';error=''">关闭</button>
        <button v-if="dialog==='pair'" type="button" class="primary" :disabled="!pair" @click="copyPair">复制配对码</button>
        <button v-else class="primary" :disabled="loading || !name.trim()">确认</button>
      </div>
    </form>
  </div>
 </div>
</template>
