import { createApp, h, shallowRef, ref } from 'vue'
import { studio } from '@dewebprotocol/studio-sdk'
import TodoApp from './TodoApp.vue'
import { validateTodo } from './model.mjs'
import { readTodo, todoChanges } from './records.mjs'
import { sampleTodo } from './sample.mjs'

const preview = window.parent === window
const storageKey = 'malt.todo.preview'
const state = shallowRef(null)
const writable = ref(false)
const busy = ref(false)
const name = ref('产品发布')
const status = ref('')
const error = ref('')
let loadedRoot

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
  if (changes.length) await studio.data.commit(changes)
}

if (preview) {
  writable.value = true
  try {
    const saved = localStorage.getItem(storageKey)
    if (saved) state.value = validateTodo(JSON.parse(saved))
  } catch {
    status.value = '无法读取本地预览记录'
  }
  state.value ??= sampleTodo()
} else {
  studio.subscribe(async snapshot => {
    name.value = snapshot.name
    writable.value = snapshot.writable
    status.value = snapshot.status
    if (snapshot.root === loadedRoot) {
      busy.value = snapshot.busy
      return
    }
    // Never flush a queued edit against the old records at a new SDK root.
    busy.value = true
    loadedRoot = snapshot.root
    try {
      const { items } = await studio.data.list('', { limit: 512 })
      if (loadedRoot !== snapshot.root) return
      state.value = readTodo(Object.fromEntries(items.map(({ path, value }) => [path, value])))
      error.value = ''
    } catch (err) {
      if (loadedRoot !== snapshot.root) return
      state.value = null
      error.value = '无法打开任务。' + err.message
      studio.setEditing(false)
    } finally {
      if (loadedRoot === snapshot.root) busy.value = snapshot.busy
    }
  })
}

createApp({
  render: () => state.value ? h(TodoApp, {
    state: state.value, name: name.value, preview,
    writable: writable.value, busy: busy.value, status: error.value || status.value,
    save, onEditing: studio.setEditing
  }) : h('p', { role: error.value ? 'alert' : 'status' }, error.value || '正在连接 Studio…')
}).mount('#app')
