<script setup>
import { computed, nextTick, onMounted, onUnmounted, ref, watch } from 'vue'
import TaskPage from './TaskPage.vue'
import { usePages } from './routes.mjs'
import { summary } from './markdown.mjs'
import TaskEditor from './TaskEditor.vue'
import TodoIcon from './TodoIcon.vue'
import { addList, buildTree, calendarDay, editTask, moveTask, maxDepth, priorities } from './model.mjs'
import { useTodoEdits } from './edits.mjs'
import './todo.css'

const props = defineProps({
  state: { type: Object, required: true }, writable: Boolean, busy: Boolean,
  name: String, status: String, preview: Boolean, save: { type: Function, required: true }
})
const emit = defineEmits(['editing'])
const tree = computed(() => buildTree(props.state.tasks))
const editor = ref(null)
const { listId, taskId, flat, navigate } = usePages(editor, () => { error.value = '请先保存或取消编辑。' })
const page = computed(() => tree.value.nodes.get(taskId.value))
const dragging = ref(null)
const dropTarget = ref(null)
const listName = ref('')
const listField = ref(null)
const collapsed = ref(new Set(props.preview ? ['7'] : []))
const highlight = ref(null)
const { change, undo, error } = useTodoEdits(props, confirmEdit, cancel)
const today = ref(calendarDay())
let timer
onMounted(() => { timer = setInterval(() => { today.value = calendarDay() }, 60000) })
onUnmounted(() => clearInterval(timer))
const current = computed(() => props.state.lists.find(l => l.id === listId.value))
const leaves = computed(() => tree.value.leaves.filter(t => !current.value || t.listId === current.value.id))
const remaining = computed(() => leaves.value.filter(t => !t.done).length)
const rows = computed(() => {
  if (flat.value) return tree.value.next
  const nodes = []
  function visit(t) {
    nodes.push(t)
    if (!collapsed.value.has(t.id)) t.children.forEach(visit)
  }
  for (const t of tree.value.roots) if (!current.value || t.listId === current.value.id) visit(t)
  return nodes
})

watch(editor, value => emit('editing', Boolean(value)))
watch(() => props.state, () => {
  if ((listId.value && !current.value) || (taskId.value && !page.value)) navigate('tree', null, true)
})
watch(() => props.writable, enabled => { if (!enabled) cancel() })

function cancel() {
  error.value = ''
  editor.value = null
  listName.value = ''
}

function show(mode, id = null) {
  cancel()
  navigate(id ? 'list' : mode, id)
  highlight.value = null
}

function openTask(id) {
  if (!editor.value) navigate('task', id)
}

function drag(event, task) {
  if (!props.writable || props.busy || editor.value || flat.value) return event.preventDefault()
  dragging.value = task.id
  event.dataTransfer.effectAllowed = 'move'
  event.dataTransfer.setData('text/plain', task.title)
}

function over(event, id) {
  if (!dragging.value || dragging.value === id) return
  event.preventDefault()
  event.dataTransfer.dropEffect = 'move'
  dropTarget.value = id
}

function endDrag() {
  dragging.value = dropTarget.value = null
}

function drop(parentId) {
  const id = dragging.value
  endDrag()
  if (!id || !props.writable || props.busy || editor.value) return
  try {
    change(moveTask(props.state, id, parentId), id)
  } catch (err) {
    error.value = err.message
  }
}

function start(action, id = null) {
  if (props.busy || !props.writable || editor.value) return
  editor.value = { action, id, listId: current.value?.id ?? props.state.lists[0].id }
  if (action === 'list') {
    if (page.value) navigate('tree')
    nextTick(() => listField.value?.focus())
  }
}

function locate(t) {
  show('tree')
  t.path.forEach(id => collapsed.value.delete(id))
  highlight.value = t.id
  nextTick(() => document.querySelector('.todo .selected .title')?.focus())
}

function confirmEdit(focus) {
  const addedList = editor.value?.action === 'list'
  cancel()
  highlight.value = focus
  if (addedList) show('tree', props.state.lists.at(-1).id)
  if (focus) {
    const t = tree.value.nodes.get(focus)
    if (!page.value && (flat.value || (current.value && current.value.id !== t.listId))) show('tree')
    t.path.forEach(id => collapsed.value.delete(id))
    highlight.value = focus
  }
}

