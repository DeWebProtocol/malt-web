<script setup>
import { computed } from 'vue'
import { destinations, everyday, inboxOf } from './daily.mjs'
import { eligibleParents } from './model.mjs'
const props = defineProps({ state:Object, tree:Object, task:Object, compact:Boolean, projectsOnly:Boolean })
const list = defineModel('list')
const parent = defineModel('parent')
const name = defineModel('name')
const options = computed(() => eligibleParents(props.tree, { height:1, ...props.task, listId:list.value }))
function choose(event) {
  list.value = event.target.value
  parent.value = null
  name.value = ''
}
</script>
<template>
  <label><span>任务归属</span>
    <select aria-label="归属项目" :value="list" @change="choose">
      <template v-if="!projectsOnly">
        <option v-if="!task?.children?.length" :value="everyday">普通事项</option>
        <option v-if="!task?.children?.length || task.listId===inboxOf(state).id" :value="inboxOf(state).id">{{ task?.children?.length ? '未指定项目' : '收集箱 · 待分类' }}</option>
      </template>
      <option v-for="l in destinations(state).slice(1)" :key="l.id" :value="l.id">{{ l.name }}</option>
      <option value="">＋ 新建项目</option>
    </select>
  </label>
  <label v-if="!list"><span>项目名称</span><input v-model="name" aria-label="项目名称" placeholder="项目名称" maxlength="40"></label>
  <label v-else-if="list!==everyday && (list!==inboxOf(state).id || task?.parentId || task?.children?.length) && (options.length || !compact)"><span>上级任务</span>
    <select v-model="parent" aria-label="上级任务">
      <option :value="null">{{ compact ? '选择上级（可选）' : '顶层任务' }}</option>
      <option v-for="node in options" :key="node.id" :value="node.id">{{ [...node.path.map(id => tree.nodes.get(id).title), node.title].join(' / ') }}</option>
    </select>
  </label>
</template>
