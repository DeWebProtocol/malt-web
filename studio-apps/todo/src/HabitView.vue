<script setup>
import { computed, ref } from 'vue'
import { weekOf } from './daily.mjs'
import { shift } from './planner.mjs'
import { scheduleLabel, repeats } from './schedule.mjs'
const props = defineProps({ habits:Array, day:String, writable:Boolean })
const emit = defineEmits(['toggle','edit'])
const offset = ref(0)
const week = computed(() => weekOf(shift(props.day,offset.value*7)))
const count = h => week.value.filter(d => h.dates.includes(d)).length
</script>

<template>
  <section class="habit-panel">
    <div class="dayline">
      <div>
        <button aria-label="上周" @click="offset--">‹</button>
        <button @click="offset=0">{{ offset ? '回本周' : '本周' }}</button>
        <button aria-label="下一周" :disabled="!offset" @click="offset++">›</button>
      </div>
      <strong>{{ week[0].replaceAll('-','.') }} – {{ week[6].slice(5).replace('-','.') }}</strong>
      <small>点击日期打卡或补记，再点一次取消</small>
    </div>
    <div v-for="h in habits" :key="h.id" class="habit">
      <div class="habit-name">
        <button :disabled="!writable" :aria-label="'修改习惯'+h.name" @click="emit('edit',h.id)">{{ h.name }}<small>{{ scheduleLabel(h) }}</small></button>
        <span :class="{met:count(h)>=h.goal}">{{ count(h)>=h.goal?'✓ ':'' }}{{ count(h) }} / {{ h.goal }}</span>
      </div>
      <div class="week">
        <button v-for="(d,i) in week" :key="d" :disabled="!writable || d>day" :aria-label="h.name+' '+d"
          :aria-pressed="h.dates.includes(d)" :class="{live:d===day,scheduled:repeats(h,d)}" @click="emit('toggle',h.id,d)">
          <span>{{ '一二三四五六日'[i] }}</span><b>{{ h.dates.includes(d)?'✓':Number(d.slice(-2)) }}</b>
        </button>
      </div>
    </div>
    <p v-if="!habits.length" class="empty">还没有习惯记录</p>
  </section>
</template>
<style>
.habit-name button { flex-wrap:wrap; min-width:0 }
.habit-name button small { text-align:left }
.week button.scheduled:not([aria-pressed=true]) { box-shadow:inset 0 -3px #81ad9a }
</style>
