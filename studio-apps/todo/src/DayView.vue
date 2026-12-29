<script setup>
import { computed, ref } from 'vue'
import { minute, clock, addMinutes, checkAt } from './planner.mjs'
import { summary } from './markdown.mjs'
import { openBackground } from './interactions.mjs'
const props = defineProps({ view: String, tree: Object, model: Object, now: Date, writable: Boolean, energy: String })
const emit = defineEmits(['open','edit','patch','energy','show','finish','quick'])
const title = ref('')
const focus = computed(() => props.model.picks[0])
const candidates = computed(() => [...props.tree.nodes.values()].filter(t => !t.done && !t.children.length && !props.model.today.includes(t)))
const rows = computed(() => {
  if (props.view === 'today') return props.model.today
  if (props.view === 'waiting') return props.model.waiting
  return props.model.picks.slice(1,4).map(p => p.task)
})
const action = computed(() => focus.value?.action)
const top = computed(() => focus.value?.task)
function capture() {
  if (!title.value.trim()) return
  emit('quick',title.value.trim(), () => { title.value = '' })
}
function patch(t, data) { emit('patch',t,data) }
function startNow() {
  const t = top.value
  const slot = { day: props.model.day, id: crypto.randomUUID(), start: minute(props.now),
    duration: Math.min(props.model.gap, focus.value.duration) }
  patch(t, { doing: true, slots: [...(t.slots || []), slot] })
}
function nextDay(t) { patch(t, {followUp: addMinutes(props.now,1440)}) }
function label(t) {
  if (t.done) return '已完成'
  if (t.inProgress && !t.blockers.length) return '进行中'
  if (t.blockers.length) return '等待 ' + props.tree.nodes.get(t.blockers[0]).title
  if (t.stage === 'review') return '待验收'
  if (t.stage === 'waiting') return checkAt(t) ? checkAt(t).replace('T',' ') + ' 跟进' : '等待结果'
  if (t.dueDate) return t.dueDate + ' 截止'
  return t.effective ? 'P'+t.effective : ''
}
</script>
<template>
  <div v-if="writable && view !== 'waiting'" class="capture">
    <span>＋</span><input v-model="title" maxlength="140" aria-label="快速添加" @keydown.enter.prevent="!$event.isComposing && capture()" :placeholder="view === 'today' ? '添加到今天，按回车保存' : '记下一件事，按回车保存'">
    <button @click="capture" :disabled="!title.trim()">添加 ↵</button>
  </div>
  <template v-if="view==='now'">
    <div class="dayline">
      <span>{{ model.nextEvent ? '距下一项安排还有 '+model.gap+' 分钟' : '今天接下来没有固定安排' }}</span>
      <div><button v-for="option in ['normal','low']" :key="option" :aria-pressed="energy===option" @click="emit('energy',option)">{{ option==='low'?'有点累':'精力正常' }}</button></div>
    </div>
    <section v-if="top" class="focus clickable" @click="openBackground($event, id => emit('open',id), top.id)">
      <div class="eyebrow">{{ top.inProgress ? '继续进行' : action === '执行' ? '建议先做' : '需要'+action }}　·　约 {{ focus.duration }} 分钟</div>
      <button class="focus-title" @click="emit('open',top.id)">{{ top.title }} <span>↗</span></button>
      <p v-if="top.waitingFor || top.description">{{ top.waitingFor || summary(top.description) }}</p>
      <p>{{ focus.reason }}</p>
      <div v-if="writable" class="focus-tools">
        <button v-if="action==='执行' && !focus.current" @click="startNow">{{ top.inProgress ? '继续' : '开始' }} {{ Math.min(focus.duration,model.gap) }} 分钟</button>
        <button v-else-if="action==='执行' && !top.inProgress" @click="patch(top,{doing:true})">开始执行</button>
        <button v-if="action==='跟进'" @click="patch(top,{stage:'review'})">收到结果</button>
        <button v-else @click="emit('finish',top)">{{ action==='验收'?'验收通过':'标记完成' }}</button>
        <button v-if="action==='跟进'" @click="nextDay(top)">明天再问</button>
        <button v-else-if="action==='验收'" @click="patch(top,{stage:'waiting',followUp:addMinutes(now,1440)})">退回修改</button>
        <button v-else @click="patch(top,{deferred:addMinutes(now,30)})">30 分钟后</button>
        <button @click="emit('edit',top.id)">编辑与排期</button>
      </div>
    </section>
    <section v-else class="focus">
      <h2>{{ tree.leaves.length ? '现在没有需要处理的任务' : '今天，先从一件事开始' }}</h2>
      <p>{{ model.waiting.length ? '等待中的事项会在跟进时间回到这里。' : '上方可以快速记录，也可以去日程中直接安排。' }}</p>
      <button class="light" @click="emit('show','calendar')">查看日程 →</button>
    </section>
    <button v-if="model.nextEvent" class="upcoming" @click="emit('open',model.nextEvent.task.id)">接下来　{{ clock(model.nextEvent.start) }}　{{ model.nextEvent.task.title }} ↗</button>
    <h3 v-if="rows.length">其他可做的事</h3>
  </template>
  <template v-if="view==='today'">
    <button v-for="s in model.events" :key="s.task.id+'/'+s.id" class="upcoming" @click="emit('open',s.task.id)">
      <strong>{{ clock(s.start) }}–{{ clock(s.start+s.duration) }}</strong><span :class="{done:s.task.done}">{{ s.task.title }}</span>
    </button>
    <div class="dayline"><strong>任务 · {{ rows.filter(t=>t.done).length }} / {{ rows.length }} 完成</strong>
      <select v-if="writable && candidates.length" aria-label="选入今天" value="" @change="patch(tree.nodes.get($event.target.value),{today:model.day})">
        <option disabled value="">＋ 选入今天</option><option v-for="t in candidates" :key="t.id" :value="t.id">{{ t.title }}</option>
      </select>
    </div>
  </template>
  <div v-for="t in rows" :key="t.id" class="day-row clickable" @click="openBackground($event, id => emit('open',id), t.id)">
    <button class="row-name" @click="emit('open',t.id)"><strong :class="{done:t.done}">{{ t.title }}</strong>
      <small>{{ [t.waitingFor,label(t)].filter(Boolean).join(' · ') }}</small>
    </button>
    <template v-if="writable">
      <template v-if="!t.done && !t.blockers.length">
        <template v-if="t.stage==='waiting'">
          <button @click="patch(t,{stage:'review'})">收到结果</button>
          <button @click="nextDay(t)">明天跟进</button>
        </template>
        <template v-else-if="t.stage==='review'">
          <button @click="emit('finish',t)">验收通过</button>
          <button @click="patch(t,{stage:'waiting',followUp:addMinutes(now,1440)})">退回</button>
        </template>
        <button v-else @click="emit('finish',t)">完成</button>
      </template>
      <button v-if="view==='today' && t.today===model.day" @click="patch(t,{today:''})">取消重点</button>
      <button @click="emit('edit',t.id)">编辑</button>
    </template>
  </div>
  <p class="empty" v-if="!rows.length && view!=='now'">{{ view==='waiting' ? '没有待跟进或待验收的事项。在任务编辑中选择「等待结果」即可。' : '今天还没有任务。可以直接记录，或从已有任务选入。' }}</p>
</template>
