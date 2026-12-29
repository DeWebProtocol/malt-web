<script setup>
import { ref, watch } from 'vue'
import { inboxOf } from './daily.mjs'
import DestinationFields from './DestinationFields.vue'
import TodoIcon from './TodoIcon.vue'

const props = defineProps({ state:Object, tree:Object, view:String, day:String })
const emit = defineEmits(['quick'])
const title = ref('')
const kind = ref('task')
const list = ref(inboxOf(props.state).id)
const parent = ref(null)
const name = ref('')
const goal = ref(3)
const today = ref(props.view === 'today')
watch(() => props.view, view => { today.value = view === 'today' })
watch(() => props.tree, tree => {
  if (parent.value && tree.nodes.get(parent.value)?.listId !== list.value) parent.value = null
})
function submit() {
  if (!title.value.trim()) return
  emit('quick', { title:title.value.trim(), habit:kind.value==='habit', goal:goal.value, listId:list.value,
    parentId:parent.value, name:name.value, today:today.value ? props.day : '' }, () => {
    title.value = name.value = ''
    list.value = inboxOf(props.state).id
    parent.value = null
    kind.value = 'task'
    today.value = props.view === 'today'
  })
}
</script>

<template>
  <div class="capture">
    <div class="entry-line">
      <TodoIcon name="plus" />
      <input v-model="title" :maxlength="kind==='habit'?50:140" aria-label="快速添加" @keydown.enter.prevent="!$event.isComposing && submit()"
        :placeholder="kind==='habit' ? '想养成什么习惯？' : '记下一件事，按回车保存'">
      <button @click="submit" :disabled="!title.trim()">添加 ↵</button>
    </div>
    <div class="capture-options">
      <select v-model="kind" aria-label="记录类型"><option value="task">任务</option><option value="habit">习惯</option></select>
      <template v-if="kind==='task'">
        <DestinationFields compact v-model:list="list" v-model:parent="parent" v-model:name="name" :state="state" :tree="tree" />
        <label v-if="view!=='today'" class="pick-today"><input type="checkbox" v-model="today">加入今日</label>
        <small v-else>加入今日</small>
      </template>
      <select v-else aria-label="每周目标" v-model="goal"><option v-for="n in 7" :key="n" :value="n">每周 {{ n }} 天</option></select>
    </div>
  </div>
</template>
