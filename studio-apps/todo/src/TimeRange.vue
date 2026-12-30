<script setup>
import { ref } from 'vue'
import { clock, parseClock } from './planner.mjs'

const first = ref()
defineExpose({ first })
const start = defineModel('start')
const end = defineModel('end')
defineProps({ optional:Boolean })
function update(event) {
  const value = event.target.value
  if (!value) end.value = ''
  else if (!end.value || (end.value!=='00:00' && end.value<=value)) {
    end.value = clock(Math.min(1440,parseClock(value)+30)%1440)
  }
  start.value = value
}
</script>
<template>
  <label>开始时间<input ref="first" type="time" aria-label="开始时间" :value="start" @input="update"></label>
  <label v-if="start || !optional">结束时间<input type="time" aria-label="结束时间" v-model="end"></label>
</template>
