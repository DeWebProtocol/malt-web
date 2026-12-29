<script setup>
import { computed, ref, watch } from 'vue'
import { destinations, everyday, inboxOf } from './daily.mjs'
import DestinationFields from './DestinationFields.vue'
import TodoIcon from './TodoIcon.vue'
import TimeRange from './TimeRange.vue'
import { timeRange } from './schedule.mjs'

const props = defineProps({ state:Object, tree:Object, view:String, day:String })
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
const types = { inbox:'随手记', simple:'普通事项', project:'项目任务' }
function reset() {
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
      <input v-model="title" :maxlength="habit?50:140" aria-label="快速添加" @keydown.enter.prevent="!$event.isComposing && submit()"
        :placeholder="habit ? '想养成什么习惯？' : kind==='inbox' ? '先记下来，稍后分类' : '记下一件事，按回车保存'">
      <button @click="submit" :disabled="!title.trim()">{{ habit?'设置重复 ›':'添加 ↵' }}</button>
    </div>
    <div class="capture-options">
      <div class="capture-types" role="group" aria-label="记录类型">
        <button v-for="(label,key) in types" :key="key" :aria-pressed="kind===key" @click="kind=key">{{ label }}</button>
      </div>
      <small v-if="kind==='inbox'">存入收集箱</small>
      <select v-else-if="kind==='simple'" aria-label="重复频率" v-model="goal">
        <option :value="0">一次性</option>
        <option :value="1">定时习惯</option>
      </select>
      <template v-if="kind!=='inbox' && !habit">
        <DestinationFields v-if="kind==='project'" compact projects-only v-model:list="list" v-model:parent="parent" v-model:name="name" :state="state" :tree="tree" />
        <button class="date-shortcut" :aria-pressed="date===day" @click="date=date===day?'':day">今日</button>
        <input type="date" aria-label="执行日期" v-model="date">
        <TimeRange v-if="date" optional v-model:start="start" v-model:end="end" />
      </template>
    </div>
    <small v-if="error" role="alert">{{ error }}</small>
  </div>
</template>

<style>
.capture-types { display:flex; flex-wrap:wrap; gap:2px; margin-right:6px }
.capture-options button,.capture-options input[type=date] { min-height:29px; border:0; color:var(--muted); font-size:12px; padding:4px 7px; border-radius:6px; background:transparent }
.capture-options button[aria-pressed=true],.capture-options input[type=date] { color:var(--green); background:#e7f1e8 }
.capture-options label { align-items:center; gap:4px }
.capture-options input[type=time] { font-size:12px; border:0; color:var(--green); background:#eff4ee; padding:4px; border-radius:6px }
</style>
