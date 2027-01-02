<script setup>
import { useTaskText } from './task-text.mjs'
import { computed } from 'vue'
import { completedGroups } from './completed.mjs'

const tr = useTaskText()

const props = defineProps({ ticket:Object, projects:Map, live:Boolean, writable:Boolean })
defineEmits(['open','reopen'])
const completed = computed(() => completedGroups(props.ticket))
</script>

<template>
  <section v-if="completed.count" class="ticket-completed">
    <div class="dash"></div>
    <div class="between"><b>{{ live?tr('今日完成'):tr('当日完成') }}</b><span class="mono">{{ tr('共 {n} 项',completed.count) }}</span></div>
    <template v-for="line in completed.lines" :key="line.group ? 'g:'+line.group : line.branch ? 'b:'+line.branch : 't:'+line.id">
      <small v-if="line.group" class="receipt-group">{{ projects.get(line.group) ?? line.group }}</small>
      <div v-else class="receipt-line" :style="{ '--depth':line.depth }" :class="{nested:line.depth}">
        <strong v-if="line.branch">{{ line.name }} <small v-if="line.done">{{ tr('✓ 已完成') }}</small></strong>
        <template v-else>
          <label v-if="live && writable" class="check">
            <input type="checkbox" checked :aria-label="tr('重新打开')+' '+line.title" @change="$emit('reopen',line.id)">
          </label>
          <span v-else class="receipt-check">✓</span>
          <button v-if="live" @click="$emit('open',line.id)">{{ line.title }}</button>
          <span v-else>{{ line.title }}</span>
          <small v-if="line.status==='done'">{{ tr('重点') }}</small>
        </template>
      </div>
    </template>
  </section>
</template>

<style>
.receipt-group { display:block; font-weight:600; padding:9px 0 3px; color:#687a67 }
.receipt-line { display:flex; align-items:center; position:relative; gap:6px; margin-left:calc(var(--depth)*13px); padding:3px 0; font-size:13px; overflow-wrap:anywhere }
.receipt-line.nested:before { content:''; position:absolute; top:0; height:50%; left:-9px; width:6px; border-left:1px solid #c8c9b5; border-bottom:1px solid #c8c9b5 }
.receipt-line button { padding:0; flex:1; justify-content:flex-start; text-align:left; font-size:13px; min-height:28px; overflow-wrap:anywhere }
.receipt-line .check { flex:none; width:18px }
.receipt-line small { margin-left:auto; white-space:nowrap; font-size:11px }
.receipt-check { color:var(--green); font-weight:700 }
</style>
