<script setup>
import { computed, nextTick, onMounted, onUnmounted, ref, watch } from 'vue'
import DayView from './DayView.vue'
import CalendarBoard from './CalendarBoard.vue'
import TaskGraph from './TaskGraph.vue'
import TaskBoard from './TaskBoard.vue'
import { applyBoardMove, boardTasks, columns, planBoardMove } from './board.mjs'
import { project, clock, checkAt } from './planner.mjs'
import TaskPage from './TaskPage.vue'
import { usePages } from './routes.mjs'
import { summary } from './markdown.mjs'
import TaskEditor from './TaskEditor.vue'
import TodoIcon from './TodoIcon.vue'
import { addTasks, addList, buildTree, calendarDay, editTask, moveTask, maxDepth, priorities } from './model.mjs'
import { useTodoEdits } from './edits.mjs'
import { openBackground } from './interactions.mjs'
import './todo.css'
import './day.css'

const props = defineProps({
  treeHintSeen: Boolean,
  state: { type: Object, required: true }, writable: Boolean, busy: Boolean,
  name: String, status: String, preview: Boolean, save: { type: Function, required: true }
})
const emit = defineEmits(['editing','treeHint'])
const editor = ref(null)
const { listId, taskId, flat, navigate, view } = usePages(editor, () => { error.value = '请先保存或取消编辑。' })
const { state, change, undo, error, dirty, failure, conflict, retry, discard } = useTodoEdits(props, applyEdit, cancel, () => !!editor.value)
const writable = computed(() => props.writable && !conflict.value)
const tree = computed(() => buildTree(state.value.tasks))
const page = computed(() => tree.value.nodes.get(taskId.value))
const dragging = ref(null)
const dropTarget = ref(null)
const listName = ref('')
const listField = ref(null)
const collapsed = ref(new Set(props.preview ? ['7'] : []))
const highlight = ref(null)
const now = ref(new Date())
const energy = ref('normal')
const day = computed(() => project(tree.value, now.value, energy.value))
const today = computed(() => day.value.day)
const tabs = { now:'现在', today:'今日', board:'看板', calendar:'日程', waiting:'等待与验收', tree:'任务树', graph:'依赖图', next:'下一步' }
const planner = computed(() => ['now','today','board','calendar','waiting','graph'].includes(view.value))
const boardList = ref('')
const doingCount = computed(() => boardTasks(tree.value).doing.length)
watch(state, value => {
  if (boardList.value && !value.lists.some(l => l.id === boardList.value)) boardList.value = ''
})
const dialog = ref()
const treeHint = ref(false)
let hinted = false
watch([view,writable,editor,dragging,undo], ([mode,enabled,editing,moving,notice], _, cleanup) => {
  treeHint.value = false
  if (hinted || props.treeHintSeen || !enabled || editing || moving || notice ||
      !['tree','list'].includes(mode) || !state.value.tasks.length) return
  hinted = treeHint.value = true
  emit('treeHint')
  const timer = setTimeout(() => { treeHint.value = false }, 4500)
  cleanup(() => clearTimeout(timer))
}, { immediate:true })
const from = ref('now')
const fromList = ref(null)
let returnScroll = 0
const groupNotice = ref('')
function moveOnBoard(id, from, to) {
  if (!writable.value || editor.value) return
  const task = tree.value.nodes.get(id)
  const plan = planBoardMove(task, from, to)
  if (!plan) return
  const before = state.value
  change(applyBoardMove(before, plan.changes))
  if (undo.value === before && task.children.length) {
    const name = columns.find(c => c.id === to).name
    groupNotice.value = '已移至' + name + (plan.skipped ? '，跳过 ' + plan.skipped + ' 项' : '') + ' · ' + task.title
  }
}
watch(undo, () => { groupNotice.value = '' }, { flush: 'sync' })
const undoNotice = computed(() => {
  if (!undo.value) return ''
  if (groupNotice.value) return groupNotice.value
  const before = undo.value.tasks
  const after = state.value.tasks
  if (before.length > after.length) {
    const deleted = before.filter(t => !tree.value.nodes.has(t.id))
    const root = deleted.find(t => !t.parentId || tree.value.nodes.has(t.parentId))
    return '已删除「' + root.title + '」' + (deleted.length > 1 ? '及 ' + (deleted.length - 1) + ' 个子任务' : '')
  }
  if (after.length > before.length) return '已添加 ' + (after.length - before.length) + ' 个任务'
  if (state.value.lists.length > undo.value.lists.length) return '已新建清单「' + state.value.lists.at(-1).name + '」'
  const previous = new Map(before.map(t => [t.id,t]))
  const changed = after.find(t => JSON.stringify(t) !== JSON.stringify(previous.get(t.id)))
  return changed ? '已更新「' + changed.title + '」' : ''
})
let undoTimer
watch(undo, previous => {
  clearTimeout(undoTimer)
  if (previous) undoTimer = setTimeout(() => { undo.value = null }, 12000)
})
onUnmounted(() => clearTimeout(undoTimer))
// Never carry a workspace-level undo into or out of a detail page.
watch([view,listId,taskId], () => { undo.value = null }, { flush: 'sync' })
function draft(active) {
  if (active) editor.value = { action: 'draft', id: taskId.value }
  else cancel()
}
function backToSource(replace = false) {
  const list = state.value.lists.find(l => l.id === fromList.value)
  navigate(list ? 'list' : from.value, list?.id ?? null, replace)
  nextTick(() => window.scrollTo(0, returnScroll))
}
watch(editor, async value => {
  if (value && planner.value) {
    await nextTick()
    dialog.value?.showModal()
  }
})
function patch(t, fields) {
  if (!editor.value && writable.value) change(editTask(state.value, t.id, fields))
}
function finish(t) {
  if (!t.done && (t.blockers.length || t.stage === 'waiting')) {
    error.value = '请先完成前置任务，或将等待中的任务转为待验收。'
    return
  }
  patch(t,{ completed: !t.done, doing:false, stage:'ready', deferred:'', expected:'', followUp:'' })
}
function quick(title, clear) {
  try {
    let next = addTasks(state.value,{title,listId:state.value.lists[0].id,parentId:null,priority:0,dueDate:null})
    if (view.value==='today') next = editTask(next, next.tasks.at(-1).id, {today:today.value})
    change(next,next.tasks.at(-1).id)
    if (!error.value) clear()
  } catch (e) { error.value = e.message }
}
let timer
onMounted(() => { timer = setInterval(() => { now.value = new Date() }, 60000) })
onUnmounted(() => clearInterval(timer))
const current = computed(() => state.value.lists.find(l => l.id === listId.value))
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

