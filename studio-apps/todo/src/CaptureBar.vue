<script setup>
import { useTaskText } from './task-text.mjs'
import { computed, nextTick, ref, useId, watch } from 'vue'
import { commands, shortcut } from './projects.mjs'
import { destinations, everyday, inboxOf } from './daily.mjs'
import DestinationFields from './DestinationFields.vue'
import TodoIcon from './TodoIcon.vue'
import DateField from './DateField.vue'
import TimeRange from './TimeRange.vue'
import { timeRange } from './schedule.mjs'

const tr = useTaskText()

const props = defineProps({ state:Object, tree:Object, view:String, day:String, options:Array })
const emit = defineEmits(['quick'])
const title = ref('')
const kind = ref('')
const list = ref('')
const parent = ref(null)
const name = ref('')
const goal = ref(0)
const habit = computed(() => kind.value==='simple' && goal.value>0)
const date = ref('')
const start = ref('')
const end = ref('')
const error = ref('')
const types = { inbox:'收集箱', simple:'普通事项', project:'项目任务' }
const input = ref()
const menuId = useId()
const projectId = useId()
function focusTitle() {
  const field = input.value
  if (!field || picker.value?.open) return
  field.focus({ preventScroll:true })
  field.setSelectionRange(field.value.length,field.value.length)
}
defineExpose({ focusTitle })
const commandIndex = ref(-1)
const timeFields = ref()
const dateField = ref()
const picker = ref()
const search = ref()
const query = ref('')
const cursor = ref(0)
const picked = ref('')
const selected = computed(() => props.options.find(o=>o.id===picked.value && o.available))
const matches = computed(() => {
  const q = query.value.trim().toLowerCase()
  return props.options.filter(o=>o.available && (o.title+' '+o.list).toLowerCase().includes(q))
})
watch(matches,()=>{ cursor.value=0 })
function chooseType(key) {
  if (picked.value) {
    picked.value = ''
    parent.value = null
    list.value = destinations(props.state)[1]?.id ?? ''
  }
  kind.value=key
  error.value=''
}
function openPicker() {
  query.value=''
  cursor.value=0
  picker.value.showModal()
  search.value.focus()
}
function selectProject(option) {
  if (!option) return
  chooseType('project')
  picked.value = parent.value = option.id
  list.value = option.listId
  name.value = ''
  picker.value.close()
  nextTick(focusTitle)
}
function moveCursor(delta) {
  const n = matches.value.length
  if (!n) return
  cursor.value=(cursor.value+delta+n)%n
  nextTick(()=>picker.value?.querySelector('[aria-selected=true]')?.scrollIntoView({block:'nearest'}))
}
function applyCommand(action, text) {
  commandIndex.value = -1
  title.value = text
  input.value.value = text
  error.value = ''
  if (action==='project') return openPicker()
  if (action==='time' || action==='date') {
    if (kind.value==='inbox') chooseType('simple')
    goal.value = 0
    date.value ||= props.day
    nextTick(()=>{
      const field = action==='time' ? timeFields.value : dateField.value
      field?.show()
    })
    return
  }
  chooseType(action==='habit' ? 'simple' : action)
  goal.value = action==='habit' ? 1 : 0
  input.value.focus()
}

