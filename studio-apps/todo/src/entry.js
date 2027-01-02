import { createApp, h, shallowRef, ref } from 'vue'
import { studio } from '@dewebprotocol/studio-sdk'
import TodoApp from './TodoApp.vue'
import { validateTodo } from './model.mjs'
import { readSnapshot, hintPath } from './snapshot.mjs'
import { todoChanges } from './records.mjs'
import { sampleTodo } from './sample.mjs'
import { errorKey, taskLabel } from './task-text.mjs'
import { navigation } from './navigation.mjs'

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
const preferred = navigator.language.split('-')[0]
const locale = ref(navigation(preferred === 'zh' ? 'zh-CN' : preferred).lang)
const tr = key => taskLabel(locale.value,key)
document.documentElement.lang = locale.value
const foregroundNotifications = ref(false)
const notify = text => preview ? Promise.resolve(false) : studio.notify(text)
const loadedRoot = ref('')
let lastSnapshot

function local(state) {
  try {
    localStorage.setItem(storageKey, JSON.stringify(state))
    status.value = '已保存在此浏览器'
  } catch {
    status.value = '仅保留在当前页面'
  }
}

async function save(next, base) {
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
    try { await studio.data.commit(changes, base) }
    catch (err) {
      throw Object.assign(new Error(errorKey(err,'保存失败。')), { code:err?.code })
    }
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
  state.value ??= sampleTodo(tr)
} else {
  studio.subscribe(async snapshot => {
    lastSnapshot = snapshot
    name.value = snapshot.name
    locale.value = navigation(snapshot.locale).lang
    document.documentElement.lang = locale.value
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
      error.value = errorKey(err,'无法打开任务。请检查数据版本和读取权限。')
      studio.setEditing(false)
    } finally {
      if (lastSnapshot === snapshot) busy.value = snapshot.busy
    }
  })
}

createApp({
  render: () => state.value ? h(TodoApp, {
    locale: locale.value, notify, foregroundNotifications: foregroundNotifications.value,
    state: state.value, root: loadedRoot.value, baseId: baseId.value, name: preview ? tr(name.value) : name.value, preview,
    writable: writable.value, busy: busy.value, status: preview ? tr(status.value) : status.value,
    save, treeHintSeen:hintSeen, onTreeHint:markTreeHintSeen, onEditing:studio.setEditing
  }) : h('p', { role: error.value ? 'alert' : 'status' }, tr(error.value || '正在连接 Studio…'))
}).mount('#app')