function toggle(id) {
  if (collapsed.value.has(id)) collapsed.value.delete(id)
  else collapsed.value.add(id)
}

function setPriority(t, event) {
  const value = event.target.value
  event.target.value = String(t.priority)
  change(editTask(props.state, t.id, { priority: value === 'inherit' ? value : Number(value) }))
}

function dateLabel(date) {
  if (date === today.value) return '今天'
  if (date === calendarDay(1)) return '明天'
  return date.slice(0,4) === today.value.slice(0,4) ? date.slice(5).replace('-', '/') : date
}

function pathLabel(t) {
  const list = props.state.lists.find(l => l.id === t.listId)
  return [list.name, ...t.path.map(id => tree.value.nodes.get(id).title)].join(' › ')
}
</script>

<template>
  <div class="todo" lang="zh-CN">
    <header v-if="preview" class="preview-bar">
      <span class="wordmark"><img src="./malt-wordmark.svg" alt="MALT" /></span>
      <span>/</span> Buckets <span>/</span> <strong>{{ name }}</strong>
      <small>本地预览</small>
    </header>
    <main>
      <div class="app-heading">
        <span class="logo"><TodoIcon name="todo" :size="21" /></span>
        <div><h1>{{ name }}</h1><small>Todo</small></div>
        <span class="sync" role="status">{{ status || (!writable ? '只读' : '') }}</span>
      </div>
      <div class="workspace">
        <nav aria-label="待办视图">
          <button :disabled="!!editor" :aria-pressed="!page && !current && !flat" @click="show('tree')"><TodoIcon name="tasks" />任务树</button>
          <button :disabled="!!editor" :aria-pressed="flat" @click="show('next')"><TodoIcon name="next" />下一步<small>{{ tree.next.length }}</small></button>
          <h3>我的清单</h3>
          <button v-for="list in state.lists" :key="list.id" :disabled="!!editor" :aria-pressed="current?.id === list.id" @click="show('tree', list.id)">
            <TodoIcon name="list" /><span>{{ list.name }}</span>
            <small>{{ tree.next.filter(t => t.listId === list.id).length }}</small>
          </button>
          <button v-if="writable" :disabled="busy || !!editor" @click="start('list')"><TodoIcon name="plus" />新建清单</button>
        </nav>
        <section class="board">
          <p v-if="error" role="alert">{{ error }}</p>
          <TaskPage v-if="page" :key="page.id" :task="page" :tree="tree" :state="state" :editor="editor"
            :writable="writable" :busy="busy" :undo="!!undo" @open="openTask" @list="show('tree', $event)"
            @start="start" @cancel="cancel" @save="change" @undo="change(undo, null, true)"
            @toggle="change(editTask(state, page.id, {completed: !page.done}))" />
          <template v-else>
          <div class="board-heading">
            <div>
              <h2>{{ flat ? '下一步' : current?.name || '任务树' }}</h2>
              <small>{{ flat ? '先按优先级，再按截止日期' : (leaves.length - remaining) + ' / ' + leaves.length + ' 项完成' }}</small>
            </div>
            <div v-if="writable" class="actions">
              <button v-if="undo" :disabled="busy || !!editor" @click="change(undo, null, true)">撤销</button>
              <button class="primary" :disabled="busy || !!editor" @click="start('add')"><TodoIcon name="plus" />新任务</button>
            </div>
          </div>
          <div v-if="writable && !flat && !editor" class="drop-root" :class="{ target: dropTarget === 'root' }"
            @dragover="over($event, 'root')" @drop.prevent="drop(null)">{{ dragging ? '拖到这里移至清单顶层' : '拖到其他任务上可设为子任务' }}</div>
          <div v-if="editor?.action === 'list'" class="editor" :inert="busy" @keydown.esc="cancel">
            <input ref="listField" v-model="listName" placeholder="清单名称" aria-label="清单名称" maxlength="40"
              @keydown.enter.prevent="!$event.isComposing && change(addList(state, listName))" />
            <div class="actions">
              <button @click="cancel">取消</button>
              <button class="primary" :disabled="!listName.trim() || busy" @click="change(addList(state, listName))">创建清单</button>
            </div>
          </div>
          <TaskEditor v-else-if="editor && !editor.id" :inert="busy" :editor="editor" :tree="tree" :state="state" @save="change" @cancel="cancel" />
          <ul>
            <li v-for="t in rows" :key="t.id" :style="{ '--level': flat ? 0 : t.path.length }"
              :class="{ selected: highlight === t.id, nested: !flat && t.path.length, branch: t.children.length }">
              <div class="task" :class="{ target: dropTarget === t.id, moving: dragging === t.id }"
                :draggable="writable && !busy && !editor && !flat" @dragstart="drag($event, t)" @dragend="endDrag"
                @dragover="over($event, t.id)" @dragleave="!$event.currentTarget.contains($event.relatedTarget) && (dropTarget = null)"
                @drop.prevent="drop(t.id)">
                <span v-if="writable && !flat" class="grip" title="拖到另一项任务下成为子任务"><TodoIcon name="grip" :size="16" /></span>
                <button v-if="t.children.length" class="fold" :aria-label="(collapsed.has(t.id) ? '展开' : '折叠') + t.title"
                  :aria-expanded="!collapsed.has(t.id)" :disabled="!!editor" @click="toggle(t.id)">
                  <TodoIcon name="down" :size="16" />
                </button>
                <label v-else class="check">
                  <input type="checkbox" :checked="t.done" :aria-label="(t.done ? '重新打开' : '完成') + t.title"
                    :disabled="!writable || busy || !!editor" @change="$event.target.checked = t.done; change(editTask(state, t.id, { completed: !t.done }))" />
                </label>
                <div class="body">
                  <div class="line">
                    <button class="title" :class="{ done: t.done }" :disabled="!!editor" @click="openTask(t.id)">{{ t.title }}</button>
                    <span v-if="t.children.length" class="progress">
                      <span><i :style="{ width: t.finished / t.total * 100 + '%' }"></i></span>{{ t.finished }}/{{ t.total }}
                    </span>
                    <span class="urgent" v-if="collapsed.has(t.id) && t.urgent && t.children.length">含 {{ t.urgent }} 项 P1</span>
                  </div>
                  <span class="note" v-if="t.description">{{ summary(t.description) }}</span>
                  <button v-if="flat" class="path" :disabled="!!editor" @click="locate(t)">{{ pathLabel(t) }} ↗</button>
                </div>
                <time v-if="t.dueDate" :datetime="t.dueDate" :class="{ urgent: !t.done && t.dueDate <= today }">
                  {{ !t.done && t.dueDate < today ? '逾期 ' : '' }}{{ dateLabel(t.dueDate) }}
                </time>
                <label class="priority" :class="'p' + t.effective">
                  <span>{{ (t.priority === 'inherit' ? '↳ ' : '') + (t.effective ? 'P' + t.effective : '未设') }}</span>
                  <select :value="String(t.priority)" :disabled="!writable || busy || !!editor" :aria-label="t.title + '优先级'" @change="setPriority(t, $event)">
                    <option v-if="t.parentId" value="inherit">跟随上级 · {{ priorities[tree.nodes.get(t.parentId).effective] }}</option>
                    <option v-for="p in [1,2,3,0]" :key="p" :value="String(p)">{{ priorities[p] }}</option>
                  </select>
                </label>
                <button v-if="writable && t.path.length + 1 < maxDepth" class="split" :disabled="busy || !!editor"
                  :aria-label="'拆分' + t.title" @click="start('split', t.id)"><TodoIcon name="plus" :size="15" /><span>拆分</span></button>
                <small v-else-if="writable" class="limit">5 层</small>
              </div>
              <TaskEditor v-if="editor?.action === 'split' && editor.id === t.id" :inert="busy" :editor="editor" :tree="tree" :state="state" @save="change" @cancel="cancel" />
            </li>
          </ul>
          <p v-if="!rows.length && !editor" class="empty">{{ flat ? '没有未完成的任务' : '清单是空的，添加第一项任务吧。' }}</p>
          </template>
        </section>
      </div>
    </main>
  </div>
</template>