watch(() => !!editor.value || dirty.value, value => emit('editing', value))
watch(state, () => {
  if (taskId.value && !page.value) backToSource(true)
  else if (listId.value && !current.value) navigate('tree', null, true)
})
watch(() => props.writable, enabled => { if (!enabled) cancel() })

watch(conflict, active => {
  if (active && editor.value) error.value = '其他入口已修改任务。请先复制草稿，取消编辑后加载远端版本。'
})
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
  if (!editor.value) {
    if (!page.value) {
      from.value = view.value === 'list' ? 'tree' : view.value
      fromList.value = current.value?.id ?? null
      returnScroll = window.scrollY
    }
    navigate('task', id)
    nextTick(() => window.scrollTo(0, 0))
  }
}

function drag(event, task) {
  if (!writable.value || editor.value || flat.value) return event.preventDefault()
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
  if (!id || !writable.value || editor.value) return
  try {
    change(moveTask(state.value, id, parentId), id)
  } catch (err) {
    error.value = err.message
  }
}

function start(action, id = null, slot = null) {
  if (!writable.value || editor.value) return
  undo.value = null
  error.value = ''
  const filter = view.value === 'board' && state.value.lists.find(l => l.id === boardList.value)
  editor.value = { action, id, slot, today: view.value === 'today' ? today.value : null, listId: current.value?.id ?? filter?.id ?? state.value.lists[0].id }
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

function applyEdit(focus) {
  const addedList = editor.value?.action === 'list'
  const deleted = taskId.value && !page.value && undo.value?.tasks.some(t => t.id === taskId.value)
  cancel()
  if (deleted) {
    const previous = undo.value
    backToSource(true)
    undo.value = previous
  } else if (page.value) undo.value = null
  highlight.value = focus
  if (addedList) show('tree', state.value.lists.at(-1).id)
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
  change(editTask(state.value, t.id, { priority: value === 'inherit' ? value : Number(value) }))
}

function dateLabel(date) {
  if (date === today.value) return '今天'
  if (date === calendarDay(1)) return '明天'
  return date.slice(0,4) === today.value.slice(0,4) ? date.slice(5).replace('-', '/') : date
}

function pathLabel(t) {
  const list = state.value.lists.find(l => l.id === t.listId)
  return [list.name, ...t.path.map(id => tree.value.nodes.get(id).title)].join(' › ')
}
</script>

<template>
  <div class="todo" lang="zh-CN" data-studio-skin="custom">
    <header v-if="preview" class="preview-bar">
      <span class="wordmark"><img src="./malt-wordmark.svg" alt="MALT" /></span>
      <span>/</span> Buckets <span>/</span> <strong>{{ name }}</strong>
      <small>本地预览</small>
    </header>
    <main>
      <div class="app-heading">
        <span class="logo"><TodoIcon name="todo" :size="21" /></span>
        <div><h1>{{ name }}</h1><small>Todo</small></div>
        <span class="sync" role="status">{{ failure ? '未保存' : dirty ? '正在保存…' : status || (!writable ? '只读' : '') }}</span>
      </div>
      <div class="workspace">
        <nav aria-label="待办视图">
          <button v-for="(label,key) in tabs" :key="key" :disabled="!!editor" :aria-pressed="view===key" @click="show(key)">
            <TodoIcon :name="key==='tree'?'tasks':key" />{{ label }}
            <small v-if="key==='waiting' && day.waiting.length">{{ day.waiting.length }}</small>
            <small v-if="key==='board' && view!=='board' && doingCount">{{ doingCount }}</small>
            <small v-if="key==='today'">{{ day.today.filter(t=>!t.done).length }}</small>
            <small v-if="key==='next'">{{ tree.next.length }}</small>
          </button>
          <h3>我的清单</h3>
          <button v-for="list in state.lists" :key="list.id" :disabled="!!editor" :aria-pressed="current?.id === list.id" @click="show('tree', list.id)">
            <TodoIcon name="list" /><span>{{ list.name }}</span>
            <small>{{ tree.next.filter(t => t.listId === list.id).length }}</small>
          </button>
          <button v-if="writable" :disabled="!!editor" @click="start('list')"><TodoIcon name="plus" />新建清单</button>
        </nav>
        <section class="board">
          <div v-if="failure" role="alert">
            {{ failure }}
            <button v-if="!conflict && writable" :disabled="busy" @click="retry">重试保存</button>
            <button :disabled="busy || !!editor" @click="discard">放弃本页修改</button>
          </div>
          <p v-if="error" role="alert">{{ error }}</p>
          <button v-if="page" :disabled="!!editor" @click="backToSource()">← 返回{{ state.lists.find(l => l.id === fromList)?.name || tabs[from] }}</button>
          <TaskPage v-if="page" :key="page.id" :task="page" :tree="tree" :state="state" :editor="editor"
            :writable="writable" @open="openTask" @list="show('tree', $event)"
            @start="start" @cancel="cancel" @save="change" @draft="draft"
            @toggle="finish(page)" @patch="patch(page,$event)" />
          <template v-else>
          <div class="board-heading">
            <div>
              <h2>{{ current?.name || tabs[view] }}</h2>
              <select v-if="view==='board'" class="board-filter" v-model="boardList" aria-label="筛选清单">
                <option value="">全部清单</option>
                <option v-for="list in state.lists" :value="list.id" :key="list.id">{{ list.name }}</option>
              </select>
              <small v-else-if="planner">{{ today }}　{{ clock(now.getHours()*60+now.getMinutes()) }}</small>
              <small v-else>{{ flat ? '先按优先级，再按截止日期' : (leaves.length - remaining) + ' / ' + leaves.length + ' 项完成' }}</small>
            </div>
            <div v-if="writable" class="actions">
              <button class="primary" :disabled="!!editor" @click="start('add')"><TodoIcon name="plus" />新任务</button>
            </div>
          </div>
          <div v-if="writable && !editor && !dragging && undoNotice" class="undo-notice" role="status">
            <span>{{ undoNotice }}</span>
            <button @click="undo && change(undo, null, true)">{{ undo.tasks.length > state.tasks.length ? '恢复删除' : '撤销' }}</button>
            <button aria-label="关闭操作提示" @click="undo = null">×</button>
          </div>
          <template v-if="planner">
            <dialog v-if="editor" ref="dialog" @cancel.prevent="cancel">
              <p v-if="error" role="alert">{{ error }}</p>
              <TaskEditor v-if="editor.action !== 'list'" :editor="editor" :tree="tree" :state="state" @save="change" @cancel="cancel" />
              <div v-else class="editor">
                <input ref="listField" aria-label="清单名称" v-model="listName" placeholder="清单名称" maxlength="40" @keydown.enter.prevent="!$event.isComposing && listName.trim() && change(addList(state,listName))">
                <div class="actions"><button type="button" @click="cancel">取消</button><button class="primary" :disabled="!listName.trim()" @click="change(addList(state,listName))">创建清单</button></div>
              </div>
            </dialog>
            <CalendarBoard v-if="view==='calendar'" :tree="tree" :now="now" :writable="writable"
              @patch="patch" @open="openTask" @create="start('add',null,$event)" @edit="start('edit',$event)" />
            <TaskBoard v-else-if="view==='board'" :tree="tree" :today="today" :filter="boardList"
              :writable="writable" @open="openTask" @move="moveOnBoard" @waiting="show('waiting')" />
            <TaskGraph v-else-if="view==='graph'" :tree="tree" :writable="writable"
              @open="openTask" @edit="start('edit',$event)" @split="start('split',$event)" />
            <DayView v-else :view="view" :tree="tree" :model="day" :now="now" :writable="writable" :energy="energy"
              @open="openTask" @edit="start('edit',$event)" @patch="patch" @show="show" @quick="quick" @finish="finish" />
          </template>
          <template v-else>
          <div v-if="treeHint" class="undo-notice tree-hint" role="status">
            <span>拖到其他任务上可设为子任务</span>
            <button aria-label="关闭拖动提示" @click="treeHint=false">×</button>
          </div>
          <div v-if="dragging && writable && !flat && !editor" class="drop-root" :class="{ target: dropTarget === 'root' }"
            @dragover="over($event, 'root')" @drop.prevent="drop(null)">拖到这里移至清单顶层</div>
          <div v-if="editor?.action === 'list'" class="editor" @keydown.esc="cancel">
            <input ref="listField" v-model="listName" placeholder="清单名称" aria-label="清单名称" maxlength="40"
              @keydown.enter.prevent="!$event.isComposing && change(addList(state, listName))" />
            <div class="actions">
              <button @click="cancel">取消</button>
              <button class="primary" :disabled="!listName.trim()" @click="change(addList(state, listName))">创建清单</button>
            </div>
          </div>
          <TaskEditor v-else-if="editor && !editor.id" :editor="editor" :tree="tree" :state="state" @save="change" @cancel="cancel" />
          <ul>
            <li v-for="t in rows" :key="t.id" :style="{ '--level': flat ? 0 : t.path.length }"
              :class="{ selected: highlight === t.id, nested: !flat && t.path.length, branch: t.children.length }">
              <div class="task" :class="{ clickable: !editor, target: dropTarget === t.id, moving: dragging === t.id }"
                @click="openBackground($event, openTask, t.id)"
                :draggable="writable && !editor && !flat" @dragstart="drag($event, t)" @dragend="endDrag"
                @dragover="over($event, t.id)" @dragleave="!$event.currentTarget.contains($event.relatedTarget) && (dropTarget = null)"
                @drop.prevent="drop(t.id)">
                <span v-if="writable && !flat" class="grip" title="拖到另一项任务下成为子任务"><TodoIcon name="grip" :size="16" /></span>
                <button v-if="t.children.length" class="fold" :aria-label="(collapsed.has(t.id) ? '展开' : '折叠') + t.title"
                  :aria-expanded="!collapsed.has(t.id)" :disabled="!!editor" @click="toggle(t.id)">
                  <TodoIcon name="down" :size="16" />
                </button>
                <label v-else class="check">
                  <input type="checkbox" :checked="t.done" :aria-label="(t.done ? '重新打开' : '完成') + t.title"
                    :disabled="!writable || !!editor || (!t.done && (!!t.blockers.length || t.stage==='waiting'))" @change="finish(t)" />
                </label>
                <div class="body">
                  <div class="line">
                    <button class="title" :class="{ done: t.done }" :disabled="!!editor" @click="openTask(t.id)">{{ t.title }}</button>
                    <small v-if="t.inProgress" class="doing-label">进行中</small>
                    <span v-if="t.children.length" class="progress">
                      <span><i :style="{ width: t.finished / t.total * 100 + '%' }"></i></span>{{ t.finished }}/{{ t.total }}
                    </span>
                    <span class="urgent" v-if="collapsed.has(t.id) && t.urgent && t.children.length">含 {{ t.urgent }} 项 P1</span>
                  </div>
                  <span class="note" v-if="!t.done && (t.blockers.length || t.stage==='waiting' || t.stage==='review')">
                    {{ t.blockers.length ? '等待前置任务 · '+tree.nodes.get(t.blockers[0]).title : t.stage==='review' ? '待验收' : '等待 '+(t.waitingFor || '结果')+' '+checkAt(t).replace('T',' ') }}
                  </span>
                  <span class="note" v-if="t.description">{{ summary(t.description) }}</span>
                  <button v-if="flat" class="path" :disabled="!!editor" @click="locate(t)">{{ pathLabel(t) }} ↗</button>
                </div>
                <time v-if="t.dueDate" :datetime="t.dueDate" :class="{ urgent: !t.done && t.dueDate <= today }">
                  {{ !t.done && t.dueDate < today ? '逾期 ' : '' }}{{ dateLabel(t.dueDate) }}
                </time>
                <label class="priority" :class="'p' + t.effective">
                  <span>{{ (t.priority === 'inherit' ? '↳ ' : '') + (t.effective ? 'P' + t.effective : '未设') }}</span>
                  <select :value="String(t.priority)" :disabled="!writable || !!editor" :aria-label="t.title + '优先级'" @change="setPriority(t, $event)">
                    <option v-if="t.parentId" value="inherit">跟随上级 · {{ priorities[tree.nodes.get(t.parentId).effective] }}</option>
                    <option v-for="p in [1,2,3,0]" :key="p" :value="String(p)">{{ priorities[p] }}</option>
                  </select>
                </label>
                <button v-if="writable && t.path.length + 1 < maxDepth" class="split" :disabled="!!editor"
                  :aria-label="'拆分' + t.title" @click="start('split', t.id)"><TodoIcon name="plus" :size="15" /><span>拆分</span></button>
                <small v-else-if="writable" class="limit">5 层</small>
              </div>
              <TaskEditor v-if="editor?.action === 'split' && editor.id === t.id" :editor="editor" :tree="tree" :state="state" @save="change" @cancel="cancel" />
            </li>
          </ul>
          <p v-if="!rows.length && !editor" class="empty">{{ flat ? '没有未完成的任务' : '清单是空的，添加第一项任务吧。' }}</p>
          </template>
          </template>
        </section>
      </div>
    </main>
  </div>
</template>
