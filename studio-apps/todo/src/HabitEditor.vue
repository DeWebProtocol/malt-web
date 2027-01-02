<script setup>
import { useTaskText, useTaskDate } from './task-text.mjs'
import { onMounted, ref } from 'vue'
import DeleteConfirm from './DeleteConfirm.vue'
import TodoIcon from './TodoIcon.vue'
import { clock } from './planner.mjs'
import { endTime, timeRange } from './schedule.mjs'
import DateField from './DateField.vue'
import TimeRange from './TimeRange.vue'

const tr = useTaskText()
const format = useTaskDate()

const props = defineProps({ item:Object, draft:String, day:String })
const emit = defineEmits(['save','remove','cancel'])
const rule = props.item?.schedule
const title = ref(props.item?.name ?? props.draft ?? '')
const from = ref(rule?.from ?? props.day)
const days = ref(rule?.days.slice() ?? [1,2,3,4,5,6,7])
const presets = { 每天:[1,2,3,4,5,6,7], 工作日:[1,2,3,4,5], 周末:[6,7] }
const start = ref(rule ? clock(rule.start) : '08:00')
const end = ref(rule ? endTime(rule) : '08:30')
const removing = ref(false)
const field = ref()
const error = ref('')
onMounted(()=>field.value?.focus())

function save() {
  try {
    if (!title.value.trim() || !from.value || !days.value.length) throw new Error('请填写名称、起始日期，并选择至少一天。')
    const schedule = { from:from.value, days:[...days.value].sort(), ...timeRange(start.value,end.value) }
    emit('save',{ ...props.item, id:props.item?.id ?? crypto.randomUUID(), dates:props.item?.dates ?? [],
      name:title.value.trim(), goal:days.value.length, schedule })
  } catch (err) { error.value = err.message }
}
</script>
<template>
  <div class="editor habit-editor">
    <strong>{{ item ? tr('修改习惯') : tr('新建习惯') }}</strong>
    <label>{{ tr('习惯名称') }}<input ref="field" v-model="title" maxlength="50" :placeholder="tr('如 散步 20 分钟')" @keydown.enter.prevent="!$event.isComposing && save()"></label>
    <div class="fields">
      <DateField :label="tr('起始日期')" :today="day" v-model="from" />
      <TimeRange v-model:start="start" v-model:end="end" />
    </div>
    <div class="between repeat-heading">
      <strong>{{ tr('每周重复 · {n} 天', days.length) }}</strong>
      <div>
        <button v-for="(pattern,label) in presets" :key="label"
          :aria-pressed="days.length===pattern.length && pattern.every(d=>days.includes(d))"
          @click="days=[...pattern]">{{ tr(label) }}</button>
      </div>
    </div>
    <div class="repeat-days" role="group" :aria-label="tr('重复日期')">
      <button v-for="d in 7" :key="d" :aria-pressed="days.includes(d)"
        @click="days=days.includes(d) ? days.filter(n=>n!==d) : [...days,d]">
        {{ format('2024-01-0'+d,{weekday:'short'}) }}<TodoIcon name="check" :size="15" />
      </button>
    </div>
    <small>{{ tr('按本地时间出现在今日和日程中，每次完成单独记录。') }}</small>
    <p v-if="error" role="alert">{{ tr(error) }}</p>
    <div class="actions">
      <button v-if="item" class="danger" @click="removing=true"><TodoIcon name="trash" :size="15" />{{ tr('删除习惯') }}</button>
      <button @click="emit('cancel')">{{ tr('取消') }}</button>
      <button class="primary" :disabled="!title.trim() || !days.length" @click="save">{{ tr('保存习惯') }}</button>
    </div>
    <DeleteConfirm v-if="removing" kind="习惯" :title="item.name" @cancel="removing=false" @confirm="emit('remove')">
      <p>{{ tr('这个习惯的重复安排和全部打卡记录会一起删除。') }}</p>
    </DeleteConfirm>
  </div>
</template>
<style>
.habit-editor>label { display:grid; gap:5px }
.habit-editor .repeat-heading { flex-wrap:wrap }
.repeat-heading div { display:flex; max-width:100%; flex-wrap:wrap; gap:3px; padding:3px; background:#e9eeeb; border-radius:9px }
.repeat-heading button { min-height:28px; padding:4px 10px; font-size:12px; color:var(--muted) }
.repeat-heading button[aria-pressed=true] { background:white; color:var(--pine); box-shadow:0 1px 4px #163e3520; font-weight:650 }
.repeat-heading button:hover:not(:disabled) { background:#d7e6dc }
.repeat-heading button[aria-pressed=true]:hover:not(:disabled) { background:white; color:var(--green) }
.repeat-days { display:grid; grid-template-columns:repeat(7,minmax(0,1fr)); gap:5px }
.repeat-days button { padding:8px 0; background:white; border:1px solid #d2dcd7; color:var(--muted); font-size:13px; gap:3px }
.repeat-days button[aria-pressed=false] svg { display:none }
.repeat-days button[aria-pressed=false]:hover:not(:disabled) { background:#e8f3ec; border-color:#69a18c; color:var(--pine) }
.repeat-days button[aria-pressed=true] { background:var(--pine); color:white; border-color:var(--pine); font-weight:600 }
.repeat-days button[aria-pressed=true] svg { color:var(--lime) }
.repeat-days button[aria-pressed=true]:hover:not(:disabled) { background:var(--green); border-color:var(--green) }
@media (max-width:540px) {
  .repeat-days { gap:3px }
  .repeat-days button { flex-direction:column; font-size:12px; min-height:54px }
}
</style>
