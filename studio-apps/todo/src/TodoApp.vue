<script setup>
import { computed, nextTick, onMounted, onUnmounted, ref, watch } from 'vue'
import { provideTaskText, useTaskDate, listName as displayList } from './task-text.mjs'
import AgentReview from './AgentReview.vue'
import CaptureBar from './CaptureBar.vue'
import CommandBox from './CommandBox.vue'
import HabitView from './HabitView.vue'
import HabitEditor from './HabitEditor.vue'
import { navigation, dateHeading } from './navigation.mjs'
import { createReminders } from './reminders.mjs'
import { habitEvents } from './schedule.mjs'
import { execution } from './execution.mjs'
import TodayTicket from './TodayTicket.vue'
import TicketPicker from './TicketPicker.vue'
import { reconcileTicket, toggleFocus } from './ticket.mjs'
import { recordTickets, settleTickets } from './history.mjs'
import ReviewView from './ReviewView.vue'
import InboxView from './InboxView.vue'
import { capture, classify, destinations, everyday, inboxOf, inboxItems, recordCompletions, toggleHabit, workViews } from './daily.mjs'
import DayView from './DayView.vue'
import CalendarBoard from './CalendarBoard.vue'
import TaskGraph from './TaskGraph.vue'
import TaskBoard from './TaskBoard.vue'
import ProjectSwitch from './ProjectSwitch.vue'
import { ordinary, projectOptions, projectScope } from './projects.mjs'
import { applyBoardMove, boardTasks, columns, planBoardMove } from './board.mjs'
import { project, clock, checkAt, dayKey, dateLabel } from './planner.mjs'
import TaskPage from './TaskPage.vue'
import { usePages } from './routes.mjs'
import { summary } from './markdown.mjs'
import TaskEditor from './TaskEditor.vue'
import TodoIcon from './TodoIcon.vue'
import { addList, buildTree, editTask, moveTask, maxDepth, priorities } from './model.mjs'
import { useTodoEdits } from './edits.mjs'
import { commandKey, openBackground, dialogBackdrop } from './interactions.mjs'
import './todo.css'
import './day.css'

const props = defineProps({
  root: String, baseId: String, locale: String, notify: Function,
  foregroundNotifications: Boolean,
  treeHintSeen: Boolean,
  state: { type: Object, required: true }, writable: Boolean, busy: Boolean,
  name: String, status: String, preview: Boolean, save: { type: Function, required: true }
})
const emit = defineEmits(['editing','treeHint'])
const editor = ref(null)
const { listId, taskId, flat, navigate, view, source, returning, backToSource } = usePages(
  editor, () => { error.value = '请先保存或取消编辑。' }, rememberView, restoreView)
