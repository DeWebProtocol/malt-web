<script setup>
import { useTaskText, listName } from './task-text.mjs'
import { computed, onMounted, ref } from 'vue'
import { estimate } from './planner.mjs'
import { chooseTasks, duration, ticketTasks } from './ticket.mjs'

const tr = useTaskText()

const props = defineProps({ state:Object, tree:Object, day:String, sorting:Boolean, error:String, writable:Boolean })
const emit = defineEmits(['save','cancel'])
const dialog = ref()
const query = ref('')
const date = props.day
const selected = ticketTasks(props.tree,date).map(t => t.id)
const ids = ref([...selected])
const paths = computed(() => {
  const lists = new Map(props.state.lists.map(l => [l.id,listName(l,tr)]))
  return new Map(props.tree.leaves.map(t => [t.id,[lists.get(t.listId), ...t.path.map(id => props.tree.nodes.get(id).title)].join(' / ')]))
})
const options = computed(() => props.tree.leaves.filter(t =>
  (selected.includes(t.id) || (!t.done && t.stage !== 'waiting')) &&
  (paths.value.get(t.id)+' '+t.title).toLowerCase().includes(query.value.trim().toLowerCase())))
const chosen = computed(() => ids.value.map(id => props.tree.nodes.get(id)))
const minutes = computed(() => chosen.value.reduce((m,t) => t.done ? m : m+estimate(t),0))
function move(index, step) {
  const id = ids.value.splice(index,1)[0]
  ids.value.splice(index+step,0,id)
}
onMounted(() => dialog.value.showModal())
</script>

<template>
  <dialog ref="dialog" class="ticket-picker" aria-labelledby="picker-title" @cancel.prevent="emit('cancel')">
    <div class="editor">
      <h2 id="picker-title">{{ sorting ? tr('调整今日顺序') : tr('挑选今日重点') }}</h2>
      <p v-if="error || day!==date" role="alert">{{ error || tr('日期已更新，请重新打开小票。') }}</p>
      <input v-if="!sorting" type="search" v-model="query" :aria-label="tr('筛选任务')" :placeholder="tr('搜索任务或项目')">
      <div class="choices">
        <template v-if="sorting">
          <div v-for="(t,i) in chosen" :key="t.id" class="choice">
            <span>{{ t.title }}<small>{{ paths.get(t.id) }}</small></span>
            <button :aria-label="tr('上移')+' '+t.title" :disabled="i===0" @click="move(i,-1)">↑</button>
            <button :aria-label="tr('下移')+' '+t.title" :disabled="i===chosen.length-1" @click="move(i,1)">↓</button>
          </div>
        </template>
        <template v-else>
          <label v-for="t in options" :key="t.id" class="choice">
            <input type="checkbox" v-model="ids" :value="t.id" :aria-label="t.title">
            <span>{{ t.title }}<small>{{ paths.get(t.id) }}</small></span>
            <small>{{ t.done?tr('已完成'):duration(estimate(t),tr) }}</small>
          </label>
          <p v-if="!options.length" class="empty">{{ query?tr('没有匹配的任务'):tr('还没有可选任务，先添加一件事吧。') }}</p>
        </template>
      </div>
      <div class="actions">
        <small>{{ tr('已选 {n} 项', ids.length) }} · {{ tr('还需 {n}', duration(minutes,tr)) }}</small>
        <button @click="emit('cancel')">{{ tr('取消') }}</button>
        <button class="primary" :disabled="!writable || day!==date" @click="emit('save',chooseTasks(state,tree,date,ids))">{{ sorting?tr('保存顺序'):tr('确认选择') }}</button>
      </div>
    </div>
  </dialog>
</template>

<style>
.todo .ticket-picker { width:min(94vw,500px) }
.ticket-picker .choices { max-height:54dvh; overflow:auto; padding:4px; background:white; border-radius:10px }
.ticket-picker .choice { display:flex; align-items:center; gap:10px; padding:10px 8px; border-bottom:1px solid var(--border) }
.ticket-picker label.choice { cursor:pointer }
.ticket-picker .choice:hover { background:var(--wash) }
.ticket-picker .choice span { flex:1; min-width:0; overflow-wrap:anywhere }
.ticket-picker .choice small { display:block }
.ticket-picker .choice button { font-size:18px; color:var(--green); border:1px solid var(--border) }
.ticket-picker .actions small { margin-right:auto }
.ticket-picker .choice input { width:18px; height:18px; accent-color:var(--green); margin:0 }
</style>
