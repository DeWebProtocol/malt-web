<script setup>
import { useTaskText } from './task-text.mjs'
import { computed, nextTick, ref } from 'vue'
import { clock, minute, parseClock } from './planner.mjs'
import { clockInput, timeRange } from './schedule.mjs'
import PickerPanel from './PickerPanel.vue'
import TodoIcon from './TodoIcon.vue'

const tr = useTaskText()

const props = defineProps({ optional:Boolean, compact:Boolean, task:Object, single:Boolean, label:String })
const start = defineModel('start')
const end = defineModel('end')
const emit = defineEmits(['change'])
const anchor = ref()
const open = ref(false)
const times = ref([])
const active = ref(0)
const length = ref(30)
const list = ref()
const error = ref('')
const text = computed(()=>!start.value ? tr('添加时间') : props.single ? start.value : start.value+' – '+end.value)
const duration = computed(()=>{
  if (props.single) return 0
  const [a,b] = times.value.map(clockInput)
  return a && b ? (parseClock(b)||1440)-parseClock(a) : 0
})
const quarters = computed(()=>Array.from({length:96},(_,i)=>clock(i*15)))
function show() {
  const first = start.value || clock(Math.min(1425,Math.ceil(minute(new Date())/15)*15))
  times.value = [first,end.value || '']
  length.value = duration.value>0 ? duration.value : props.task?.minutes || 30
  if (!end.value && !props.single) setLength(length.value)
  active.value = 0
  error.value = ''
  open.value = true
  nextTick(()=>{
    if (matchMedia('(pointer:fine)').matches) list.value?.parentElement.querySelector('input')?.focus()
    scrollTime()
  })
}
function scrollTime() {
  const value = clockInput(times.value[active.value])
  if (!value || !list.value) return
  const cell = list.value.children[Math.floor(parseClock(value)/15)]
  list.value.scrollTop = cell.offsetTop-(list.value.clientHeight-cell.offsetHeight)/2
}
function setLength(n) {
  length.value = n
  const first = clockInput(times.value[0])
  if (!first) return
  error.value=''
  times.value[1]=clock(Math.min(1440,parseClock(first)+n)%1440)
}
function edit(index,value,typed=false) {
  times.value[index] = value
  if (typed && value.length>=3) scrollTime()
  error.value = ''
  if (props.single) return
  if (!index) setLength(length.value)
  else if (duration.value>0) length.value=duration.value
}
function activate(i) {
  active.value=i
  scrollTime()
}
function normalize(i) {
  const value = clockInput(times.value[i])
  if (value) times.value[i]=value
}
function update(a,b,slot) {
  open.value = false
  start.value = a
  if (!props.single) end.value = b
  emit('change',slot)
}
function save() {
  const [a,b] = times.value.map(clockInput)
  if (!a || (!props.single && !b)) {
    error.value='请用 24 小时制输入时间，如 09:30。'
    return
  }
  try { update(a,b,props.single ? null : timeRange(a,b)) }
  catch (err) { error.value = err.message }
}
defineExpose({ show })
</script>

<template>
  <button v-if="task" type="button" ref="anchor" :aria-label="tr('设置时间')+' '+task.title" aria-haspopup="dialog"
    :aria-expanded="open" @click="show"><TodoIcon name="now" :size="15" />{{ tr('设时间') }}</button>
  <div v-else class="picker-field">
    <span v-if="!compact">{{ label || tr('时间段') }}</span>
    <button type="button" ref="anchor" class="picker-value" :class="{compact}" :aria-label="(label || tr('时间段'))+' · '+text"
      aria-haspopup="dialog" :aria-expanded="open" @click="show">
      <TodoIcon name="now" :size="16" /><span>{{ text }}</span>
    </button>
  </div>
  <PickerPanel v-if="open" :anchor="anchor" :title="task ? tr('今天')+' · '+task.title : label || tr('时间段')" @close="open=false">
    <div class="time-inputs">
      <template v-for="(name,i) in single ? ['时间'] : ['开始时间','结束时间']" :key="name">
        <svg v-if="i" width="18" height="18" viewBox="0 0 18 18" aria-hidden="true">
          <path d="M2 9h14m-5-5 5 5-5 5" fill="none" stroke="currentColor" stroke-width="1.5" />
        </svg>
        <label :class="{editing:active===i}">{{ i && times[i]==='00:00' ? tr('结束 · 次日') : tr(name) }}
          <input :aria-label="tr(name)" :value="times[i]" inputmode="numeric" autocomplete="off" maxlength="5" spellcheck="false"
            @focus="activate(i); $event.target.select()" @input="edit(i,$event.target.value,true)"
            @blur="normalize(i)" @keydown.enter.prevent="!$event.isComposing && save()">
        </label>
      </template>
    </div>
    <div v-if="!single" class="picker-choices lengths" role="group" :aria-label="tr('时长')">
      <button v-for="n in [15,30,45,60]" :key="n" :aria-pressed="duration===n"
        :disabled="!clockInput(times[0]) || parseClock(clockInput(times[0]))+n>1440"
        @click="setLength(n)">{{ n===60 ? tr('{n} 小时',1) : tr('{n} 分钟',n) }}</button>
    </div>
    <div class="time-slots" ref="list" role="group" :aria-label="active ? tr('选择结束时间') : tr('选择开始时间')">
      <button v-for="t in quarters" :key="t" :aria-pressed="times[active]===t" tabindex="-1"
        @click="edit(active,t)">{{ t }}</button>
    </div>
    <small v-if="error" role="alert">{{ tr(error) }}</small>
    <div class="picker-foot">
      <button v-if="optional && start" class="clear-value" @click="update('','',null)">{{ tr('清除时间') }}</button>
      <button @click="open=false">{{ tr('取消') }}</button>
      <button class="primary" @click="save">{{ task ? tr('排到今天') : tr('确定') }}</button>
    </div>
  </PickerPanel>
</template>

<style>
.time-inputs { display:flex; align-items:center; gap:10px; color:var(--muted) }
.time-inputs label { display:grid; flex:1; min-width:0; gap:2px; color:var(--muted); background:#f6f8f6; border:1px solid transparent; border-radius:11px; font-size:12px; padding:8px 12px; cursor:text }
.time-inputs label.editing { color:var(--green); background:#eff8f2; border-color:#71a793 }
.time-inputs input { padding:0; width:100%; background:none; border:0; color:var(--pine); font:600 24px/1.3 "Segoe UI",sans-serif; font-variant-numeric:tabular-nums; outline:none }
.time-inputs input::selection { background:#cde6d9 }
.time-inputs label:focus-within { box-shadow:0 0 0 3px #17665212 }
.lengths { margin-top:12px }
.time-slots { position:relative; display:grid; grid-template-columns:repeat(4,1fr); gap:4px; height:116px; overflow-y:auto; scrollbar-width:thin; overscroll-behavior:contain; margin-top:14px }
.time-slots button { font-variant-numeric:tabular-nums; color:#365349; font-size:13px; padding:6px; min-height:36px }
.picker-panel .time-slots button[aria-pressed=true] { background:var(--pine); color:white }
.todo dialog.picker-panel [role=alert] { display:block; padding:8px 0 0 }
@media(max-width:540px) { .time-slots { height:128px } }
</style>
