<script setup>
import { computed, onMounted, ref, shallowRef, watch } from 'vue'
import { agenda, layout, clock, dayKey, minute, shift, estimate } from './planner.mjs'

const props = defineProps({ tree: Object, now: Date, writable: Boolean })
const emit = defineEmits(['create','edit','open','patch'])
const origin = defineModel('origin', { required:true })
const span = defineModel('span', { required:true })
const days = computed(() => Array.from({length: span.value}, (_,i) => {
  const day = shift(origin.value,i)
  const allDay = props.tree.leaves.filter(t => (t.today===day || t.dueDate===day) && !t.slots?.some(s => s.day===day))
  return { day, allDay, label: '日一二三四五六'[new Date(day+'T12:00').getDay()], events: layout(agenda(props.tree,day), 16) }
}))
const scroll = ref()
const query = ref('')
const pool = computed(() => props.tree.leaves.filter(t => !t.done && t.title.toLowerCase().includes(query.value.toLowerCase())))
const dragged = shallowRef(null)
const hover = ref(null)
const selected = ref('')
const choosing = ref(null)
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
function choose(e,day) {
  if (!props.writable) return
  const value = point(e,day)
  const task = props.tree.nodes.get(selected.value)
  if (task) {
    value.duration = Math.min(1440-value.start, estimate(task))
    arrange(task, value)
  } else choosing.value = value
}
function create() {
  emit('create', { ...choosing.value, id: crypto.randomUUID() })
  choosing.value = null
}
</script>
<template>
  <div class="calendar">
    <div class="toolbar">
      <button aria-label="前一天" @click="origin = shift(origin,-1)">‹</button>
      <input aria-label="起始日期" type="date" :value="origin" @change="origin = $event.target.value || origin">
      <button aria-label="后一天" @click="origin = shift(origin,1)">›</button>
      <button @click="origin = dayKey(now)">今天</button>
      <select aria-label="显示天数" v-model="span"><option :value="1">单日</option><option :value="3">三天</option><option :value="7">一周</option></select>
    </div>
    <div v-if="writable" class="pool">
      <input aria-label="筛选待排任务" v-model="query" placeholder="找任务">
      <button v-for="t in pool" :key="t.id" draggable="true" @dragstart="begin($event,t)" @dragend="end"
        :aria-pressed="selected === t.id" @click="selected = selected === t.id ? '' : t.id">{{ t.title }}</button>
    </div>
    <small v-if="writable">{{ selected ? '点空白处放入所选任务，再点任务名取消选择' : '拖动改期，点空白处新建，点时段精确编辑。拖动以 5 分钟对齐。' }}</small>
    <div v-if="choosing && writable" class="toolbar chooser">
      <strong>{{ choosing.day }} · {{ clock(choosing.start) }}</strong>
      <button class="primary" @click="create">新建并安排</button>
      <select aria-label="选择已有任务" value="" @change="arrange(tree.nodes.get($event.target.value), choosing)">
        <option disabled value="">安排已有任务</option>
        <option v-for="t in pool" :key="t.id" :value="t.id">{{ t.title }}</option>
      </select>
      <button @click="choosing=null">取消</button>
    </div>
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
        <div class="day-col" v-for="d in days" :key="'col'+d.day" @click="choose($event,d.day)"
          @dragover.prevent="dragged && (hover = point($event,d.day))" @drop.prevent="drop($event,d.day)">
          <div v-if="d.day === dayKey(now)" class="now-line" :style="{top:minute(now)*px+'px'}"></div>
          <button v-for="s in d.events" :key="s.task.id+'/'+s.id" :draggable="writable"
            :class="['block', {complete:s.task.done}]" :title="s.task.title+' · '+clock(s.start)+'–'+clock(s.start+s.duration)"
            :style="{top:s.start*px+'px',height:Math.max(16,s.duration)*px-2+'px',left:s.col/s.width*100+'%',width:100/s.width+'%'}"
            @dragstart="begin($event,s.task,s)" @dragend="end" @click.stop="emit(writable ? 'edit' : 'open',s.task.id)">
            <b>{{ clock(s.start) }}–{{ clock(s.start+s.duration) }}</b> {{ s.task.inProgress ? '进行中 · ' : '' }}{{ s.task.title }}
          </button>
          <div class="shadow-slot" v-if="hover?.day===d.day" :style="{top:hover.start*px+'px',height:hover.duration*px+'px'}">{{ clock(hover.start) }}–{{ clock(hover.start+hover.duration) }}</div>
        </div>
      </div>
    </div>
  </div>
</template>
