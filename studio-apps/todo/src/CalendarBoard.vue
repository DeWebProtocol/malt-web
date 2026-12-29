<script setup>
import { computed, nextTick, onMounted, ref, shallowRef, watch } from 'vue'
import { agenda, layout, clock, dayKey, minute, shift, estimate } from './planner.mjs'
import { endTime, habitEvents, rangeBetween, timeRange } from './schedule.mjs'
import TimeRange from './TimeRange.vue'

const props = defineProps({ tree: Object, now: Date, writable: Boolean, habits:Array })
const emit = defineEmits(['create','edit','open','patch','habit'])
const origin = defineModel('origin', { required:true })
const span = defineModel('span', { required:true })
const days = computed(() => Array.from({length: span.value}, (_,i) => {
  const day = shift(origin.value,i)
  const allDay = props.tree.leaves.filter(t => (t.today===day || t.dueDate===day) && !t.slots?.some(s => s.day===day))
  const events = [...agenda(props.tree,day),...habitEvents(props.habits,day)].sort((a,b)=>a.start-b.start || b.duration-a.duration)
  return { day, allDay, label: '日一二三四五六'[new Date(day+'T12:00').getDay()], events: layout(events, 16) }
}))
const scroll = ref()
const query = ref('')
const pool = computed(() => props.tree.leaves.filter(t => !t.done && t.title.toLowerCase().includes(query.value.toLowerCase())))
const dragged = shallowRef(null)
const hover = ref(null)
const selected = ref('')
const choosing = ref(null)
const range = ref(null)
const picking = ref(false)
const picker = ref()
const start = ref('')
const until = ref('')
const error = ref('')
const choice = ref('')
const px = 2
onMounted(() => { scroll.value.scrollTop = Math.max(0, Math.min(1200, minute(props.now)-75)) * px })
watch(() => props.tree, end)
watch(origin, () => { choosing.value = null })
function point(e,day) {
  const y = e.clientY - e.currentTarget.getBoundingClientRect().top - (dragged.value?.offset || 0)
  const limit = 1440 - (dragged.value?.duration ?? 5)
  const start = Math.max(0, Math.min(limit, Math.round(y / px / 5)*5))
  return { day, start, duration: dragged.value?.duration ?? Math.min(30,1440-start) }
}
function begin(e, task, slot) {
  if (!props.writable) return e.preventDefault()
  e.dataTransfer.setData('text/plain', task.id)
  e.dataTransfer.effectAllowed = 'move'
  const offset = slot ? e.clientY - e.currentTarget.getBoundingClientRect().top : 0
  dragged.value = { task, id: slot?.id, duration: slot?.duration ?? estimate(task), offset }
}
function end() {
  hover.value = dragged.value = null
}
function arrange(task, value, id) {
  const slots = task.slots || []
  const next = id ? slots.map(s => s.id === id ? { ...s, ...value } : s)
    : [...slots, { ...value, id: crypto.randomUUID() }]
  const follows = task.today && (id ? slots.find(s=>s.id===id)?.day===task.today : !slots.length)
  emit('patch',task,follows ? { slots:next,today:value.day } : {slots:next})
  choosing.value = null
  selected.value = ''
}
function drop(e,day) {
  if (!dragged.value || !props.writable) return
  const { task, id } = dragged.value
  arrange(task,point(e,day),id)
  end()
}
function cursor(e) {
  const y = e.clientY-e.currentTarget.getBoundingClientRect().top
  return Math.max(0,Math.min(1440,Math.round(y/px/5)*5))
}
function beginRange(e,day) {
  if (!props.writable || e.button!==0 || !e.isPrimary || dragged.value) return
  const anchor = cursor(e)
  range.value = {day,anchor,id:e.pointerId}
  e.currentTarget.setPointerCapture(e.pointerId)
  hover.value = rangeBetween(day,anchor,anchor)
}
function extendRange(e) {
  if (range.value?.id!==e.pointerId) return
  hover.value = rangeBetween(range.value.day,range.value.anchor,cursor(e))
}
function cancelRange() {
  range.value = hover.value = null
}
async function finishRange(e) {
  if (range.value?.id!==e.pointerId) return
  extendRange(e)
  const slot = hover.value
  const clicked = range.value.anchor===cursor(e)
  cancelRange()
  if (!props.writable) return
  const task = props.tree.leaves.find(t=>t.id===selected.value && !t.done)
  if (task && clicked) {
    slot.duration = Math.min(1440-slot.start,estimate(task))
    return arrange(task,slot)
  }
  choosing.value = slot
  start.value = clock(slot.start)
  until.value = endTime(slot)
  choice.value = task?.id ?? ''
  error.value = ''
  await nextTick()
  picker.value?.showModal()
}
function confirm(existing) {
  let slot
  try { slot = {day:choosing.value.day,...timeRange(start.value,until.value)} }
  catch (err) { error.value = err.message; return }
  const task = props.tree.leaves.find(t=>t.id===choice.value && !t.done)
  if (existing && !task) { error.value='请选择未完成的任务。'; return }
  choosing.value = null
  picking.value = false
  if (existing) arrange(task,slot)
  else {
    selected.value = ''
    emit('create',{ ...slot,id:crypto.randomUUID() })
  }
}
</script>
<template>
  <div class="calendar">
    <div class="toolbar">
      <button aria-label="前一天" @click="origin = shift(origin,-1)">‹</button>
      <input aria-label="起始日期" type="date" :value="origin" @change="origin = $event.target.value || origin">
      <button aria-label="后一天" @click="origin = shift(origin,1)">›</button>
      <button @click="origin = dayKey(now)">今天</button>
      <button v-if="writable" :aria-pressed="picking" @click="picking=!picking">{{ picking?'退出框选':'框选时段' }}</button>
      <select aria-label="显示天数" v-model="span"><option :value="1">单日</option><option :value="3">三天</option><option :value="7">一周</option></select>
    </div>
    <div v-if="writable" class="pool">
      <input aria-label="筛选待排任务" v-model="query" placeholder="找任务">
      <button v-for="t in pool" :key="t.id" draggable="true" @dragstart="begin($event,t)" @dragend="end"
        :aria-pressed="selected === t.id" @click="selected = selected === t.id ? '' : t.id">{{ t.title }}</button>
    </div>
    <small v-if="writable">{{ selected ? '点空白处放入所选任务，或拖选一段时间' : '拖选时间段，或点空白处设置起止时间。触屏拖选请先开启框选。' }}</small>
    <dialog v-if="choosing && writable" ref="picker" class="choose-range" aria-label="安排时段" @cancel.prevent="choosing=null">
      <div class="editor">
        <strong>{{ choosing.day }} · 安排时段</strong>
        <div class="fields"><TimeRange v-model:start="start" v-model:end="until" /></div>
        <button class="primary" @click="confirm(false)">新建并安排</button>
        <label>或安排已有任务
          <select aria-label="选择已有任务" v-model="choice">
            <option disabled value="">选择已有任务</option>
            <option v-for="t in tree.leaves.filter(t=>!t.done)" :key="t.id" :value="t.id">{{ [...t.path.map(id=>tree.nodes.get(id).title),t.title].join(' / ') }}</option>
          </select>
        </label>
        <small v-if="error" role="alert">{{ error }}</small>
        <div class="actions"><button @click="choosing=null">取消</button>
          <button class="soft" :disabled="!choice" @click="confirm(true)">安排所选任务</button>
        </div>
      </div>
    </dialog>
    <div class="time-scroll" ref="scroll" tabindex="0" aria-label="日程时间轴">
      <div class="time-grid" :style="{ '--days': span, '--px': px+'px' }">
        <div class="date-head">时间</div>
        <div class="date-head" v-for="d in days" :key="d.day" :class="{live:d.day===dayKey(now)}">
          {{ d.day.slice(5) }} 周{{ d.label }}
          <div v-if="d.allDay.length" class="date-actions">
            <button v-for="t in d.allDay" :key="t.id" :draggable="writable" @dragstart="begin($event,t)" @dragend="end"
              @click="emit('open',t.id)" :class="{done:t.done}">{{ t.dueDate===d.day?'截止 · ':'' }}{{ t.title }}</button>
          </div>
        </div>
        <div class="scale"><small v-for="i in 24" :key="i">{{ clock((i-1)*60) }}</small></div>
        <div class="day-col" v-for="d in days" :key="'col'+d.day" :class="{picking}"
          @pointerdown.self="beginRange($event,d.day)" @pointermove="extendRange" @pointerup="finishRange"
          @pointercancel="cancelRange" @lostpointercapture="range && cancelRange()"
          @dragover.prevent="dragged && (hover = point($event,d.day))" @drop.prevent="drop($event,d.day)">
          <div v-if="d.day === dayKey(now)" class="now-line" :style="{top:minute(now)*px+'px'}"></div>
          <button v-for="s in d.events" :key="s.task.id+'/'+s.id" :draggable="writable && !s.habit"
            :class="['block', {complete:s.task.done,recurring:s.habit}]" :title="s.task.title+' · '+clock(s.start)+'–'+clock(s.start+s.duration)"
            :style="{top:s.start*px+'px',height:Math.max(16,s.duration)*px-2+'px',left:s.col/s.width*100+'%',width:100/s.width+'%'}"
            @dragstart="!s.habit && begin($event,s.task,s)" @dragend="end" @click.stop="s.habit ? emit('habit',s.habit.id) : emit(writable ? 'edit' : 'open',s.task.id)">
            <b>{{ clock(s.start) }}–{{ clock(s.start+s.duration) }}</b> {{ s.habit ? '↻ ' : s.task.inProgress ? '进行中 · ' : '' }}{{ s.task.title }}
          </button>
          <div class="shadow-slot" v-if="hover?.day===d.day" :style="{top:hover.start*px+'px',height:hover.duration*px+'px'}">{{ clock(hover.start) }}–{{ clock(hover.start+hover.duration) }}</div>
        </div>
      </div>
    </div>
  </div>
</template>

<style>
.day-col { user-select:none }
.day-col.picking { touch-action:none }
.day-col.picking .block { pointer-events:none }
.day-col .block.recurring { background:#e4e9fb; border-color:#707ebf; color:#374e88; cursor:pointer }
.day-col .block.recurring.complete { background:#f3f5fa; color:#6b7282 }
.calendar .toolbar button[aria-pressed=true] { background:var(--green); color:white }
.todo dialog.choose-range { width:min(420px,94vw) }
.choose-range label { min-width:0; display:grid; gap:6px }
.choose-range select { width:100%; min-width:0 }
</style>
