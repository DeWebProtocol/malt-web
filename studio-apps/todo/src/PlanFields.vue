<script setup>
import { useTaskText } from './task-text.mjs'
import { computed, ref } from 'vue'
import { clock, dayKey, shift, addMinutes } from './planner.mjs'
import { endTime } from './schedule.mjs'
import DateField from './DateField.vue'
import TimeRange from './TimeRange.vue'

const tr = useTaskText()

const props = defineProps({ tree: Object, target: Object, plan: Object, branch: Boolean, date:String })
const plan = props.plan
const search = ref('')
const choices = computed(() => [...props.tree.nodes.values()].filter(t =>
  t.id !== props.target?.id && (plan.dependsOn.includes(t.id) || t.title.toLowerCase().includes(search.value.toLowerCase()))))
function slot() {
  const last = plan.slots.at(-1)
  const start = last ? last.start + last.duration : 540
  plan.slots.push({ id: crypto.randomUUID(), day: last ? shift(last.day, start >= 1440 ? 1 : 0) : props.date || dayKey(new Date()),
    start: start % 1440, duration: Math.min(1440 - start % 1440, plan.minutes || 30) })
}
let suggested = ''
function updateMoment(key, date, time) {
  plan[key] = date ? date+'T'+(time || '09:00') : ''
  if (key==='expected' && plan.expected && plan.followUp === suggested) plan.followUp = ''
}
const status = computed(() => plan.completed ? 'done' : plan.doing ? 'doing' : plan.stage)
function stageChanged(event) {
  const value = event.target.value
  plan.completed = value === 'done'
  plan.doing = value === 'doing'
  plan.stage = ['done','doing'].includes(value) ? 'ready' : value
  plan.deferred = ''
  if (plan.stage === 'waiting' && !plan.followUp && !plan.expected) plan.followUp = suggested = addMinutes(new Date(), 1440)
}
</script>
<template>
  <div class="plan-fields">
    <div v-if="!branch" class="fields">
      <label>{{ tr('状态') }}<select :value="status" @change="stageChanged">
        <option value="ready">{{ tr('待办') }}</option><option value="doing">{{ tr('进行中') }}</option>
        <option v-if="target" value="done" :disabled="target.stage==='waiting'">{{ tr('已完成') }}</option>
        <option value="waiting">{{ tr('等待结果') }}</option><option value="review">{{ tr('待验收') }}</option>
      </select></label>
      <label>{{ tr('预计用时（分钟）') }}<input v-model.number="plan.minutes" type="number" min="1" max="1440" :placeholder="tr('自动估计')"></label>
      <label>{{ tr('精力') }}<select v-model="plan.energy"><option value="auto">{{ tr('自动判断') }}</option><option value="deep">{{ tr('专注') }}</option><option value="light">{{ tr('轻松') }}</option></select></label>
    </div>
    <template v-if="plan.stage !== 'ready'">
      <label>{{ tr('等待对象或交付内容') }}<input v-model.trim="plan.waitingFor" maxlength="140" :placeholder="tr('如 Codex 的测试结果')"></label>
      <div v-if="plan.stage === 'waiting'" class="fields">
        <div v-for="(label,key) in {expected:tr('预计返回'),followUp:tr('下次跟进')}" :key="key" class="moment">
          <DateField :label="tr(label)" optional :model-value="plan[key].slice(0,10)"
            @update:model-value="updateMoment(key,$event,plan[key].slice(11))" />
          <TimeRange v-if="plan[key]" :label="key==='expected' ? tr('预计返回时间') : tr('下次跟进时间')" single :start="plan[key].slice(11)"
            @update:start="updateMoment(key,plan[key].slice(0,10),$event)" />
        </div>
      </div>
      <small v-if="plan.stage === 'waiting'">{{ plan.followUp ? tr('到跟进时间再推荐。') : plan.expected ? tr('预计返回时提醒检查。') : tr('未设时间，可在任务详情中确认收到结果。') }}</small>
    </template>
    <div class="note-tools"><strong>{{ tr('日程 · 本地时间') }}</strong>
      <button type="button" @click="slot">{{ tr('＋ 添加时段') }}</button>
    </div>
    <div v-for="(s,i) in plan.slots" :key="s.id" class="slot-fields">
      <DateField :label="tr('日期')" v-model="s.day" />
      <TimeRange :start="clock(s.start)" :end="endTime(s)" @change="Object.assign(s,$event)" />
      <button :aria-label="tr('移除时段')" @click="plan.slots.splice(i,1)">×</button>
    </div>
    <details>
      <summary>{{ tr('前置任务') }} · {{ plan.dependsOn.length }}</summary>
      <input v-model="search" :placeholder="tr('搜索前置任务')" :aria-label="tr('搜索前置任务')">
      <div class="options">
        <label v-for="t in choices" :key="t.id"><input v-model="plan.dependsOn" type="checkbox" :value="t.id">
          {{ [...t.path.map(id => tree.nodes.get(id).title), t.title].join(' / ') }}</label>
        <small v-if="!choices.length">{{ tr('暂无其他匹配任务') }}</small>
      </div>
    </details>
  </div>
</template>
