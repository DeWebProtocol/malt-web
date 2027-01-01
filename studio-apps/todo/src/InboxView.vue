<script setup>
import { openBackground } from './interactions.mjs'
import { summary } from './markdown.mjs'
import { everyday } from './daily.mjs'

defineProps({ items:Array, projects:Array, writable:Boolean, day:String, embedded:Boolean })
const emit = defineEmits(['open','organize','file'])
</script>
<template>
  <h3 v-if="embedded">收集箱 · {{ items.length }} 项待分配</h3>
  <div v-else class="dayline"><strong>待分类 · {{ items.length }}</strong><small>一次做完，或放进项目继续拆分</small></div>
  <div class="paper">
    <div v-for="t in items" :key="t.id" class="day-row clickable" @click="openBackground($event,id=>emit('open',id),t.id)">
      <button class="row-name" @click="emit('open',t.id)">
        <strong>{{ t.title }}</strong><small v-if="t.description">{{ summary(t.description) }}</small>
      </button>
      <template v-if="writable">
        <button class="soft" @click="emit('file',t,everyday,day)">今天做</button>
        <button @click="emit('file',t,everyday)">普通事项</button>
        <select :aria-label="'移动'+t.title+'到项目'" value=""
          @change="emit('organize',t.id,$event.target.value); $event.target.value=''">
          <option value="" disabled>项目任务</option>
          <option v-for="p in projects" :value="p.id" :key="p.id">{{ p.name }}</option>
          <option value="new">＋ 新建项目</option>
        </select>
      </template>
    </div>
    <p v-if="!items.length" class="empty">收集箱已清空，想到什么可以随时记下。</p>
  </div>
</template>
