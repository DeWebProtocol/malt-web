<script setup>
import { useTaskText, useTaskDate, listName, ticketProjects } from './task-text.mjs'
import { computed, ref, watch } from 'vue'
import TodoIcon from './TodoIcon.vue'
import TicketCompleted from './TicketCompleted.vue'
import { snapshot } from './history.mjs'
import { duration, focusTime, ticketSummary, ticketTime } from './ticket.mjs'

const tr = useTaskText()
const format = useTaskDate()

const props = defineProps({ state:Object, tree:Object, model:Object, now:Date, pending:Number, writable:Boolean })
const emit = defineEmits(['open','show','pick','finish','remove','focus','end'])
const date = computed(() => props.model.day)
const summary = computed(() => ticketSummary(props.tree,props.model,props.now,tr))
const receipt = computed(() => snapshot(props.state,props.tree,date.value))
const projects = computed(() => ticketProjects(receipt.value,props.state,props.tree,tr))
const checked = computed(() => props.state.habits.filter(h=>h.dates.includes(date.value)))
const lists = computed(() => new Map(props.state.lists.map(l => [l.id,listName(l,tr)])))
const running = computed(() => summary.value.items.find(t => t.ticketFocus?.day===date.value && t.ticketFocus.start))
const time = ref(Date.now())
watch(running, (task,old,cleanup) => {
  time.value = Date.now()
  if (!task) return
  const interval = setInterval(() => { time.value = Date.now() },1000)
  cleanup(() => clearInterval(interval))
}, { immediate:true })
const spent = computed(() => props.state.tasks.reduce((n,t) => n + focusTime(t,date.value,time.value),0))
const spentLabel = computed(() => {
  if (running.value) return elapsed(spent.value)
  if (spent.value && spent.value < 60000) return tr('{n} 秒',Math.ceil(spent.value/1000))
  return duration(Math.floor(spent.value/60000),tr)
})
function elapsed(ms) {
  const s = Math.floor(ms/1000)
  return Math.floor(s/60)+':'+String(s%60).padStart(2,'0')
}
function available(t) {
  return !t.done && !t.blockers.length && (!t.stage || t.stage==='ready')
}
</script>

<template>
  <section class="receipt" :aria-label="tr('今日小票')">
    <div class="spool"></div>
    <div class="slip">
      <header>
        <div class="micro">MALT　/　{{ format(date) }}　{{ format(date,{weekday:'short'}) }}</div>
        <h2>{{ tr('今日小票') }}</h2>
      </header>
      <div class="dash"></div>
      <button v-if="summary.alert" class="follow" @click="emit('show','today')"><TodoIcon name="waiting" :size="15" />{{ summary.alert }}　›</button>
      <div class="between">
        <button class="heading" @click="emit('show','today')">{{ tr('今日重点') }}</button>
        <span class="mono">{{ summary.finished }} / {{ summary.items.length }}</span>
      </div>
      <div class="meter"><i :style="{width:100*summary.finished/(summary.items.length||1)+'%'}"></i></div>
      <div v-for="t in summary.items.filter(t=>!t.done)" :key="t.id" class="ticket-item">
        <label class="check">
          <input type="checkbox" :aria-label="(t.done?tr('重新打开'):tr('完成'))+' '+t.title" :checked="t.done"
            :disabled="!writable || (!t.done && !available(t))" @change="emit('finish',t)">
        </label>
        <button class="item-link" @click="emit('open',t.id)">
          <span :class="{done:t.done}">{{ t.title }}</span>
          <small>{{ lists.get(t.listId) }} · {{ ticketTime(t,model,tr) }}</small>
        </button>
        <button v-if="writable && (available(t) || t===running)" class="symbol" :class="{active:t===running}"
          :title="t===running?tr('暂停计时'):running?tr('先暂停当前专注'):tr('开始专注')" :disabled="!!running && running!==t"
          :aria-label="(t===running?tr('暂停计时'):tr('开始专注'))+' '+t.title" @click="emit('focus',t)">
          <TodoIcon :name="t===running?'pause':'play'" :size="16" />
        </button>
        <button v-if="writable" class="symbol remove" :aria-label="tr('仅移出今日')+' tr('+t.title" :title="tr('仅移出今日重点，保留任务和排期')" @click="emit(')remove',t)">×</button>
      </div>
      <p v-if="!receipt.rows.length" class="ticket-empty">{{ writable?tr('先挑一件今天要做的事'):tr('今天还没有选定重点') }}</p>
      <div class="between ticket-links" v-if="writable">
        <button @click="emit('pick','choose')"><TodoIcon name="plus" :size="15" />{{ tr('挑选重点') }}</button>
        <button v-if="summary.items.length>1" @click="emit('pick','order')">{{ tr('调整顺序') }}</button>
      </div>
      <TicketCompleted :ticket="receipt" :projects="projects" live :writable="writable" @open="emit('open',$event)"
        @reopen="emit('finish',tree.nodes.get($event))" />
      <template v-if="checked.length">
        <div class="dash"></div>
        <b>{{ tr('习惯完成') }} · {{ checked.length }}</b>
        <div v-for="h in checked" :key="h.id" class="ticket-item"><span>✓</span><span class="item-link">{{ h.name }}</span></div>
      </template>
      <div class="dash"></div>
      <div class="between totals">
        <span>{{ tr('未完项估时 {n}',duration(summary.remaining,tr)) }}</span>
        <b>{{ tr('已专注 {n}',spentLabel) }}</b>
      </div>
      <button class="primary end-day" @click="emit('end',running)">{{ writable ? tr('结束今天　→') : tr('查看回顾　→') }}</button>
      <div class="archive-note">{{ tr('当天可继续更新，跨日自动封存') }}</div>
      <div class="barcode" aria-hidden="true"></div>
      <div class="micro">M · {{ date.slice(2).replaceAll('-','') }} · 01</div>
    </div>
  </section>
  <div class="ticket-shortcuts">
    <button @click="emit('show','inbox')">{{ tr('待整理') }} {{ pending }}</button>·
    <button @click="emit('show','review')">{{ tr('查看回顾') }}</button>
  </div>
