<script setup>
import { computed, ref } from 'vue'
import { weekOf } from './daily.mjs'
import { shift } from './planner.mjs'
const props = defineProps({ habits:Array, day:String, compact:Boolean, writable:Boolean })
const emit = defineEmits(['toggle','edit','show'])
const offset = ref(0)
const week = computed(() => weekOf(shift(props.day,offset.value*7)))
const count = h => week.value.filter(d => h.dates.includes(d)).length
</script>

<template>
  <section class="habit-panel" :class="{compact}">
    <div v-if="compact" class="between">
      <button @click="emit('show','habits')">习惯　›</button>
      <small>本周</small>
    </div>
    <div v-else class="dayline">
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
        <label v-if="!offset" class="check"><input type="checkbox" :disabled="!writable" :aria-label="'今日打卡'+h.name"
          :checked="h.dates.includes(day)" @change="emit('toggle',h.id,day)"></label>
        <button :disabled="!writable" :aria-label="'修改习惯'+h.name" @click="emit('edit',h.id)">{{ h.name }}</button>
        <span :class="{met:count(h)>=h.goal}">{{ count(h)>=h.goal?'✓ ':'' }}{{ count(h) }} / {{ h.goal }}</span>
      </div>
      <div v-if="!compact" class="week">
        <button v-for="(d,i) in week" :key="d" :disabled="!writable || d>day" :aria-label="h.name+' '+d"
          :aria-pressed="h.dates.includes(d)" :class="{live:d===day}" @click="emit('toggle',h.id,d)">
          <span>{{ '一二三四五六日'[i] }}</span><b>{{ h.dates.includes(d)?'✓':Number(d.slice(-2)) }}</b>
        </button>
      </div>
    </div>
    <button v-if="!habits.length && writable && compact" class="soft" @click="emit('edit',null)">＋ 新建习惯</button>
    <p v-else-if="!habits.length" class="empty">还没有习惯记录</p>
  </section>
</template>
