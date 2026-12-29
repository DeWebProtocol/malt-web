<script setup>
import { onMounted, ref } from 'vue'
import { clock } from './planner.mjs'
import { endTime, timeRange } from './schedule.mjs'
import TimeRange from './TimeRange.vue'

const props = defineProps({ item:Object, draft:String, day:String })
const emit = defineEmits(['save','remove','cancel'])
const rule = props.item?.schedule
const title = ref(props.item?.name ?? props.draft ?? '')
const from = ref(rule?.from ?? props.day)
const days = ref(rule?.days.slice() ?? [1,2,3,4,5,6,7])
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
    <strong>{{ item ? '修改习惯' : '新建习惯' }}</strong>
    <template v-if="!removing">
      <label>习惯名称<input ref="field" v-model="title" maxlength="50" placeholder="如 散步 20 分钟" @keydown.enter.prevent="!$event.isComposing && save()"></label>
      <div class="fields">
        <label>起始日期<input type="date" v-model="from"></label>
        <TimeRange v-model:start="start" v-model:end="end" />
      </div>
      <div class="between"><strong>每周重复</strong><div>
        <button @click="days=[1,2,3,4,5,6,7]">每天</button>
        <button @click="days=[1,2,3,4,5]">工作日</button>
        <button @click="days=[6,7]">周末</button>
      </div></div>
      <div class="repeat-days">
        <button v-for="d in 7" :key="d" :aria-pressed="days.includes(d)"
          @click="days=days.includes(d) ? days.filter(n=>n!==d) : [...days,d]">周{{ ' 一二三四五六日'[d] }}</button>
      </div>
      <small>按本地时间出现在今日和日程中，每次完成单独记录。</small>
      <p v-if="error" role="alert">{{ error }}</p>
      <div class="actions">
        <button v-if="item" class="danger" @click="removing=true">删除习惯</button>
        <button @click="emit('cancel')">取消</button>
        <button class="primary" :disabled="!title.trim() || !days.length" @click="save">保存习惯</button>
      </div>
    </template>
    <template v-else>
      <p>删除这个习惯和全部打卡记录？</p>
      <div class="actions"><button @click="removing=false">取消</button>
        <button class="danger" @click="emit('remove')">确认删除</button>
      </div>
    </template>
  </div>
</template>
<style>
.habit-editor>label { display:grid; gap:5px }
.repeat-days { display:grid; grid-template-columns:repeat(7,1fr); gap:4px }
.repeat-days button { padding:4px 0; background:white; font-size:12px }
.repeat-days button[aria-pressed=true] { background:var(--pine); color:white }
</style>
