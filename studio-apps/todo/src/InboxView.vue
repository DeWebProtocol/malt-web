<script setup>
import { openBackground } from './interactions.mjs'
import { summary } from './markdown.mjs'
import TodoIcon from './TodoIcon.vue'

defineProps({ groups:Object, projects:Array, writable:Boolean, day:String })
const emit = defineEmits(['open','organize','patch','finish','file'])
const tab = defineModel('tab', { default:'pending' })
const tabs = { pending:'待整理', planned:'已安排', done:'已完成' }
</script>
<template>
  <div class="dayline">
    <div><button v-for="(label,id) in tabs" :key="id" :aria-pressed="tab===id" @click="tab=id">{{ label }} {{ groups[id].length }}</button></div>
    <small>按顶层任务整理，子任务随父任务移动</small>
  </div>
  <div class="paper">
    <div v-for="t in groups[tab]" :key="t.id" class="day-row clickable" @click="openBackground($event,id=>emit('open',id),t.id)">
      <label v-if="!t.children.length" class="check">
        <input type="checkbox" :checked="t.done" :aria-label="(t.done?'重新打开':'完成')+t.title"
          :disabled="!writable || (!t.done && (!!t.blockers.length || t.stage==='waiting'))" @change="emit('finish',t)">
      </label>
      <button v-else class="fold" :aria-label="'查看子任务'+t.title" @click="emit('open',t.id)"><TodoIcon name="tasks" /></button>
      <button class="row-name" @click="emit('open',t.id)">
        <strong :class="{done:t.done}">{{ t.title }}</strong>
        <small v-if="t.children.length">子任务 {{ t.finished }} / {{ t.total }}</small>
        <small v-else-if="t.stage==='waiting' || t.stage==='review'">{{ t.stage==='waiting'?'等待结果':'待验收' }}</small>
        <small v-else-if="t.today && t.today>=day && !t.done">{{ t.today===day?'今日重点':t.today+' 继续' }}</small>
        <small v-else-if="t.inProgress">进行中</small>
        <small v-else-if="t.slots?.length">{{ t.slots.at(-1).day }} 已排期</small>
        <small v-else-if="t.description || t.dueDate">{{ t.dueDate || summary(t.description) }}</small>
      </button>
      <template v-if="writable">
        <button v-if="!t.children.length && !t.done && t.today!==day && (!t.stage || t.stage==='ready')" class="soft" @click="emit('patch',t,{today:day})">＋ 今日</button>
        <select v-if="projects.length" :aria-label="'移动'+t.title+'到项目'" value=""
          @change="emit('file',t,$event.target.value); $event.target.value=''">
          <option value="" disabled>移入项目</option>
          <option v-for="p in projects" :value="p.id" :key="p.id">{{ p.name }}</option>
        </select>
        <button class="outline" @click="emit('organize',t.id)">整理</button>
      </template>
    </div>
    <p v-if="!groups[tab].length" class="empty">{{ tab==='pending' ? '收集箱已清空，想到什么可以随时记下。' : '暂时没有'+tabs[tab]+'的任务。' }}</p>
  </div>
</template>