const { state, change:commit, maintain, undo, error, dirty, failure, conflict, retry, discard } = useTodoEdits(props, applyEdit, cancel, () => !!editor.value)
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
const inbox = computed(() => inboxOf(state.value))
const work = computed(() => workViews(tree.value,inbox.value.id))
const day = computed(() => project(work.value.actions, now.value, energy.value, work.value.simple))
const today = computed(() => day.value.day)
const groups = computed(() => execution(day.value,state.value.habits,now.value))
const backdrop = dialogBackdrop()
const text = computed(() => navigation(props.locale))
const tr = provideTaskText(() => text.value.lang)
const format = useTaskDate(() => text.value.lang)
const listLabel = list => displayList(list,tr)
const alerts = ref(true)
const allowed = computed(() => !props.preview && props.foregroundNotifications && !!props.notify)
const enabled = computed(() => allowed.value && alerts.value)
const checkReminders = createReminders(message => props.notify(message))
const missed = ref(false)
watch([now, enabled], async ([instant, active], _, cleanup) => {
  let current = true
  cleanup(() => { current = false })
  if (!active || document.visibilityState !== 'visible' || !document.hasFocus()) {
    missed.value = false
    return
  }
  const result = await checkReminders({
    now: instant, locale: props.locale, enabled: active, foreground: true,
    events: [...day.value.events, ...habitEvents(state.value.habits, today.value)]
  })
  if (current && result !== undefined) missed.value = !result
})
const projects = computed(() => destinations(state.value).slice(1))
const pending = computed(() => inboxItems(tree.value,inbox.value.id))
const colors = ['#46866d','#6381b4','#c08036','#8b749e','#ae6353','#52838b']
const overview = computed(() => view.value==='today')
const dayText = computed(() => dateHeading(now.value, text.value.lang))
function change(next, focus, isUndo = false, end = false) {
  try {
    const instant = new Date()
    const date = dayKey(instant)
    if (date !== today.value) {
      now.value = instant
      undo.value = null
      if (isUndo) return
    }
    if (isUndo) return commit(settleTickets(next,date),focus,true)
    const updated = reconcileTicket(recordCompletions(state.value,next,date),instant)
    return commit(recordTickets(state.value,updated,date,end),focus)
  } catch (err) {
    error.value = err.message
  }
}
function habitEdit(id, draft, clear) {
  if (!writable.value) return show('habits')
  start('habit',id,null,{draft,clear})
}
function saveHabit(item) {
  const clear = editor.value?.clear
  const habits = state.value.habits
  const next = editor.value.id ? habits.map(h => h.id===item.id ? item : h) : [...habits,item]
  change({ ...state.value, habits:next })
  if (!error.value) clear?.()
}
function tickHabit(id,date) {
  if (writable.value && !editor.value) change(toggleHabit(state.value,id,date,today.value))
}
const inboxActions = {
  open:openTask,
  organize:(id,p)=>start('edit',id,null,{organize:p==='new'?'':p}),
  file:fileTask
}
function fileTask(t, project, date) {
  try { change(classify(state.value,t,project,date),t.id) }
  catch (err) { error.value = err.message }
}
const planner = computed(() => ['today','board','calendar','graph','inbox','habits','review'].includes(view.value))
const ticketDialog = ref()
const ticketOpen = ref(false)
const timing = computed(() => state.value.tasks.some(t => t.ticketFocus?.day===today.value && t.ticketFocus.start))
const ticketProps = computed(() => ({
  state:state.value, tree:tree.value, model:day.value, now:now.value,
  pending:pending.value.length, writable:writable.value && !editor.value
}))
function closeTicket() {
  ticketDialog.value?.close()
  ticketOpen.value = false
}
async function openTicket() {
  ticketOpen.value = true
  await nextTick()
  ticketDialog.value?.showModal()
}
watch([view,listId,taskId],closeTicket)
const ticketActions = {
  end(running) {
    if (writable.value) change(running ? toggleFocus(state.value,running,new Date()) : state.value,null,false,true)
    closeTicket()
    show('review')
  },
  show(mode) { closeTicket(); show(mode) },
  open(id) { closeTicket(); openTask(id) },
  pick(mode) { start('ticket',mode) },
  finish,
  remove(t) { patch(t,{today:''}) },
  focus(t) { change(toggleFocus(state.value,t,new Date())) }
}
const visual = computed(() => view.value==='board' || view.value==='graph')
const root = ref('')
const options = computed(() => projectOptions(work.value.projects.roots,state.value.lists.map(l=>({ ...l, name:listLabel(l) }))))
const hasSimple = computed(() => work.value.board.roots.some(t=>work.value.simple.includes(t)))
const scoped = computed(() => projectScope(work.value,root.value))
function validRoot(id) {
  return (id===ordinary ? hasSimple.value : options.value.some(o=>o.id===id)) ? id : ''
}
const expanded = ref(new Set())
const calendarStart = ref(today.value)
const calendarPeriod = ref('day')
const board = ref()
const fromList = computed(() => source.value.view === 'list' ? source.value.id : null)
const from = computed(() => source.value.view === 'list' ? 'tree' : source.value.view)
const returnLabel = computed(() => {
  const list = state.value.lists.find(l => l.id === fromList.value)
  return list ? listLabel(list) : text.value.labels[from.value]
})
const activeView = computed(() => {
  const key = taskId.value ? source.value.view : view.value
  return key==='graph' ? 'board' : key==='next' ? 'tree' : key
})
function rememberView() {
  const pane = board.value?.querySelector('.graph,.time-scroll')
  return {
    top:window.scrollY, left:pane?.scrollLeft, innerTop:pane?.scrollTop,
    filter:root.value, expanded:[...expanded.value], collapsed:[...collapsed.value],
    date:calendarStart.value, period:calendarPeriod.value
  }
}
function restoreView(position) {
  if (position) {
    if (visual.value) {
      root.value = validRoot(position.filter)
      expanded.value = new Set(position.expanded)
    }
    if (view.value === 'list' || view.value === 'tree') collapsed.value = new Set(position.collapsed)
    if (view.value === 'calendar') {
      calendarStart.value = position.date
      calendarPeriod.value = position.period
    }
  }
  nextTick(() => {
    window.scrollTo(0, position?.top ?? 0)
    if (position?.innerTop != null) {
      board.value?.querySelector('.graph,.time-scroll')?.scrollTo(position.left, position.innerTop)
    }
  })
}
const doingCount = computed(() => boardTasks(work.value.board).doing.length)
watch(state, () => { root.value = validRoot(root.value) })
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
    groupNotice.value = () => tr('已移至{n}',tr(name)) + (plan.skipped ? ' · ' + tr('跳过 {n} 项',plan.skipped) : '') + ' · ' + task.title
  }
}
watch(undo, () => { groupNotice.value = '' }, { flush: 'sync' })
const undoNotice = computed(() => {
  if (!undo.value) return ''
  if (groupNotice.value) return groupNotice.value()
  const before = undo.value.tasks
  const after = state.value.tasks
  if (before.length > after.length) {
    const deleted = before.filter(t => !tree.value.nodes.has(t.id))
    const root = deleted.find(t => !t.parentId || tree.value.nodes.has(t.parentId))
    return tr('已删除「{n}」',root.title) + (deleted.length > 1 ? ' · ' + tr('同时删除 {n} 个子任务。',deleted.length-1) : '')
  }
  if (after.length > before.length) {
    const t = after.find(t => !before.some(old => old.id===t.id))
    const location = tree.value.nodes.get(t.parentId)?.title ?? listLabel(state.value.lists.find(l=>l.id===t.listId))
    return tr('已添加 {n} 项至「{target}」',{ n:after.length-before.length, target:location }) + (t.today===today.value ? ' · '+text.value.tabs.today : '')
  }
  if (JSON.stringify(state.value.habits) !== JSON.stringify(undo.value.habits)) {
    const diff = state.value.habits.length - undo.value.habits.length
    return diff > 0 ? tr('已添加习惯「{n}」',state.value.habits.at(-1).name) : diff < 0 ? tr('已删除习惯和打卡记录') : tr('已更新习惯')
  }
  const moved = after.find(t => before.some(b => b.id === t.id && b.listId !== t.listId))
  if (moved) return tr('已移至「{n}」',listLabel(state.value.lists.find(l=>l.id===moved.listId)))
  if (state.value.lists.length > undo.value.lists.length) return tr('已新建项目「{n}」',state.value.lists.at(-1).name)
  const previous = new Map(before.map(t => [t.id,t]))
  const changed = after.find(t => JSON.stringify(t) !== JSON.stringify(previous.get(t.id)))
  return changed ? tr('已更新「{n}」',changed.title) : ''
})
let undoTimer
watch(undo, previous => {
  clearTimeout(undoTimer)
  if (previous) undoTimer = setTimeout(() => { undo.value = null }, 12000)
})
onUnmounted(() => clearTimeout(undoTimer))
// Only a freshly deleted detail can carry its restore action back to the list.
watch([view,listId,taskId], () => {
  if (!returning.value || !undo.value || undo.value.tasks.length <= state.value.tasks.length) undo.value = null
}, { flush: 'sync' })
function draft(active) {
  if (active) editor.value = { action: 'draft', id: taskId.value }
  else cancel()
}
// Admission is not confirmation. Return only after the SDK has supplied
// the matching snapshot, and only if this same detail is still open.
const returnAfterSave = ref(null)
watch([taskId, editor], () => { returnAfterSave.value = null }, { flush:'sync' })
watch([returnAfterSave, dirty, failure, conflict], ([id, pending, failed, stale]) => {
  if (id && taskId.value === id && !pending && !failed && !stale && !editor.value) {
    returnAfterSave.value = null
    backToSource()
  }
})
watch(editor, async value => {
  if (value && !['ticket','quick'].includes(value.action) && planner.value) {
    await nextTick()
    dialog.value?.showModal()
  }
})
function patch(t, fields) {
  if (editor.value || !writable.value) return
  try {
    const single = t.listId===inbox.value.id && !t.parentId && !t.children.length
    const base = single ? classify(state.value,t,everyday) : state.value
    change(editTask(base,t.id,fields))
  } catch (err) { error.value = err.message }
}
function finish(t) {
  if (!t.done && (t.blockers.length || t.stage === 'waiting')) {
    error.value = '请先完成前置任务，或将等待中的任务转为待验收。'
    return
  }
  patch(t,{ completed: !t.done, doing:false, stage:'ready', deferred:'', expected:'', followUp:'' })
}
function splitToday(t) {
  start('split',t.id,null,{ promote:work.value.simple.includes(t), projects:projects.value })
}
async function begin(t) {
  if (!writable.value || editor.value || t.blockers.length) return
  if (!t.inProgress) {
    patch(t,{doing:true,deferred:'',...(work.value.simple.includes(t) ? {onBoard:true} : {})})
    if (error.value || !tree.value.nodes.get(t.id)?.inProgress) return
  }
  if (!scoped.value.leaves.some(item=>item.id===t.id)) root.value = ''
  expanded.value = new Set([...expanded.value,...t.path])
  show('board')
  await nextTick()
  const row = board.value?.querySelector('[data-work="'+t.id+'"]')
  row?.scrollIntoView({ block:'center',inline:'center' })
  row?.classList.add('work-started')
  if (row) setTimeout(()=>row.classList.remove('work-started'),2600)
}
function showCommands(event) {
  if (!commandKey(event) || !writable.value || editor.value || dragging.value || document.querySelector('dialog[open]')) return
  event.preventDefault()
  start('quick')
}
function quick(draft, clear) {
  const global = editor.value?.action==='quick'
  if (!writable.value || (editor.value && !global)) return
  try {
    if (draft.habit) return habitEdit(null,draft.title,clear)
    const next = capture(state.value,draft)
    // A global capture must not navigate out of the current project or detail.
    change(next,global ? null : next.tasks.at(-1).id)
    if (!error.value) clear?.()
  } catch (e) { error.value = e.message }
}
let timer
// One local pass per new date or verified snapshot. Wait for writes and
// editors to settle. No per-day SDK requests and no timer while closed.
watch([today, () => props.state, () => props.busy, writable, dirty, editor], () => {
  maintain(value => settleTickets(value,dayKey(new Date())))
}, { immediate:true, flush:'post' })
function refreshClock() {
  clearTimeout(timer)
  const previous = today.value
  now.value = new Date()
  if (previous !== today.value) undo.value = null
  timer = setTimeout(refreshClock,60000 - (+now.value % 60000))
}
onMounted(() => {
  refreshClock()
  document.addEventListener('visibilitychange',refreshClock)
  window.addEventListener('keydown',showCommands)
  window.addEventListener('pageshow',refreshClock)
  window.addEventListener('focus',refreshClock)
})
onUnmounted(() => {
  clearTimeout(timer)
  document.removeEventListener('visibilitychange',refreshClock)
  window.removeEventListener('keydown',showCommands)
  window.removeEventListener('pageshow',refreshClock)
  window.removeEventListener('focus',refreshClock)
})
const current = computed(() => state.value.lists.find(l => l.id === listId.value))
const leaves = computed(() => work.value.projects.leaves.filter(t => !current.value || t.listId === current.value.id))
const remaining = computed(() => leaves.value.filter(t => !t.done).length)
const rows = computed(() => {
  if (flat.value) return work.value.projects.next
  const nodes = []
  function visit(t) {
    nodes.push(t)
    if (!collapsed.value.has(t.id)) t.children.forEach(visit)
  }
  for (const t of work.value.projects.roots) if (!current.value || t.listId === current.value.id) visit(t)
  return nodes
})

