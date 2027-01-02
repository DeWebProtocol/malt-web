<script setup>
import { useTaskText, useTaskDate, ticketProjects } from './task-text.mjs'
import { computed, nextTick, ref, watch } from 'vue'
import { historyDays, summarize, ticketHistory } from './history.mjs'
import { duration, ticketTasks } from './ticket.mjs'
import { shift } from './planner.mjs'
import TodoIcon from './TodoIcon.vue'
import TicketCompleted from './TicketCompleted.vue'

const tr = useTaskText()
const format = useTaskDate()

const props = defineProps({ state:Object, tree:Object, day:String })
defineEmits(['ticket'])
const past = computed(() => ticketHistory(props.state,props.day).map(summarize))
const picks = computed(() => ticketTasks(props.tree,props.day))
const months = computed(() => [...new Set(past.value.map(t => t.day.slice(0,7)))])
const month = ref('')
const limit = ref(7)
const filtered = computed(() => past.value.filter(t => t.day.startsWith(month.value)))
watch(month,() => { limit.value = 7 })
watch(months,list => { if (!list.includes(month.value)) month.value = '' })
const dialog = ref()
const selected = ref('')
const index = computed(() => past.value.findIndex(t => t.day === selected.value))
const slip = computed(() => past.value[index.value])
const projects = computed(() => ticketProjects(slip.value,props.state,props.tree,tr))
const labels = { done:'已完成', open:'未完成', moved:'顺延至明天', waiting:'等待结果', review:'待验收', unknown:'当日状态不详' }
function spent(ms) {
  return ms && ms < 60000 ? tr('{n} 秒',Math.ceil(ms/1000)) : duration(Math.floor(ms/60000),tr)
}
function details(t) {
  const parts = []
  if (t.tasks.length) parts.push(tr('重点')+' '+t.done+'/'+t.tasks.length)
  if (t.extra.length) parts.push(tr(t.tasks.length ? '另完成 {n} 项' : '完成 {n} 项', t.extra.length))
  if (t.checked) parts.push(tr('打卡 {n} 项', t.checked))
  if (t.focus) parts.push(tr('已专注 {n}', spent(t.focus)))
  return parts.join(' · ') || (t.interrupted ? tr('计时未结束') : tr('当天没有完成记录'))
}
async function open(day) {
  selected.value = day
  await nextTick()
  if (!dialog.value) return
  if (!dialog.value.open) dialog.value.showModal()
  dialog.value.scrollTop = 0
}
</script>