function onInput(event) {
  title.value = event.target.value
  commandIndex.value = -1
  if (event.isComposing) return
  const command = shortcut(title.value)
  if (command) return applyCommand(command.kind,command.title)
  // A separate trailing token also works after the task text. Leave URLs alone.
  const suffix = /^(.*\S)\s+\/([a-z]?)$/i.exec(title.value)
  if (suffix?.[2]) {
    const item = commands.find(c=>c.key===suffix[2].toLowerCase())
    if (item) applyCommand(item.kind,suffix[1])
  } else if (title.value==='/' || suffix) commandIndex.value = 0
}
function pickCommand(item) {
  applyCommand(item.kind,title.value.slice(0,-1).trimEnd())
}
function keydown(event) {
  if (event.isComposing || event.keyCode===229) return
  const key = event.key
  if (commandIndex.value>=0) {
    if (!['ArrowUp','ArrowDown','Enter','Escape'].includes(key)) return
    event.preventDefault()
    event.stopPropagation()
    if (key==='Enter') pickCommand(commands[commandIndex.value])
    else if (key==='Escape') {
      commandIndex.value = -1
      title.value = title.value.slice(0,-1).trimEnd()
    }
    else {
      commandIndex.value=(commandIndex.value+(key==='ArrowUp' ? -1 : 1)+commands.length)%commands.length
      nextTick(()=>document.getElementById(menuId+'-'+commandIndex.value)?.scrollIntoView({block:'nearest'}))
    }
  } else if (key==='Enter') {
    event.preventDefault()
    submit()
  }
}
function reset() {
  commandIndex.value = -1
  picked.value = ''
  goal.value = 0
  start.value = end.value = error.value = ''
  kind.value = props.view === 'today' ? 'simple' : 'inbox'
  date.value = props.view === 'today' ? props.day : ''
  list.value = destinations(props.state)[1]?.id ?? ''
  name.value = ''
  parent.value = null
}
watch(() => props.view,reset,{ immediate:true })
watch(date,value=>{ if (!value) start.value = end.value = '' })
watch(() => props.day,(day,old) => { if (date.value===old) date.value=day })
watch(() => props.tree, tree => {
  if (parent.value && tree.nodes.get(parent.value)?.listId !== list.value) parent.value = null
})
function submit() {
  if (!title.value.trim()) return
  if (picked.value && (!selected.value || selected.value.listId!==list.value || picked.value!==parent.value)) {
    error.value='上级任务已变更，请重新选择。'
    return
  }
  const project = kind.value==='project'
  error.value = ''
  let slot
  if (kind.value!=='inbox' && !habit.value && date.value && start.value) {
    try { slot = { id:crypto.randomUUID(), day:date.value, ...timeRange(start.value,end.value) } }
    catch (err) { error.value=err.message; return }
  }
  emit('quick', { title:title.value.trim(), habit:habit.value, slot,
    listId:project ? list.value : kind.value==='simple' ? everyday : inboxOf(props.state).id,
    parentId:project ? parent.value : null, name:name.value, today:kind.value==='inbox' ? '' : date.value }, () => {
    title.value = ''
    reset()
  })
}
</script>

