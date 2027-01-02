<script setup>
import { useTaskText } from './task-text.mjs'
import { openBackground } from './interactions.mjs'
import { summary } from './markdown.mjs'
import { everyday } from './daily.mjs'

const tr = useTaskText()

defineProps({ items:Array, projects:Array, writable:Boolean, day:String, embedded:Boolean })
const emit = defineEmits(['open','organize','file'])
</script>
<template>
  <h3 v-if="embedded">{{ tr('收集箱 · 待分配 {n}',items.length) }}</h3>
  <div v-else class="dayline"><strong>{{ tr('待分类') }} · {{ items.length }}</strong><small>{{ tr('一次做完，或放进项目继续拆分') }}</small></div>
  <div class="paper">
    <div v-for="t in items" :key="t.id" class="day-row clickable" @click="openBackground($event,id=>emit('open',id),t.id)">
      <button class="row-name" @click="emit('open',t.id)">
        <strong>{{ t.title }}</strong><small v-if="t.description">{{ summary(t.description) }}</small>
      </button>
      <template v-if="writable">
        <button class="soft" @click="emit('file',t,everyday,day)">{{ tr('今天做') }}</button>
        <button @click="emit('file',t,everyday)">{{ tr('普通事项') }}</button>
        <select :aria-label="tr('移动「{n}」到项目', t.title)" value=""
          @change="emit('organize',t.id,$event.target.value); $event.target.value=''">
          <option value="" disabled>{{ tr('项目任务') }}</option>
          <option v-for="p in projects" :value="p.id" :key="p.id">{{ p.name }}</option>
          <option value="new">{{ tr('＋ 新建项目') }}</option>
        </select>
      </template>
    </div>
    <p v-if="!items.length" class="empty">{{ tr('收集箱已清空，想到什么可以随时记下。') }}</p>
  </div>
</template>