<template>
  <aside class="ticket-history" :aria-label="tr('小票记录')">
    <div class="between history-heading">
      <h3>{{ tr('小票记录') }}</h3>
      <select v-if="months.length>1" v-model="month" :aria-label="tr('按月份查看小票')">
        <option value="">{{ tr('全部月份') }}</option>
        <option v-for="m in months" :key="m" :value="m">{{ format(m+'-01',{year:'numeric',month:'long'}) }}</option>
      </select>
    </div>
    <div class="paper">
      <button class="history-link live" @click="$emit('ticket')">
        <TodoIcon name="ticket" :size="19" />
        <span>{{ tr('今日小票') }}<small>{{ format(day) }} · {{ tr('重点') }} {{ picks.filter(t=>t.done).length }}/{{ picks.length }}</small></span>
        <em>{{ tr('实时') }}</em> ›
      </button>
      <button class="history-link" v-for="t in filtered.slice(0,limit)" :key="t.day" @click="open(t.day)">
        <TodoIcon name="ticket" :size="19" />
        <span>{{ format(t.day) }}　{{ t.day===shift(day,-1) ? tr('昨天') : format(t.day,{weekday:'short'}) }}<small>{{ details(t) }}</small></span>
        <em v-if="t.partial">{{ tr('补记') }}</em> ›
      </button>
      <button v-if="filtered.length>limit" class="more-slips" @click="limit+=14">{{ tr('查看更多小票 ↓') }}</button>
    </div>
    <details class="history-caption">
      <summary>{{ tr('按本地日期自动归档') }}</summary>
      {{ tr('当天的小票会随任务更新。跨日后自动封存，关掉应用也没关系，下次打开时会补齐有记录的日期。') }}
      {{ tr('最多保留最近 {n} 张，超过 512 KiB 时从最早的小票开始清理。',historyDays) }}
    </details>
    <dialog v-if="slip" ref="dialog" class="ticket-modal" :aria-label="tr('历史小票')" @close="selected=''">
      <div class="history-nav">
        <button :disabled="index+1>=past.length" @click="open(past[index+1].day)">{{ tr('‹ 上一张') }}</button>
        <button :disabled="!index" @click="open(past[index-1].day)">{{ tr('下一张 ›') }}</button>
        <button class="close-ticket" :aria-label="tr('关闭历史小票')" @click="dialog.close()">×</button>
      </div>
      <section class="receipt" aria-live="polite">
        <div class="spool"></div>
        <div class="slip">
          <header>
            <div class="micro">MALT　/　{{ format(slip.day) }}　{{ format(slip.day,{weekday:'short'}) }}</div>
            <h2>{{ tr('每日小票') }}</h2>
            <small v-if="slip.partial">{{ tr('根据留存记录补记，部分信息可能缺失') }}</small>
          </header>
          <div class="dash"></div>
          <div class="between"><b>{{ tr('当日重点') }}</b><span class="mono">{{ slip.done }} / {{ slip.tasks.length }}</span></div>
          <div class="meter"><i :style="{width:100*slip.done/(slip.tasks.length||1)+'%'}"></i></div>
          <div v-for="row in slip.tasks.filter(t=>t.status!=='done')" :key="row.id" class="ticket-item">
            <b>{{ row.status==='done' ? '✓' : row.status==='moved' ? '→' : '·' }}</b>
            <div class="item-link">{{ row.title }}<small>{{ projects.get(row.project) ?? row.project }} · {{ tr(labels[row.status]) }}</small></div>
          </div>
          <p v-if="!slip.tasks.length" class="ticket-empty">{{ tr('没有当日重点记录') }}</p>
          <TicketCompleted :ticket="slip" :projects="projects" />
          <template v-if="slip.habits.length">
            <div class="dash"></div>
            <div class="between"><b>{{ tr('习惯打卡') }}</b><span class="mono">{{ slip.checked }} / {{ slip.habits.length }}</span></div>
            <div v-for="h in slip.habits" :key="h.id" class="ticket-item">
              <b>{{ h.checked ? '✓' : '·' }}</b><div class="item-link">{{ h.name }}</div>
            </div>
          </template>
          <div class="dash"></div>
          <div class="between totals">
            <span>{{ tr('共完成 {n} 项',slip.done+slip.extra.length) }}</span><b>{{ tr('已专注 {n}',spent(slip.focus)) }}</b>
          </div>
          <small v-if="slip.interrupted">{{ tr('有一段计时未结束，未计入专注时长。') }}</small>
          <div class="barcode" aria-hidden="true"></div>
          <div class="micro">M · {{ slip.day.slice(2).replaceAll('-','') }} · 01</div>
        </div>
      </section>
    </dialog>
  </aside>
</template>

<style>
.history-heading { margin:14px 4px 8px }
.history-heading h3 { font-size:14px; font-weight:650; color:var(--green); margin:0 }
.history-heading select { background:transparent; border:none; font-size:12px; color:var(--muted) }
.ticket-history .paper { padding:0; overflow:hidden }
.history-link { display:flex; text-align:left; width:100%; gap:12px; padding:13px; font-size:14px; border-radius:0 }
.history-link + .history-link { border-top:1px dashed var(--border) }
.history-link span { flex:1; font-weight:600; font-variant-numeric:tabular-nums }
.history-link small { display:block; margin-top:3px; font-weight:400 }
.history-link svg { color:#80978c }
.history-link em { color:#866031; font-style:normal; font-size:12px }
.history-link.live { background:#f3f7ef }
.history-link.live :is(em,svg),.history-link.live { color:var(--green) }
.more-slips { width:100%; color:var(--green) }
.history-caption { padding:9px 4px; color:var(--muted); font-size:12px }
.history-caption summary { cursor:pointer; padding:3px 0 }
.history-nav { display:flex; position:sticky; top:0; z-index:2; background:#f2f4ee; padding-block:4px }
.ticket-history .receipt { margin-bottom:24px }
.ticket-history .ticket-item b { flex:0 0 18px; text-align:center; color:var(--green) }
</style>