</template>

<style>
.receipt { margin:0 6px 10px; filter:drop-shadow(0 6px 7px #332b1717) }
.spool { background:linear-gradient(#465e54,#243c35 45%,#1c342c); height:22px; border:1px solid #182921; border-radius:10px 10px 7px 7px; margin:0 -6px; box-shadow:0 3px 5px #17241e25,inset 0 1px #ffffff51; padding:9px 9px 0 }
.spool:before { content:''; display:block; height:8px; background:#0b1a15; border-radius:6px }
.slip { position:relative; margin:-9px 7px 0; padding:18px clamp(12px,1.45vw,21px) 20px; background:linear-gradient(#cccbbb,#fffdf3 13px,#fffdf4 90%,#faf6e9); color:#34372d }
.slip:after { content:''; position:absolute; bottom:-7px; left:0; width:100%; height:8px; background:linear-gradient(135deg,#faf6e9 50%,transparent 51%) 0 0/14px 8px,linear-gradient(225deg,#faf6e9 50%,transparent 51%) 0 0/14px 8px }
.slip header,.slip .micro { text-align:center }
.slip header h2 { font:700 21px/1.7 'Microsoft YaHei UI',sans-serif; letter-spacing:1px }
.todo:lang(en) .slip header h2 { letter-spacing:normal }
.slip .mono,.slip .micro { font:12px/1.5 Consolas,monospace; font-variant-numeric:tabular-nums }
.slip .micro { font-size:11px; letter-spacing:1px }
.slip .dash { margin:10px 0; border-top:1px dashed #c7c6b5 }
.slip .follow { background:#fbefd9; color:#7f4d16; width:100%; margin-bottom:6px; font-size:12px }
.slip .heading { padding:0; min-height:26px; font-size:14px; font-weight:650 }
.slip .meter { height:5px; border-radius:6px; background:#e5e5d6; margin:6px 0 8px }
.slip .meter i { display:block; height:100%; border-radius:inherit; background:var(--green) }
.slip .ticket-item { display:flex; gap:5px; padding:5px 0; align-items:center }
.slip .check { width:22px }
.slip .check input:checked { background:var(--green); border-color:var(--green) }
.slip .check input:checked:after { border-color:white }
.slip .item-link { display:block; flex:1; padding:0 3px; text-align:left; overflow-wrap:anywhere; font-size:14px; font-weight:500 }
.slip small { color:#686b5b }
.slip .item-link small { display:block; margin-top:2px; font-size:11.5px; font-weight:400 }
.slip .symbol { flex:none; min-width:24px; padding:2px; color:var(--green) }
.slip .symbol.active { background:#dcecdf }
.slip .symbol.remove { font-size:18px; color:#778074 }
.slip .ticket-empty { color:#686b5b; font-size:13px; text-align:center; padding:14px 0 }
.ticket-links button { padding:4px 0; color:var(--green); min-height:32px }
.slip .habit-panel .empty { padding:10px 0 }
.slip .totals { font-size:12px; flex-wrap:wrap; gap:4px }
.slip .end-day { width:100%; margin-top:13px }
.slip .archive-note { margin-top:7px; font-size:11px; text-align:center; color:#686b5b }
.barcode { height:25px; margin:17px auto 5px; width:68%; background:repeating-linear-gradient(90deg,#3e4136 0 2px,transparent 2px 4px,#3e4136 4px 5px,transparent 5px 7px,#3e4136 7px 11px,transparent 11px 12px,#3e4136 12px 13px,transparent 13px 17px,#3e4136 17px 20px,transparent 20px 23px,#3e4136 23px 24px,transparent 24px 26px) }
.ticket-shortcuts { display:flex; align-items:center; justify-content:center; gap:6px; color:var(--muted) }
.ticket-shortcuts button { padding:3px 6px; font-weight:400; font-size:12px }
</style>