watch(() => !!editor.value || dirty.value, value => emit('editing', value))
watch([state,taskId,listId], () => {
  if (taskId.value && !page.value && !returning.value) navigate(source.value.view, source.value.id, true)
  else if (listId.value && !current.value) navigate('tree', null, true)
}, { immediate:true })
watch(() => props.writable, enabled => { if (!enabled) cancel() })

const saveMessage = computed(() => {
  if (!conflict.value) return tr(failure.value)
  return editor.value
    ? tr('版本已变化。请先复制草稿，再取消编辑并放弃本页修改。')
    : tr('版本已变化。请先复制要保留的内容，再放弃本页修改。')
})
function cancel() {
  returnAfterSave.value = null
  error.value = ''
  editor.value = null
  listName.value = ''
}

function show(mode, id = null) {
  cancel()
  if (id === inbox.value.id) navigate('inbox')
  else if (id === everyday) navigate('today')
  else navigate(id ? 'list' : mode, id)
  highlight.value = null
}

function openTask(id) {
  if (!editor.value && tree.value.nodes.has(id)) navigate('task', id)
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

function start(action, id = null, slot = null, options = {}) {
  if (!writable.value || editor.value) return
  undo.value = null
  error.value = ''
  const filter = visual.value && root.value
  if (action==='add' && filter && filter!==ordinary) {
    action = 'split'
    id = filter
  }
  const projectView = ['tree','list','board','graph','next'].includes(view.value) && filter!==ordinary
  const destination = projectView ? '' : view.value==='inbox' ? inbox.value.id : everyday
  const follow = action==='split' && ['waiting','review'].includes(tree.value.nodes.get(id)?.stage)
  editor.value = { action, id, slot, follow, ...options, today: view.value === 'today' ? today.value : null,
    listId: current.value?.id ?? destination, projectView, onBoard:filter===ordinary }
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
  const ticketEdit = editor.value?.action === 'ticket'
  const addedList = editor.value?.action === 'list'
  const savedDetail = editor.value?.action === 'draft' && focus === taskId.value
  const deleted = taskId.value && !page.value && undo.value?.tasks.some(t => t.id === taskId.value)
  cancel()
  if (deleted) {
    const previous = undo.value
    backToSource()
    undo.value = previous
  } else if (page.value) {
    undo.value = null
    if (savedDetail) returnAfterSave.value = focus
  }
  highlight.value = focus
  if (ticketEdit && undo.value) groupNotice.value = () => tr('今日小票已更新')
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

function pathLabel(t) {
  const list = state.value.lists.find(l => l.id === t.listId)
  return [listLabel(list), ...t.path.map(id => tree.value.nodes.get(id).title)].join(' › ')
}
</script>

<template>
  <div class="todo" :lang="text.lang" data-studio-skin="custom" @pointerdown.capture="backdrop"
    @click.capture="backdrop" @touchend.capture="backdrop">
    <CommandBox v-if="editor?.action==='quick'" :tree="tree" :state="state" :options="options" :day="today"
      :error="tr(error)" @quick="quick" @habit="saveHabit" @cancel="cancel" />
    <header v-if="preview" class="preview-bar">
      <span class="wordmark"><img src="./malt-wordmark.svg" alt="MALT" /></span>
      <span>/</span> {{ tr('存储桶') }} <span>/</span> <strong>{{ name }}</strong>
      <small>{{ tr('本地预览') }}</small>
    </header>
    <main>
      <div class="workspace">
        <nav :aria-label="text.views">
          <div class="app-heading">
            <span class="logo"><TodoIcon name="todo" :size="21" /></span>
            <div><h1>{{ name }}</h1><small>{{ tr('待办清单') }}</small></div>
          </div>
          <template v-for="(label,key) in text.tabs" :key="key">
            <div v-if="key==='tree'" class="project-head"><span>{{ text.projectViews }}</span></div>
            <button :disabled="!!editor" :aria-pressed="activeView===key" @click="show(key)">
              <TodoIcon :name="key==='tree'?'tasks':key" />{{ label }}
              <small v-if="key==='inbox'">{{ pending.length }}</small>
              <small v-if="key==='board' && !visual && doingCount">{{ doingCount }}</small>
              <small v-if="key==='today'">{{ groups.ready.length+groups.later.length+groups.blocked.length }}</small>
            </button>
          </template>
          <div class="project-head">
            <span>{{ text.projects }}</span>
            <button v-if="writable" :disabled="!!editor" :aria-label="text.newProject" :title="text.newProject" @click="start('list')"><TodoIcon name="plus" /></button>
          </div>
          <button v-for="(list,i) in projects" :key="list.id" class="project-link" :disabled="!!editor"
            :aria-pressed="(taskId ? fromList : current?.id) === list.id" @click="show('tree', list.id)">
            <i :style="{background:colors[i%colors.length]}"></i><span>{{ list.name }}</span>
            <small>{{ tree.leaves.filter(t => !t.done && t.listId === list.id).length }}</small>
          </button>
          <AgentReview v-if="props.root && baseId && writable && !editor && !dirty && !busy && !failure"
            :state="state" :locale="text.lang" :root="props.root" :base-id="baseId" @open="openTask" />
        </nav>
        <section class="board" ref="board">
          <div class="sync" role="status">{{ failure ? text.failed : dirty ? (returnAfterSave ? text.returning : text.saving) : status || (!writable ? text.readOnly : '') }}</div>
          <p v-if="missed" class="reminder-missed" role="status">
            {{ text.missed }} <button :aria-label="text.dismiss" @click="missed=false">×</button>
          </p>
          <div v-if="failure" role="alert">
            {{ saveMessage }}
            <button v-if="!conflict && writable" :disabled="busy" @click="retry">{{ text.retry }}</button>
            <button :disabled="busy || !!editor" @click="discard">{{ text.discard }}</button>
          </div>
          <p v-if="error" role="alert">{{ tr(error) }}</p>
          <button v-if="page" :disabled="!!editor" @click="backToSource()">← {{ text.back }}{{ returnLabel }}</button>
          <TaskPage v-if="page" :key="page.id" :task="page" :tree="tree" :state="state" :editor="editor"
            :writable="writable" @open="openTask" @list="show('tree', $event)"
            @start="start" @cancel="cancel" @save="change" @draft="draft"
            @toggle="finish(page)" @patch="patch(page,$event)" />
          <template v-else>
          <div class="board-heading">
            <ProjectSwitch v-if="visual" :locale="text.lang" :mode="view" :options="options" :simple="hasSimple" v-model:root="root" @switch="show" />
            <div v-else>
              <h2 :class="{headline:planner}">{{ current ? listLabel(current) : text.labels[view] }}</h2>
              <small v-if="planner">{{ dayText }}　{{ clock(now.getHours()*60+now.getMinutes()) }}</small>
              <small v-else>{{ flat ? text.sort : (leaves.length - remaining) + ' / ' + leaves.length + ' ' + text.completed }}</small>
              <button v-if="view==='tree' || flat" class="tree-filter" :aria-pressed="flat" :disabled="!!editor"
                @click="show(flat?'tree':'next')">{{ text.ready }} · {{ work.projects.next.length }}</button>
            </div>
            <div class="actions">
              <button class="outline ticket-button" :aria-label="text.openTicket" :title="text.ticket" :disabled="!!editor" @click="openTicket">
                <TodoIcon name="ticket" :size="17" /><span>{{ text.ticket }}</span><i v-if="timing" :title="text.running"></i>
              </button>
              <button v-if="writable && view==='habits'" class="primary" :disabled="!!editor" @click="habitEdit(null)"><TodoIcon name="plus" />{{ text.newHabit }}</button>
              <button v-else-if="writable" class="primary" :disabled="!!editor" @click="start('add')"><TodoIcon name="plus" />{{ text.newTask }}</button>
            </div>
          </div>
          <div v-if="view==='calendar'" class="schedule-reminders">
            <label><input type="checkbox" :checked="enabled" :disabled="!allowed"
              @change="alerts = $event.target.checked"> {{ text.remind }}</label>
            <small>{{ preview ? text.preview : allowed ? text.focus : text.permission }}</small>
          </div>
          <div v-if="writable && !editor && !dragging && undoNotice" class="undo-notice" role="status">
            <span>{{ undoNotice }}</span>
            <button v-if="highlight && tree.nodes.has(highlight) && planner" @click="openTask(highlight)">{{ tr('查看') }}</button>
            <button @click="undo && change(undo, null, true)">{{ undo.tasks.length > state.tasks.length ? tr('恢复删除') : tr('撤销') }}</button>
            <button :aria-label="tr('关闭操作提示')" @click="undo = null">×</button>
          </div>
          <dialog v-if="ticketOpen" ref="ticketDialog" class="ticket-modal" :aria-label="text.ticket" @cancel.prevent="closeTicket">
            <button class="close-ticket" :aria-label="text.closeTicket" @click="closeTicket">×</button>
            <p v-if="failure || error" role="alert">{{ tr(failure || error) }}</p>
            <TodayTicket v-bind="ticketProps" v-on="ticketActions" />
          </dialog>
          <TicketPicker v-if="editor?.action==='ticket'" :sorting="editor.id==='order'" :writable="writable" :state="state" :tree="work.actions"
            :day="today" :error="tr(error)" @save="change" @cancel="cancel" />
          <template v-if="planner">
            <dialog v-if="editor && !['ticket','quick'].includes(editor.action)" ref="dialog" @cancel.prevent="cancel">
              <p v-if="error" role="alert">{{ tr(error) }}</p>
              <HabitEditor v-if="editor.action==='habit'" :item="state.habits.find(h=>h.id===editor.id)" :draft="editor.draft" :day="today"
                @save="saveHabit" @cancel="cancel" @remove="change({...state,habits:state.habits.filter(h=>h.id!==editor.id)})" />
              <TaskEditor v-else-if="editor.action !== 'list'" :editor="editor" :tree="tree" :state="state" @save="change" @cancel="cancel" />
              <div v-else class="editor">
                <input ref="listField" :aria-label="tr('项目名称')" v-model="listName" :placeholder="tr('项目名称')" maxlength="40" @keydown.enter.prevent="!$event.isComposing && listName.trim() && change(addList(state,listName))">
                <div class="actions"><button type="button" @click="cancel">{{ tr('取消') }}</button><button class="primary" :disabled="!listName.trim()" @click="change(addList(state,listName))">{{ tr('创建项目') }}</button></div>
              </div>
            </dialog>
            <CaptureBar v-if="writable && view==='inbox'" :tree="tree" :state="state" :options="options" :view="view" :day="today" @quick="quick" />
            <InboxView v-if="view==='inbox'" :items="pending" :projects="projects" :day="today" :writable="writable"
              v-on="inboxActions" />
            <HabitView v-else-if="view==='habits'" :habits="state.habits" :day="today" :writable="writable"
              @edit="habitEdit" @toggle="tickHabit" />
            <ReviewView v-else-if="view==='review'" :state="state" :model="day" :tree="tree" :pending="pending.length" @ticket="openTicket"
              :writable="writable" @patch="patch" @open="openTask" @show="show" />
            <CalendarBoard :locale="text.lang" v-else-if="view==='calendar'" v-model:origin="calendarStart" v-model:period="calendarPeriod" :tree="work.actions" :now="now" :writable="writable"
              :habits="state.habits" @habit="habitEdit" @patch="patch" @open="openTask" @create="start('add',null,$event)" @edit="start('edit',$event)" />
            <TaskBoard v-else-if="view==='board'" v-model:expanded="expanded" :tree="scoped" :today="today"
              :writable="writable" @open="openTask" @move="moveOnBoard" />
            <TaskGraph v-else-if="view==='graph'" :key="root" :tree="scoped" :writable="writable"
              @open="openTask" @edit="start('edit',$event)" @split="splitToday(tree.nodes.get($event))" />
            <div v-else :class="{dashboard:overview}">
              <div>
                <CaptureBar v-if="writable && overview" :tree="tree" :state="state" :options="options" :view="view" :day="today" @quick="quick" />
                <DayView :tree="work.actions" :groups="groups" :model="day" :now="now" :writable="writable" :energy="energy"
                  @energy="energy=$event" @pause="ticketActions.focus" @open="openTask" @split="splitToday" @begin="begin" @patch="patch"
                  @habit="habitEdit" @tick="tickHabit" @finish="finish" />
                <section v-if="overview && pending.length" class="execution" :aria-label="tr('待分配')">
                  <InboxView embedded :items="pending" :projects="projects" :day="today" :writable="writable" v-on="inboxActions" />
                </section>
              </div>
              <aside v-if="overview" class="daily-slip">
                <TodayTicket v-if="!ticketOpen" v-bind="ticketProps" v-on="ticketActions" />
              </aside>
            </div>
          </template>
          <template v-else>
          <div v-if="treeHint" class="undo-notice tree-hint" role="status">
            <span>{{ tr('拖到其他任务上可设为子任务') }}</span>
            <button :aria-label="tr('关闭拖动提示')" @click="treeHint=false">×</button>
          </div>
          <div v-if="dragging && writable && !flat && !editor" class="drop-root" :class="{ target: dropTarget === 'root' }"
            @dragover="over($event, 'root')" @drop.prevent="drop(null)">{{ tr('拖到这里移至项目顶层') }}</div>
          <div v-if="editor?.action === 'list'" class="editor" @keydown.esc="cancel">
            <input ref="listField" v-model="listName" :placeholder="tr('项目名称')" :aria-label="tr('项目名称')" maxlength="40"
              @keydown.enter.prevent="!$event.isComposing && change(addList(state, listName))" />
            <div class="actions">
              <button @click="cancel">{{ tr('取消') }}</button>
              <button class="primary" :disabled="!listName.trim()" @click="change(addList(state, listName))">{{ tr('创建项目') }}</button>
            </div>
          </div>
          <TaskEditor v-else-if="editor?.action==='add'" :editor="editor" :tree="tree" :state="state" @save="change" @cancel="cancel" />
          <ul>
            <li v-for="t in rows" :key="t.id" :style="{ '--level': flat ? 0 : t.path.length }"
              :class="{ selected: highlight === t.id, nested: !flat && t.path.length, branch: t.children.length }">
              <div class="task" :class="{ clickable: !editor, target: dropTarget === t.id, moving: dragging === t.id }"
                @click="openBackground($event, openTask, t.id)"
                :draggable="writable && !editor && !flat" @dragstart="drag($event, t)" @dragend="endDrag"
                @dragover="over($event, t.id)" @dragleave="!$event.currentTarget.contains($event.relatedTarget) && (dropTarget = null)"
                @drop.prevent="drop(t.id)">
                <span v-if="writable && !flat" class="grip" :title="tr('拖到其他任务上可设为子任务')"><TodoIcon name="grip" :size="16" /></span>
                <button v-if="t.children.length" class="fold" :aria-label="(collapsed.has(t.id) ? tr('展开') : tr('折叠')) + ' ' + t.title"
                  :aria-expanded="!collapsed.has(t.id)" :disabled="!!editor" @click="toggle(t.id)">
                  <TodoIcon name="down" :size="16" />
                </button>
                <label v-else class="check">
                  <input type="checkbox" :checked="t.done" :aria-label="(t.done ? tr('重新打开') : tr('完成')) + ' ' + t.title"
                    :disabled="!writable || !!editor || (!t.done && (!!t.blockers.length || t.stage==='waiting'))" @change="finish(t)" />
                </label>
                <div class="body">
                  <div class="line">
                    <button class="title" :class="{ done: t.done }" :disabled="!!editor" @click="openTask(t.id)">{{ t.title }}</button>
                    <small v-if="t.inProgress" class="doing-label">{{ tr('进行中') }}</small>
                    <span v-if="t.children.length" class="progress">
                      <span><i :style="{ width: t.finished / t.total * 100 + '%' }"></i></span>{{ t.finished }}/{{ t.total }}
                    </span>
                    <span class="urgent" v-if="collapsed.has(t.id) && t.urgent && t.children.length">{{ tr('含 {n} 项 P1',t.urgent) }}</span>
                  </div>
                  <span class="note" v-if="!t.done && (t.blockers.length || t.stage==='waiting' || t.stage==='review')">
                    {{ t.blockers.length ? tr('等待前置任务')+' · '+tree.nodes.get(t.blockers[0]).title : t.stage==='review' ? tr('待验收') : tr('等待结果')+' · '+(t.waitingFor || '')+' '+format(checkAt(t)) }}
                  </span>
                  <span class="note" v-if="t.description">{{ summary(t.description) }}</span>
                  <button v-if="flat" class="path" :disabled="!!editor" @click="locate(t)">{{ pathLabel(t) }} ↗</button>
                </div>
                <time v-if="t.dueDate" :datetime="t.dueDate" :class="{ urgent: !t.done && t.dueDate <= today }">
                  {{ !t.done && t.dueDate < today ? tr('逾期')+' ' : '' }}{{ tr(dateLabel(t.dueDate,today,format)) }}
                </time>
                <label class="priority" :class="'p' + t.effective">
                  <span>{{ (t.priority === 'inherit' ? '↳ ' : '') + (t.effective ? 'P' + t.effective : tr('未设')) }}</span>
                  <select :value="String(t.priority)" :disabled="!writable || !!editor" :aria-label="t.title + ' · ' + tr('优先级')" @change="setPriority(t, $event)">
                    <option v-if="t.parentId" value="inherit">{{ tr('跟随上级') }} · {{ tr(priorities[tree.nodes.get(t.parentId).effective]) }}</option>
                    <option v-for="p in [1,2,3,0]" :key="p" :value="String(p)">{{ tr(priorities[p]) }}</option>
                  </select>
                </label>
                <button v-if="writable && t.path.length + 1 < maxDepth" class="split" :disabled="!!editor"
                  :aria-label="tr('拆分') + ' ' + t.title" @click="start('split', t.id)"><TodoIcon name="plus" :size="15" /><span>{{ tr('拆分') }}</span></button>
                <small v-else-if="writable" class="limit">{{ tr('5 层') }}</small>
              </div>
              <TaskEditor v-if="editor?.action === 'split' && editor.id === t.id" :editor="editor" :tree="tree" :state="state" @save="change" @cancel="cancel" />
            </li>
          </ul>
          <p v-if="!rows.length && !editor" class="empty">{{ flat ? tr('暂无可推进的任务') : tr('项目是空的，添加第一项任务吧。') }}</p>
          </template>
          </template>
        </section>
      </div>
    </main>
  </div>
</template>
