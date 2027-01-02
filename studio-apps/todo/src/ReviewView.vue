<script setup>
import { useTaskText, useTaskDate } from './task-text.mjs'
import { computed } from 'vue'
import { shift } from './planner.mjs'
import { repeats } from './schedule.mjs'
import TicketHistory from './TicketHistory.vue'

const tr = useTaskText()
const format = useTaskDate()

const props = defineProps({ model:Object, tree:Object, state:Object, writable:Boolean, pending:Number })
const emit = defineEmits(['open','patch','show','ticket'])
const habits = computed(() => props.state.habits.filter(h=>repeats(h,props.model.day) || h.dates.includes(props.model.day)))
const day = computed(() => props.model.day)
const tomorrow = computed(() => shift(day.value,1))
const finished = computed(() => props.tree.leaves.filter(t => t.done && t.completedOn===day.value))
const outstanding = computed(() => props.tree.leaves.filter(t => !t.done && (!t.today || t.today<=day.value) &&
  (props.model.today.includes(t) || t.today && t.today<day.value) && (!t.stage || t.stage==='ready')))
const next = computed(() => props.tree.leaves.filter(t => !t.done && t.today===tomorrow.value))
</script>
<template>
  <div class="review-summary">
    <strong>{{ tr('今日完成 {n} 项', finished.length) }}</strong>
    <button @click="emit('show','habits')">{{ tr('习惯打卡') }} {{ habits.filter(h=>h.dates.includes(day)).length }} / {{ habits.length }} ›</button>
    <button @click="emit('show','inbox')">{{ tr('待整理') }} {{ pending }} ›</button>
  </div>
  <div class="review-columns">
    <TicketHistory :state="state" :tree="tree" :day="day" @ticket="emit('ticket')" />
    <section>
      <h3>{{ tr('今日及之前未完成的重点') }} · {{ outstanding.length }}</h3>
      <div class="paper">
        <div class="day-row" v-for="t in outstanding" :key="t.id">
          <button class="row-name" @click="emit('open',t.id)">{{ t.title }}<small v-if="t.dueDate">{{ tr('{n}截止',format(t.dueDate)) }}</small></button>
          <button v-if="writable && t.today!==day" @click="emit('patch',t,{today:day})">{{ tr('加入今日') }}</button>
          <button v-if="writable" class="soft" @click="emit('patch',t,{today:tomorrow})">{{ tr('明天继续') }}</button>
        </div>
        <p v-if="!outstanding.length" class="empty">{{ tr('没有需要顺延的重点') }}</p>
      </div>
      <h3>{{ tr('明日重点') }} · {{ next.length }}</h3>
      <div v-for="t in next" :key="t.id" class="day-row">
        <button class="row-name" @click="emit('open',t.id)">{{ t.title }}</button>
        <button v-if="writable" @click="emit('patch',t,{today:day})">{{ tr('移回今日') }}</button>
      </div>
      <h3>{{ tr('今日完成') }} · {{ finished.length }}</h3>
      <div v-for="t in finished" :key="t.id" class="day-row">
        <button class="row-name" @click="emit('open',t.id)">✓　{{ t.title }}</button>
      </div>
      <small v-if="!finished.length">{{ tr('只统计有完成日期的任务') }}</small>
    </section>
  </div>
</template>

<style>
.review-columns { display:grid; grid-template-columns:minmax(0,1fr) minmax(295px,36%); gap:24px }
.review-columns > section { grid-area:1/1; min-width:0 }
@container board (max-width:760px) {
  .review-columns { display:block }
}
</style>
