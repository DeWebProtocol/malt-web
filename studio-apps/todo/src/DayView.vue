<script setup>
import { useTaskText, useTaskDate } from './task-text.mjs'
import { computed } from 'vue'
import TimeRange from './TimeRange.vue'
import { checkAt, clock, addMinutes, dateLabel, stamp } from './planner.mjs'
import { endTime } from './schedule.mjs'
import { todaySections } from './execution.mjs'
import { maxDepth } from './model.mjs'
import { openBackground } from './interactions.mjs'

const tr = useTaskText()
const format = useTaskDate()

const props = defineProps({ tree:Object, model:Object, groups:Object, now:Date, writable:Boolean, energy:String })
const emit = defineEmits(['open','split','begin','patch','energy','finish','pause','habit','tick'])
const headings = { scheduled:'今日安排', untimed:'未定时间', done:'今日完成' }
const sections = computed(()=>todaySections(props.groups))
function arrange(task,slot) {
  const added = { id:crypto.randomUUID(), day:props.model.day, ...slot }
  emit('patch',task,{slots:[...(task.slots ?? []),added]})
}
const suggested = computed(()=>props.groups.ready[0])
const count = computed(() => Object.values(props.groups).flat().length)
const candidates = computed(() => {
  const visible = new Set(Object.values(props.groups).flat().map(r=>r.task.id))
  return props.tree.leaves.filter(t => !t.done && !visible.has(t.id))
})
function open(r) { r.habit ? emit('habit',r.habit.id) : emit('open',r.task.id) }
function mark(r) { r.habit ? emit('tick',r.habit.id,props.model.day) : emit('finish',r.task) }
function description({task:t,slot,habit,pick}) {
  const parts = []
  if (slot && t.done) parts.push(clock(slot.start)+'–'+endTime(slot))
  if (habit) parts.push(tr('重复习惯'))
  else {
    if (t.parentId) parts.push(props.tree.nodes.get(t.parentId).title)
    if (!t.done) {
      if (t.blockers.length) parts.push(tr('等待 {n}',props.tree.nodes.get(t.blockers[0]).title))
      else if (t.stage==='waiting') parts.push(checkAt(t) ? tr('跟进 {n}', format(checkAt(t))) : tr('等待结果'))
      else if (t.stage==='review') parts.push(tr('待验收'))
      else if (t.inProgress) parts.push(tr('进行中'))
      else if (t.deferred>stamp(props.now)) parts.push(tr('推迟至 {n}', format(t.deferred)))
      else if (t.dueDate) parts.push(tr('{n}截止', tr(dateLabel(t.dueDate, props.model.day,format))))
      else if (pick && !slot) parts.push(tr('约 {n} 分钟', pick.duration))
    }
  }
  return parts.join(' · ')
}
</script>
<template>
  <div v-if="count || (writable && candidates.length)" class="dayline">
    <strong v-if="count">{{ tr('已完成') }} {{ groups.done.length }} / {{ count }}</strong>
    <select v-if="writable && candidates.length" :aria-label="tr('选入今天')" value="" @change="emit('patch',tree.nodes.get($event.target.value),{today:model.day})">
      <option disabled value="">{{ tr('＋ 选入今天') }}</option>
      <option v-for="t in candidates" :key="t.id" :value="t.id">{{ t.title }}</option>
    </select>
    <div v-if="sections.untimed.length"><button v-for="option in ['normal','low']" :key="option" :aria-pressed="energy===option" @click="emit('energy',option)">{{ option==='low'?tr('有点累'):tr('精力正常') }}</button></div>
  </div>
  <section v-for="(rows,key) in sections" v-show="rows.length" :key="key" class="execution" :aria-label="tr(headings[key])">
    <h3>{{ tr(headings[key]) }} · {{ rows.length }}</h3>
    <div v-for="r in rows" :key="r.task.id" class="action-row clickable"
      :class="{recommended:r===suggested && (!r.slot || r.active), timed:key==='scheduled'}"
      @click="openBackground($event,()=>open(r),r.task.id)">
      <div v-if="key==='scheduled'" class="action-time">
        <b>{{ clock(r.slot.start) }}</b><span>{{ endTime(r.slot) }}</span>
      </div>
      <label class="check"><input type="checkbox" :aria-label="(r.task.done?tr('重新打开'):tr('完成'))+' '+r.task.title"
        :disabled="!writable || (!r.habit && !r.task.done && (r.task.blockers.length>0 || r.task.stage==='waiting'))"
        :checked="r.task.done" @change="mark(r)"></label>
      <button class="action-name" @click="open(r)">
        <span v-if="r.active && !r.task.done" class="suggestion">{{ tr('当前时段') }}</span>
        <span v-else-if="r===suggested && !r.slot" class="suggestion">{{ r.task.inProgress?tr('继续进行'):tr('建议先做') }}</span>
        <span :class="{done:r.task.done}">{{ r.task.title }}</span>
        <small v-if="description(r)">{{ description(r) }}</small>
      </button>
      <span v-if="r.task.effective && !r.task.done" class="action-rank" :class="{urgent:r.task.effective===1}">P{{ r.task.effective }}</span>
      <div v-if="writable && !r.habit && !r.task.done" class="row-tools">
        <TimeRange v-if="key==='untimed'" :key="model.day" :task="r.task" @change="arrange(r.task,$event)" />
        <template v-if="r.task.stage==='waiting'">
          <button @click="emit('patch',r.task,{stage:'review'})">{{ tr('收到结果') }}</button>
          <button @click="emit('patch',r.task,{followUp:addMinutes(now,1440)})">{{ tr('明天跟进') }}</button>
        </template>
        <template v-else-if="r.task.stage==='review'">
          <button @click="emit('patch',r.task,{stage:'waiting',followUp:addMinutes(now,1440)})">{{ tr('退回') }}</button>
        </template>
        <template v-else>
          <button v-if="r.task.path.length+1<maxDepth" :aria-label="tr('拆分')+' '+r.task.title" @click="emit('split',r.task)">{{ tr('拆分') }}</button>
          <button v-if="r.task.ticketFocus?.day===model.day && r.task.ticketFocus.start" @click="emit('pause',r.task)">{{ tr('暂停计时') }}</button>
          <button class="soft" :aria-label="(r.task.inProgress?tr('查看看板'):tr('开始'))+' '+r.task.title" :disabled="!!r.task.blockers.length"
            @click="emit('begin',r.task)">{{ r.task.inProgress?tr('看板'):tr('开始') }}</button>
        </template>
      </div>
    </div>
  </section>
  <p v-if="!count" class="day-empty">{{ tr('今天还没有安排。') }}</p>
