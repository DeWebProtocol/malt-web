import { createApp, h, shallowRef, ref } from 'vue'
import { studio } from '@dewebprotocol/studio-sdk'
import TodoApp from './TodoApp.vue'
import { validateTodo } from './model.mjs'
import { readSnapshot, hintPath } from './snapshot.mjs'
import { todoChanges } from './records.mjs'
import { sampleTodo } from './sample.mjs'

const preview = window.parent === window
const storageKey = 'malt.todo.preview'
let hintSeen = false
let hintStored = false
function markTreeHintSeen() {
  hintSeen = true
  if (preview) {
    try { localStorage.setItem(storageKey + '.treeHint', 'seen') } catch { /* This session only. */ }
  }
}
const state = shallowRef(null)
const writable = ref(false)
const busy = ref(false)
const name = ref('产品发布')
const status = ref('')
const error = ref('')
const baseId = ref('')
const locale = ref('zh-CN')
const foregroundNotifications = ref(false)
const notify = text => preview ? Promise.resolve(false) : studio.notify(text)
const loadedRoot = ref('')
let lastSnapshot, editingBase
function editing(active) {
  editingBase = active ? { root: loadedRoot.value, id: baseId.value } : undefined
  studio.setEditing(active)
}

function local(state) {
  try {
    localStorage.setItem(storageKey, JSON.stringify(state))
    status.value = '已保存在此浏览器'
  } catch {
    status.value = '仅保留在当前页面'
  }
}

async function save(next) {
  if (!writable.value || busy.value) throw new Error('当前无法保存，请稍后重试。')
  if (preview) {
    state.value = next
    local(next)
    return
  }
  const changes = todoChanges(state.value, next)
  // The sandbox has no localStorage. Remember the hint with the next real
  // change, without creating a Bucket revision for a read-only visit.
  if (changes.length && hintSeen && !hintStored) changes.push({ path:hintPath, value:true })
  if (changes.length) {
    const base = editingBase?.root === loadedRoot.value ? editingBase.id : baseId.value
    await studio.data.commit(changes, { expectedRoot: loadedRoot.value, expectedBaseId: base })
  }
}

if (preview) {
  writable.value = true
  try {
    hintSeen = localStorage.getItem(storageKey + '.treeHint') === 'seen'
    const saved = localStorage.getItem(storageKey)
    if (saved) state.value = validateTodo(JSON.parse(saved))
  } catch {
    status.value = '无法读取本地预览记录'
  }
  state.value ??= sampleTodo()
} else {
  studio.subscribe(async snapshot => {
    lastSnapshot = snapshot
    name.value = snapshot.name
    locale.value = snapshot.locale
    foregroundNotifications.value = snapshot.foregroundNotifications
    writable.value = snapshot.writable && Boolean(snapshot.baseId)
    status.value = snapshot.status
    if (snapshot.root === loadedRoot.value) {
      baseId.value = snapshot.baseId
      busy.value = snapshot.busy
      return
    }
    // Never flush a queued edit against the old records at a new SDK root.
    busy.value = true
    try {
      const current = await readSnapshot(studio.data, snapshot.root)
      if (lastSnapshot !== snapshot) return
      loadedRoot.value = snapshot.root
      baseId.value = snapshot.baseId
      hintStored = current.hint
      hintSeen ||= hintStored
      state.value = current.state
      error.value = ''
    } catch (err) {
      if (lastSnapshot !== snapshot) return
      loadedRoot.value = baseId.value = ''
      state.value = null
      error.value = '无法打开任务。' + err.message
      studio.setEditing(false)
    } finally {
      if (lastSnapshot === snapshot) busy.value = snapshot.busy
    }
  })
}

createApp({
  render: () => state.value ? h(TodoApp, {
    locale: locale.value, notify, foregroundNotifications: foregroundNotifications.value,
    state: state.value, root: loadedRoot.value, baseId: baseId.value, name: name.value, preview,
    writable: writable.value, busy: busy.value, status: error.value || status.value,
    save, treeHintSeen:hintSeen, onTreeHint:markTreeHintSeen, onEditing: editing
  }) : h('p', { role: error.value ? 'alert' : 'status' }, error.value || '正在连接 Studio…')
}).mount('#app')
