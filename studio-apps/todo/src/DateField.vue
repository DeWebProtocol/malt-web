<script setup>
import { useTaskText, useTaskDate } from './task-text.mjs'
import { computed, nextTick, ref } from 'vue'
import { dayKey, shift } from './planner.mjs'
import { validDay } from './model.mjs'
import { calendarPeriod, shiftMonth } from './schedule.mjs'
import PickerPanel from './PickerPanel.vue'
import TodoIcon from './TodoIcon.vue'

const tr = useTaskText()
const format = useTaskDate()
const props = defineProps({ label:String, optional:Boolean, compact:Boolean, absolute:Boolean, today:String })
const date = defineModel()
const anchor = ref()
const grid = ref()
const open = ref(false)
const current = ref(dayKey(new Date()))
const today = computed(()=>props.today || current.value)
const cursor = ref(today.value)
const months = ref(false)
const month = computed(()=>calendarPeriod(cursor.value,'month'))
const days = computed(()=>Array.from({length:month.value.count},(_,i)=>shift(month.value.first,i)))
const shortcuts = computed(()=>[
  [tr('今天'),today.value],[tr('明天'),shift(today.value,1)],[tr('下周一'),shift(calendarPeriod(today.value,'week').first,7)]
])
const text = computed(()=>{
  if (!date.value) return tr('选择日期')
  if (!props.absolute && date.value===today.value) return tr('今天')
  if (!props.absolute && date.value===shift(today.value,1)) return tr('明天')
  return format(date.value, { year:date.value.slice(0,4) === today.value.slice(0,4) ? undefined : 'numeric', month:'short', day:'numeric' })
})
function show() {
  current.value=dayKey(new Date())
  months.value=false
  cursor.value=date.value || today.value
  open.value=true
  focusDay()
}
function focusDay() {
  nextTick(()=>grid.value?.querySelector('[tabindex="0"]')?.focus({preventScroll:true}))
}
function select(value) {
  date.value=value
  open.value=false
}
function selectMonth(m) {
  cursor.value=shiftMonth(cursor.value,m-Number(cursor.value.slice(5,7)))
  months.value=false
  focusDay()
}
function step(delta) {
  cursor.value=shiftMonth(cursor.value,months.value ? 12*delta : delta)
}
function navigate(event) {
  const offset = { ArrowLeft:-1, ArrowRight:1, ArrowUp:-7, ArrowDown:7 }[event.key]
  if (offset) {
    const next = shift(cursor.value,offset)
    if (validDay(next)) cursor.value=next
  }
  else if (event.key==='PageUp' || event.key==='PageDown') step(event.key==='PageUp' ? -1 : 1)
  else return
  event.preventDefault()
  focusDay()
}
defineExpose({ show })
</script>

<template>
  <div class="picker-field">
    <span v-if="!compact">{{ label }}</span>
    <button ref="anchor" type="button" :aria-label="label+' · '+text" :title="date || label"
      aria-haspopup="dialog" :aria-expanded="open" class="picker-value" :class="{compact}" @click="show">
      <TodoIcon name="calendar" :size="16" /><span>{{ text }}</span>
    </button>
    <PickerPanel v-if="open" :title="label" :anchor="anchor" @close="open=false">
      <div class="picker-choices">
        <button v-for="[name,value] in shortcuts" :key="name" @click="select(value)">{{ name }}</button>
      </div>
      <div class="month-switch">
        <button class="month-title" :aria-expanded="months" @click="months=!months">
          {{ format(cursor, {year:'numeric', month:months ? undefined : 'long'}) }}
          <TodoIcon name="down" :size="14" />
        </button>
        <button :aria-label="months ? tr('上一年') : tr('上个月')" @click="step(-1)"><TodoIcon name="down" :size="17" /></button>
        <button :aria-label="months ? tr('下一年') : tr('下个月')" @click="step(1)"><TodoIcon name="down" :size="17" /></button>
      </div>
      <div v-if="months" class="date-months">
        <button v-for="m in 12" :key="m" :aria-pressed="m===Number(cursor.slice(5,7))"
          @click="selectMonth(m)">{{ format('2024-'+String(m).padStart(2,'0')+'-01',{month:'short'}) }}</button>
      </div>
      <div v-else ref="grid" class="date-days" @keydown="navigate">
        <span v-for="d in 7" :key="d">{{ format('2024-01-0'+d,{weekday:'short'}) }}</span>
        <button v-for="(d,i) in days" :key="d" :style="{gridColumnStart:i ? undefined : month.offset+1}"
          :aria-label="d" :aria-current="d===today ? 'date' : undefined" :aria-pressed="d===date"
          :tabindex="cursor===d ? 0 : -1" @focus="cursor=d" @click="select(d)">{{ Number(d.slice(8)) }}</button>
      </div>
      <div v-if="optional" class="picker-foot">
        <button class="clear-value" @click="select('')">{{ tr('清除日期') }}</button>
        <button @click="open=false">{{ tr('取消') }}</button>
      </div>
    </PickerPanel>
  </div>
</template>

<style>
.month-switch { display:flex; gap:4px; align-items:center; margin:14px 0 6px 6px }
.month-switch .month-title { margin-right:auto; font-size:14px; font-weight:650; padding:5px }
.month-title[aria-expanded=true] svg { transform:rotate(180deg) }
.date-months { display:grid; grid-template-columns:repeat(3,1fr); gap:5px }
.date-months button { min-height:44px }
.picker-panel .date-months button[aria-pressed=true] { color:white; background:var(--pine) }
.month-switch button { min-height:32px; padding:6px }
.month-switch button:nth-of-type(2) svg { transform:rotate(90deg) }
.month-switch button:last-of-type svg { transform:rotate(-90deg) }
.date-days { display:grid; grid-template-columns:repeat(7,1fr); justify-items:center; align-items:center; row-gap:3px }
.date-days span { font-size:12px; color:#74877d; padding:3px 0 }
.date-days button { border-radius:50%; font:500 14px/1 "Segoe UI",sans-serif; width:min(100%,38px); min-height:0; aspect-ratio:1; padding:0; font-variant-numeric:tabular-nums }
.date-days button[aria-current=date] { color:var(--green); box-shadow:inset 0 0 0 1px #85af9f; font-weight:700 }
.picker-panel .date-days button[aria-pressed=true] { background:var(--pine); color:white; font-weight:650 }
.date-days button:focus-visible { outline:2px solid #6d9985; outline-offset:1px }
</style>