<template>
  <div class="capture">
    <div class="entry-line">
      <TodoIcon name="plus" />
      <input ref="input" :value="title" @input="onInput" @compositionend="onInput" @keydown="keydown" @blur="commandIndex=-1"
        :maxlength="habit?50:140" :aria-label="tr('快速添加')" role="combobox" aria-autocomplete="list"
        :aria-expanded="commandIndex>=0" :aria-controls="commandIndex>=0 ? menuId : undefined"
        :aria-activedescendant="commandIndex>=0 ? menuId+'-'+commandIndex : undefined"
        :placeholder="picked ? tr('输入二级任务，回车添加') : habit ? tr('想养成什么习惯？') : tr('记一件事…')">
      <div v-if="commandIndex>=0" class="command-menu" :id="menuId" role="listbox" :aria-label="tr('快捷命令')">
        <button v-for="(item,i) in commands" :key="item.key" :id="menuId+'-'+i"
          role="option" tabindex="-1" :aria-selected="commandIndex===i" @pointerdown.prevent
          @pointermove="commandIndex=i" @click="pickCommand(item)">
          <TodoIcon :name="item.icon" :size="16" />{{ tr(item.label) }}<kbd>/{{ item.key }}</kbd>
        </button>
      </div>
      <button @click="submit" :disabled="!title.trim() || commandIndex>=0">{{ habit?tr('设置重复 ›'):tr('添加 ↵') }}</button>
    </div>
    <div class="capture-options">
      <div class="capture-types" role="group" :aria-label="tr('记录类型')">
        <button v-for="(label,key) in types" :key="key" :aria-pressed="kind===key" @click="chooseType(key)">{{ tr(label) }}</button>
      </div>
      <select v-if="kind==='simple'" :aria-label="tr('重复频率')" v-model="goal">
        <option :value="0">{{ tr('一次性') }}</option>
        <option :value="1">{{ tr('定时习惯') }}</option>
      </select>
      <template v-if="kind!=='inbox' && !habit">
        <button v-if="picked" class="chosen-root" :title="selected?.title" @click="openPicker">
          <span>{{ selected?.label || tr('重新选择上级') }}</span><TodoIcon name="down" :size="14" />
        </button>
        <DestinationFields v-else-if="kind==='project'" compact projects-only v-model:list="list" v-model:parent="parent" v-model:name="name" :state="state" :tree="tree" />
        <DateField ref="dateField" compact optional :label="tr('执行日期')" :today="day" v-model="date" />
        <TimeRange v-if="date" ref="timeFields" compact optional v-model:start="start" v-model:end="end" />
      </template>
    </div>
    <small v-if="error" role="alert">{{ tr(error) }}</small>
    <dialog ref="picker" class="root-picker" :aria-label="tr('选择一级任务')" @close="focusTitle">
      <div class="editor">
        <div class="between"><strong>{{ tr('添加到一级任务下') }}</strong><button :aria-label="tr('关闭项目选择')" @click="picker.close()">×</button></div>
        <input ref="search" type="text" role="combobox" :aria-label="tr('搜索一级任务')" :placeholder="tr('搜索任务或项目')"
          v-model="query" :aria-controls="projectId" aria-expanded="true"
          :aria-activedescendant="matches.length ? projectId+'-'+cursor : undefined"
          @keydown.down.prevent="moveCursor(1)" @keydown.up.prevent="moveCursor(-1)"
          @keydown.enter.prevent="!$event.isComposing && selectProject(matches[cursor])">
        <div :id="projectId" role="listbox" :aria-label="tr('一级任务')">
          <button v-for="(o,i) in matches" :key="o.id" :id="projectId+'-'+i" role="option"
            :aria-selected="cursor===i" @mousedown.prevent @click="selectProject(o)">
            <span>{{ o.title }}</span><small>{{ o.list }}{{ o.done?' · '+tr('已完成'):'' }}</small>
          </button>
        </div>
        <small v-if="!matches.length">{{ query ? tr('没有匹配的一级任务') : tr('暂无可拆分的一级任务，请先在任务树中新建。') }}</small>
        <small v-else>{{ tr('↑ ↓ 选择　回车确认　Esc 取消') }}</small>
      </div>
    </dialog>
  </div>
</template>

<style>
.capture .entry-line { position:relative }
.command-menu { position:absolute; top:calc(100% + 4px); left:0; width:min(300px,100%); z-index:8; background:white; border:1px solid var(--border); border-radius:12px; padding:6px; box-shadow:0 10px 28px #143a3021; max-height:46dvh; overflow:auto; overscroll-behavior:contain }
.command-menu button { background:transparent; width:100%; justify-content:flex-start; color:var(--ink); min-height:38px; gap:10px; font-size:13px }
.command-menu button[aria-selected=true],.command-menu button[aria-selected=true]:hover:not(:disabled) { background:#e5f2e9; color:var(--green); font-weight:600 }
.command-menu kbd { margin-left:auto; background:white; border:1px solid var(--border); border-radius:5px; padding:2px 6px; color:var(--muted); font:12px Consolas,monospace }
.todo dialog.root-picker { width:min(430px,94vw) }
.root-picker [role=listbox] { overflow:auto; max-height:42dvh }
.root-picker [role=option] { width:100%; justify-content:space-between; text-align:left; overflow-wrap:anywhere }
.root-picker [role=option] small { flex-shrink:0; max-width:40% }
.root-picker [aria-selected=true] { background:#e5f0e7; color:var(--pine); font-weight:600 }
.capture-options .chosen-root { max-width:100%; color:var(--green); background:#e7f1e8 }
.chosen-root span { overflow:hidden; text-overflow:ellipsis; white-space:nowrap }
.capture-types { display:flex; flex-wrap:wrap; gap:2px; margin-right:6px }
.capture-options button { min-height:29px; border:0; color:var(--muted); font-size:12px; padding:4px 7px; border-radius:6px; background:transparent }
.capture-options button[aria-pressed=true] { color:var(--green); background:#e7f1e8 }
.capture-options label { align-items:center; gap:4px }
</style>