</template>
<style>
.day-empty { padding:16px 0; font-size:13px; color:var(--muted) }
.action-time { flex:none; display:grid; padding-right:10px; border-right:1px solid var(--border); font:13px/1.5 Consolas,monospace; color:var(--pine) }
.action-time span { color:var(--muted); font-size:12px }
.recommended .action-time { border-right-color:#ffffff40; color:var(--lime) }
.recommended .action-time span { color:#d7e7df }
.action-name .suggestion { color:var(--green); font-size:12px }
.execution h3 { margin:19px 0 7px; font-size:13px; color:var(--muted) }
.action-row { display:flex; flex-wrap:wrap; align-items:center; gap:8px; padding:8px 10px; border-bottom:1px solid var(--border); border-radius:8px }
.action-row:hover { background:#f1f5ef }
.action-row .check { flex:0 0 24px; cursor:pointer }
.action-row .action-name { display:grid; flex:1 1 140px; padding:4px 0; text-align:left; justify-content:start; gap:3px; font-size:15px; overflow-wrap:anywhere }
.action-name small { font-weight:400; text-wrap:pretty }
.action-rank { font:600 12px Consolas,monospace; color:#607971 }
.action-rank.urgent { color:#b34b33 }
.row-tools { display:flex; margin-left:auto; align-items:center; gap:4px; flex-wrap:wrap; justify-content:flex-end }
.row-tools button { color:var(--green); padding:5px 8px; gap:4px }
.action-row.recommended { background:#173f36; color:#fff; border-radius:14px; padding:16px 12px }
.recommended .action-name { font-size:19px; font-weight:600; gap:6px }
.action-row.timed.recommended { padding:8px 10px; border-radius:10px }
.timed.recommended .action-name { font-size:16px; gap:2px }
.recommended small { color:#d7e7df }
.recommended .suggestion,.recommended .action-rank { color:#d7f49d; font-size:12px }
.recommended button:not(.soft) { color:#fff }
.todo .action-row .action-name:hover { background:transparent }
.todo .recommended:has(.action-name:hover) { background:#1e4a40 }
.todo .recommended .row-tools button:not(.soft):hover { background:#ffffff17 }
.todo .recommended .soft { color:#153a31; background:#d4f39a }
.todo .recommended .soft:hover:not(:disabled) { background:#e6ffb6 }
.todo .recommended button:focus-visible { outline:2px solid #d4f39a; outline-offset:2px }
@container board (max-width:460px) {
  .action-row,.action-row.recommended,.action-row.timed.recommended { gap:5px; padding-inline:5px }
  .action-row .action-name { flex-basis:100px }
  .action-time { padding-right:6px }
  .timed .action-name { flex-basis:120px }
  .row-tools button { padding-inline:5px }
}
</style>
