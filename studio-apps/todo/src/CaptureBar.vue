<script setup>
import { computed, nextTick, ref, watch } from 'vue'
import { shortcut } from './projects.mjs'
import { destinations, everyday, inboxOf } from './daily.mjs'
import DestinationFields from './DestinationFields.vue'
import TodoIcon from './TodoIcon.vue'
import TimeRange from './TimeRange.vue'
import { timeRange } from './schedule.mjs'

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
  input.value.focus()
}
function moveCursor(delta) {
  const n = matches.value.length
  if (!n) return
  cursor.value=(cursor.value+delta+n)%n
  nextTick(()=>picker.value?.querySelector('[aria-selected=true]')?.scrollIntoView({block:'nearest'}))
}
function onInput(event) {
  title.value = event.target.value
  if (event.isComposing) return
  const command = shortcut(title.value)
  if (!command) return
  title.value = event.target.value = command.title
  if (command.kind==='project') openPicker()
  else {
    chooseType('simple')
    goal.value=0
  }
}
function reset() {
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
      <input ref="input" :value="title" @input="onInput" :maxlength="habit?50:140" aria-label="快速添加" @keydown.enter.prevent="!$event.isComposing && submit()"
        :placeholder="picked ? '输入二级任务，回车添加' : habit ? '想养成什么习惯？' : '记一件事  ·  /n 普通  /p 项目'">
      <button @click="submit" :disabled="!title.trim()">{{ habit?'设置重复 ›':'添加 ↵' }}</button>
    </div>
    <div class="capture-options">
      <div class="capture-types" role="group" aria-label="记录类型">
        <button v-for="(label,key) in types" :key="key" :aria-pressed="kind===key" @click="chooseType(key)">{{ label }}</button>
      </div>
      <select v-if="kind==='simple'" aria-label="重复频率" v-model="goal">
        <option :value="0">一次性</option>
        <option :value="1">定时习惯</option>
      </select>
      <template v-if="kind!=='inbox' && !habit">
        <button v-if="picked" class="chosen-root" :title="selected?.title" @click="openPicker">
          <span>{{ selected?.label || '重新选择上级' }}</span><TodoIcon name="down" :size="14" />
        </button>
        <DestinationFields v-else-if="kind==='project'" compact projects-only v-model:list="list" v-model:parent="parent" v-model:name="name" :state="state" :tree="tree" />
        <button class="date-shortcut" :aria-pressed="date===day" @click="date=date===day?'':day">今日</button>
        <input type="date" aria-label="执行日期" v-model="date">
        <TimeRange v-if="date" optional v-model:start="start" v-model:end="end" />
      </template>
    </div>
    <small v-if="error" role="alert">{{ error }}</small>
    <dialog ref="picker" class="root-picker" aria-label="选择一级任务">
      <div class="editor">
        <div class="between"><strong>添加到一级任务下</strong><button aria-label="关闭项目选择" @click="picker.close()">×</button></div>
        <input ref="search" type="text" role="combobox" aria-label="搜索一级任务" placeholder="搜索任务或项目"
          v-model="query" aria-controls="project-options" aria-expanded="true"
          :aria-activedescendant="matches.length ? 'project-option-'+cursor : undefined"
          @keydown.down.prevent="moveCursor(1)" @keydown.up.prevent="moveCursor(-1)"
          @keydown.enter.prevent="!$event.isComposing && selectProject(matches[cursor])">
        <div id="project-options" role="listbox" aria-label="一级任务">
          <button v-for="(o,i) in matches" :key="o.id" :id="'project-option-'+i" role="option"
            :aria-selected="cursor===i" @click="selectProject(o)">
            <span>{{ o.title }}</span><small>{{ o.list }}{{ o.done?' · 已完成':'' }}</small>
          </button>
        </div>
        <small v-if="!matches.length">{{ query ? '没有匹配的一级任务' : '暂无可拆分的一级任务，请先在任务树中新建。' }}</small>
        <small v-else>↑ ↓ 选择　回车确认　Esc 取消</small>
      </div>
    </dialog>
  </div>
</template>

<style>
.todo dialog.root-picker { width:min(430px,94vw) }
.root-picker [role=listbox] { overflow:auto; max-height:42dvh }
.root-picker [role=option] { width:100%; justify-content:space-between; text-align:left; overflow-wrap:anywhere }
.root-picker [role=option] small { flex-shrink:0; max-width:40% }
.root-picker [aria-selected=true] { background:#e5f0e7; color:var(--pine); font-weight:600 }
.capture-options .chosen-root { max-width:100%; color:var(--green); background:#e7f1e8 }
.chosen-root span { overflow:hidden; text-overflow:ellipsis; white-space:nowrap }
.capture-types { display:flex; flex-wrap:wrap; gap:2px; margin-right:6px }
.capture-options button,.capture-options input[type=date] { min-height:29px; border:0; color:var(--muted); font-size:12px; padding:4px 7px; border-radius:6px; background:transparent }
.capture-options button[aria-pressed=true],.capture-options input[type=date] { color:var(--green); background:#e7f1e8 }
.capture-options label { align-items:center; gap:4px }
.capture-options input[type=time] { font-size:12px; border:0; color:var(--green); background:#eff4ee; padding:4px; border-radius:6px }
</style>
