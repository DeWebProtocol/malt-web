<script setup>
import { useTaskText, useTaskDate } from './task-text.mjs'
import { computed, nextTick, onMounted, onUnmounted, ref, shallowRef, watch } from 'vue'
import { navigation } from './navigation.mjs'
import { agenda, clock, dayKey, minute, shift, estimate } from './planner.mjs'
import { calendarBlocks, calendarPeriod, endTime, habitEvents, rangeBetween, timeline, timeRange } from './schedule.mjs'
import TodoIcon from './TodoIcon.vue'
import DateField from './DateField.vue'
import TimeRange from './TimeRange.vue'

const tr = useTaskText()
const format = useTaskDate()

const props = defineProps({ tree: Object, now: Date, writable: Boolean, habits:Array, locale:String })
const emit = defineEmits(['create','edit','open','patch','habit'])
const origin = defineModel('origin', { required:true })
const period = defineModel('period', { required:true })
const text = computed(() => navigation(props.locale))
const windowDays = computed(()=>calendarPeriod(origin.value,period.value))
const schedule = computed(() => Array.from({length: windowDays.value.count}, (_,i) => {
  const day = shift(windowDays.value.first,i)
  const allDay = props.tree.leaves.filter(t => (t.today===day || t.dueDate===day) && !t.slots?.some(s => s.day===day))
  const events = [...agenda(props.tree,day),...habitEvents(props.habits,day)].sort((a,b)=>a.start-b.start || b.duration-a.duration)
  return { day, allDay, label: format(day, { weekday:'short' }), events }
}))
const narrow = ref(false)
const weekStrip = computed(()=>narrow.value && period.value==='week')
const visible = computed(()=>weekStrip.value ? schedule.value.filter(d=>d.day===origin.value) : schedule.value)
const monthDays = computed(()=>schedule.value.map(d=>({
  day:d.day, items:[...d.allDay.map(t=>t.title),...d.events.map(s=>clock(s.start)+' '+s.task.title)]
})))
function switchPeriod(key, day=dayKey(props.now)) {
  period.value = key
  origin.value = day
  picking.value = false
  selected.value = ''
  nextTick(()=>{
    if (key==='week' && !weekStrip.value) scroll.value?.querySelector('.date-head.live')?.scrollIntoView({inline:'nearest',block:'nearest'})
  })
}
function navigate(delta) {
  const { first, count } = windowDays.value
  origin.value = period.value==='month' ? shift(first,delta>0 ? count : -1) : shift(origin.value,delta*count)
}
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
const fullDay = ref(false)
const scale = ref()
const height = ref(420)
const axis = computed(()=>timeline(visible.value.flatMap(d=>d.events),height.value,fullDay.value))
const days = computed(()=>visible.value.map(d=>({ ...d, events:calendarBlocks(d.events,axis.value) })))
const columns = computed(()=> '52px '+days.value.map(d=>{
  const lanes = d.events.reduce((max,s)=>Math.max(max,s.width),1)
  return 'minmax('+lanes*122+'px,1fr)'
}).join(' '))
function resize() {
  if (!calendar.value) return
  narrow.value = calendar.value.clientWidth < 660
  if (!scroll.value || !scale.value) return
  const top = scroll.value.getBoundingClientRect().top + window.scrollY
  scroll.value.style.height = Math.max(220,window.innerHeight-top-20)+'px'
  height.value = Math.max(120,scale.value.getBoundingClientRect().height)
}
const calendar = ref()
let observer, frame
function queueResize() {
  cancelAnimationFrame(frame)
  frame = requestAnimationFrame(resize)
}
watch(scale,(el,old)=>{
  if (old) observer?.unobserve(old)
  if (el) {
    observer?.observe(el)
    resize()
  }
},{ flush:'post' })
onMounted(()=>{
  resize()
  observer = new ResizeObserver(queueResize)
  if (scale.value) observer.observe(scale.value)
  observer.observe(calendar.value)
  window.addEventListener('resize',resize)
})
onUnmounted(()=>{
  cancelAnimationFrame(frame)
  observer?.disconnect()
  window.removeEventListener('resize',resize)
})
watch(() => props.tree, end)
watch(origin, () => { choosing.value = null })
function point(e,day) {
  const y = e.clientY - e.currentTarget.getBoundingClientRect().top - (dragged.value?.offset || 0)
  const start = Math.min(1440 - (dragged.value?.duration ?? 5),axis.value.at(y))
  return { day, start, duration: dragged.value?.duration ?? Math.min(30,1440-start) }
}
function begin(e, task, slot) {
  if (!props.writable) return e.preventDefault()
  e.dataTransfer.setData('text/plain', task.id)
  e.dataTransfer.effectAllowed = 'move'
  // Short blocks near midnight may be painted above their actual start.
  const offset = slot ? e.clientY - e.currentTarget.getBoundingClientRect().top + slot.top - axis.value.y(slot.start) : 0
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
  return axis.value.at(y)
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
  <div class="calendar" ref="calendar">
    <div class="toolbar">
      <div class="periods" role="group" :aria-label="text.range">
        <button v-for="(label,key) in text.periods" :key="key" :aria-pressed="period===key && schedule.some(d=>d.day===dayKey(now))"
          @click="switchPeriod(key)">{{ label }}</button>
      </div>
      <div class="period-nav">
        <button :aria-label="text.previous" @click="navigate(-1)"><TodoIcon name="down" :size="16" /></button>
        <DateField v-if="period==='day'" :label="tr('起始日期')" compact absolute :today="dayKey(now)" v-model="origin" />
        <strong v-else-if="period==='week'" class="week-range" :aria-label="schedule[0].day+' – '+schedule[6].day">
          <span>{{ format(schedule[0].day,{month:'numeric',day:'numeric'}) }}</span>
          <i aria-hidden="true"></i>
          <span>{{ format(schedule[6].day,{month:'numeric',day:'numeric'}) }}</span>
        </strong>
        <strong v-else>{{ format(origin, {year:'numeric', month:'short'}) }}</strong>
        <button :aria-label="text.next" @click="navigate(1)"><TodoIcon name="down" :size="16" /></button>
      </div>
      <div v-if="period!=='month'" class="period-tools">
        <button v-if="writable" :aria-pressed="picking" @click="picking=!picking">{{ picking?tr('退出框选'):tr('框选时段') }}</button>
        <button :aria-pressed="fullDay" @click="fullDay=!fullDay" :title="tr('切换全天与自动范围')">{{ text.allDay }}</button>
      </div>
    </div>
    <div v-if="period==='month'" class="month-grid">
      <strong v-for="d in 7" :key="d">{{ format('2024-01-0'+d,{weekday:'short'}) }}</strong>
      <button v-for="(d,i) in monthDays" :key="d.day" :style="{gridColumnStart:i ? undefined : windowDays.offset+1}"
        :aria-label="d.day+' · '+tr('安排数 {n}', d.items.length)" :aria-current="d.day===dayKey(now) ? 'date' : undefined"
        @click="switchPeriod('day',d.day)">
        <b>{{ Number(d.day.slice(8)) }}</b>
        <span v-for="(text,index) in d.items.slice(0,2)" :key="index">{{ text }}</span>
        <small v-if="d.items.length>2">{{ tr('另有 {n} 项', d.items.length-2) }}</small>
        <em v-if="d.items.length">{{ d.items.length }}</em>
      </button>
    </div>
    <div v-if="writable && period!=='month'" class="pool">
      <input :aria-label="tr('筛选待排任务')" v-model="query" :placeholder="tr('找任务')">
      <button v-for="t in pool" :key="t.id" draggable="true" @dragstart="begin($event,t)" @dragend="end"
        :aria-pressed="selected === t.id" @click="selected = selected === t.id ? '' : t.id">{{ t.title }}</button>
    </div>
    <small v-if="writable && period!=='month'">{{ selected ? tr('点空白处放入所选任务，或拖选一段时间') :
      narrow ? (picking ? tr('拖选一段时间，松开后安排任务') : tr('轻点空白处安排任务，开启框选后可拖选')) :
      tr('拖选时间段，或点空白处设置起止时间。触屏拖选请先开启框选。') }}</small>
    <dialog v-if="choosing && writable" ref="picker" class="choose-range" :aria-label="tr('安排时段')" @cancel.prevent="choosing=null">
      <div class="editor">
        <strong>{{ format(choosing.day) }} · {{ tr('安排时段') }}</strong>
        <div class="fields"><TimeRange v-model:start="start" v-model:end="until" /></div>
        <button class="primary" @click="confirm(false)">{{ tr('新建并安排') }}</button>
        <label>{{ tr('或安排已有任务') }}
          <select :aria-label="tr('选择已有任务')" v-model="choice">
            <option disabled value="">{{ tr('选择已有任务') }}</option>
            <option v-for="t in tree.leaves.filter(t=>!t.done)" :key="t.id" :value="t.id">{{ [...t.path.map(id=>tree.nodes.get(id).title),t.title].join(' / ') }}</option>
          </select>
        </label>
        <small v-if="error" role="alert">{{ tr(error) }}</small>
        <div class="actions"><button @click="choosing=null">{{ tr('取消') }}</button>
          <button class="soft" :disabled="!choice" @click="confirm(true)">{{ tr('安排所选任务') }}</button>
        </div>
      </div>
    </dialog>
    <div v-if="weekStrip" class="week-strip" role="group" :aria-label="tr('选择周内日期')">
      <button v-for="d in schedule" :key="d.day" :aria-label="d.day" :aria-pressed="d.day===origin" @click="origin=d.day">
        {{ d.label }}<b>{{ Number(d.day.slice(8)) }}</b>
        <i :class="{scheduled:d.events.length || d.allDay.length}"></i>
      </button>
    </div>
    <div v-if="period!=='month'" class="time-scroll" ref="scroll" tabindex="0" :aria-label="tr('日程时间轴')">
      <div class="time-grid" :style="{ gridTemplateColumns:columns, '--hour':axis.px*60+'px' }">
        <div class="date-head">{{ tr('时间') }}</div>
        <div class="date-head" v-for="d in days" :key="d.day" :class="{live:d.day===dayKey(now)}">
          {{ format(d.day,{month:'numeric',day:'numeric'}) }} {{ d.label }}
          <div v-if="d.allDay.length" class="date-actions">
            <button v-for="t in d.allDay" :key="t.id" :title="t.title" :draggable="writable" @dragstart="begin($event,t)" @dragend="end"
              @click="emit('open',t.id)" :class="{done:t.done}">{{ t.dueDate===d.day?tr('截止')+' · ':'' }}{{ t.title }}</button>
          </div>
        </div>
        <div class="scale" ref="scale">
          <small v-for="tick in axis.ticks" :key="tick" :style="{top:axis.y(tick)+'px'}">{{ clock(tick) }}</small>
          <small class="scale-end">{{ clock(axis.end) }}</small>
        </div>
        <div class="day-col" v-for="d in days" :key="'col'+d.day" :class="{picking}"
          @pointerdown.self="beginRange($event,d.day)" @pointermove="extendRange" @pointerup="finishRange"
          @pointercancel="cancelRange" @lostpointercapture="range && cancelRange()"
          @dragover.prevent="dragged && (hover = point($event,d.day))" @drop.prevent="drop($event,d.day)">
          <div v-if="d.day === dayKey(now) && minute(now)>=axis.start && minute(now)<axis.end"
            class="now-line" :style="{top:axis.y(minute(now))+'px'}"></div>
          <button v-for="s in d.events" :key="s.task.id+'/'+s.id" :draggable="writable && !s.habit"
            :class="['block', {complete:s.task.done,recurring:s.habit}]" :title="s.task.title+' · '+clock(s.start)+'–'+clock(s.start+s.duration)"
            :style="{top:s.top+'px',height:s.height+'px',left:s.col/s.width*100+'%',width:100/s.width+'%'}"
            @dragstart="!s.habit && begin($event,s.task,s)" @dragend="end" @click.stop="s.habit ? emit('habit',s.habit.id) : emit(writable ? 'edit' : 'open',s.task.id)">
            <b>{{ clock(s.start) }}–{{ clock(s.start+s.duration) }}</b>
            <span>{{ s.habit ? '↻ ' : s.task.inProgress ? tr('进行中')+' · ' : '' }}{{ s.task.title }}</span>
          </button>
          <div class="shadow-slot" v-if="hover?.day===d.day" :style="{top:Math.min(axis.height-28,axis.y(hover.start))+'px',height:hover.duration*axis.px+'px'}">{{ clock(hover.start) }}–{{ clock(hover.start+hover.duration) }}</div>
        </div>
      </div>
    </div>
  </div>
</template>

<style>
.day-col { user-select:none; overflow:hidden }
.day-col.picking { touch-action:none }
.day-col.picking .block { pointer-events:none }
.day-col .block.recurring { background:#e4e9fb; border-color:#707ebf; color:#374e88; cursor:pointer }
.day-col .block.recurring.complete { background:#f3f5fa; color:#6b7282 }
.calendar .toolbar { gap:8px 14px }
.periods,.period-nav,.period-tools { display:flex; align-items:center }
.periods { gap:2px; border-radius:10px; padding:3px; background:#e9efea }
.periods button { height:32px; min-height:32px; line-height:20px; color:var(--pine); border-radius:7px }
.periods button:hover:not(:disabled) { background:white }
.period-nav>button { padding:0 6px; height:38px }
.period-nav>button:first-child svg { transform:rotate(90deg) }
.period-nav>button:last-child svg { transform:rotate(-90deg) }
.period-nav strong { display:flex; align-items:center; justify-content:center; gap:5px; font-size:13px; font-weight:600; line-height:20px; height:38px; min-width:114px }
.period-nav .week-range { gap:8px; font-size:14px; color:var(--pine) }
.week-range i { width:12px; height:1px; background:#789088 }
.period-nav strong span { font-variant-numeric:tabular-nums; text-box:trim-both cap alphabetic }
.week-strip { display:grid; grid-template-columns:repeat(7,minmax(0,1fr)); margin-top:8px }
.week-strip button { flex-direction:column; padding:4px 0; font-size:12px; gap:0 }
.week-strip i { width:4px; height:4px; border-radius:50% }
.week-strip .scheduled { background:currentColor }
.calendar .week-strip button[aria-pressed=true] { background:var(--green); color:white }
.period-tools { margin-left:auto; gap:4px }
.month-grid { display:grid; grid-template-columns:repeat(7,minmax(0,1fr)); gap:1px; background:var(--border); border:1px solid var(--border); border-radius:12px; overflow:hidden }
.month-grid strong { background:var(--wash); text-align:center; font-size:12px; padding:9px 0; color:var(--pine) }
.month-grid button { display:flex; flex-direction:column; justify-content:flex-start; align-items:stretch; gap:3px; padding:6px; min-height:clamp(88px,13dvh,132px); background:white; border-radius:0; text-align:left }
.month-grid b { align-self:flex-start; text-align:center; width:25px; line-height:25px; border-radius:50% }
.month-grid [aria-current=date] b { color:white; background:var(--green) }
.month-grid span,.month-grid em { padding:2px 4px; background:var(--wash); color:var(--pine); font-size:12px; border-radius:4px; overflow:hidden; text-overflow:ellipsis; white-space:nowrap }
.month-grid em { display:none; font-style:normal }
@container board (max-width:760px) {
  .month-grid :is(span,small) { display:none }
  .month-grid button { min-height:clamp(64px,11dvh,95px); padding:5px 0; align-items:center }
  .month-grid b { align-self:center }
  .month-grid em { display:block; max-width:100%; padding:2px; font-size:11px }
}
@container board (max-width:540px) {
  .calendar .toolbar { gap:6px; justify-content:space-between }
  .periods button { padding-inline:7px }
  .period-tools { margin:0 }
  .period-nav>button { padding-inline:4px }
}
.todo .calendar .toolbar button[aria-pressed=true],.todo .calendar .pool button[aria-pressed=true] { background:var(--green); color:white }
.todo dialog.choose-range { width:min(420px,94vw) }
.choose-range label { min-width:0; display:grid; gap:6px }
.choose-range select { width:100%; min-width:0 }
</style>
