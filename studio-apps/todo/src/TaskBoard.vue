<script setup>
import { computed, onUnmounted, ref } from 'vue'
import { columns, boardTasks, boardRows, planBoardMove } from './board.mjs'
import { openBackground } from './interactions.mjs'
import TodoIcon from './TodoIcon.vue'

const props = defineProps({ tree: Object, lists: Array, today: String, writable: Boolean, filter: String })
const emit = defineEmits(['open', 'move', 'waiting'])
const groups = computed(() => boardTasks(props.tree, props.filter))
const names = computed(() => new Map(props.lists.map(l => [l.id, l.name])))
const collapsed = ref({ todo: new Set(), doing: new Set(), done: new Set() })
const lanes = computed(() => columns.map(c => ({
  ...c, rows: boardRows(props.tree, groups.value[c.id], collapsed.value[c.id])
})))
function toggle(column, id) {
  const hidden = collapsed.value[column]
  if (hidden.has(id)) hidden.delete(id)
  else hidden.add(id)
}
const moving = ref(null)
const over = ref('')
const mobileLayout = window.matchMedia('(max-width: 680px), (hover: none) and (pointer: coarse)')
const mobile = ref(mobileLayout.matches)
function updateLayout() {
  stop()
  mobile.value = mobileLayout.matches
}
mobileLayout.addEventListener('change', updateLayout)
onUnmounted(() => mobileLayout.removeEventListener('change', updateLayout))
function open(id) { emit('open', id) }
function plan(t, from, to) {
  return props.writable && planBoardMove(t, from, to)
}
function canDrag(t, from) {
  return !mobile.value && columns.some(c => plan(t, from, c.id))
}
function move(id, from, to) {
  const task = props.tree.nodes.get(id)
  if (plan(task, from, to)) {
    emit('move', id, from, to)
    for (const parent of task.path) collapsed.value[to].delete(parent)
    if (task.children.length) collapsed.value[to].delete(id)
  }
  stop()
}
function drag(event, task, from) {
  if (!canDrag(task, from)) {
    event.preventDefault()
    return
  }
  moving.value = { id: task.id, from }
  event.dataTransfer.effectAllowed = 'move'
  event.dataTransfer.setData('text/plain', task.id)
}
const previews = computed(() => {
  if (!moving.value) return {}
  const { id, from } = moving.value
  const t = props.tree.nodes.get(id)
  return Object.fromEntries(columns.map(c => [c.id, plan(t, from, c.id)]))
})
function preview(p) {
  return '移动 ' + p.changes.size + ' 项' + (p.otherLane ? '，含其他列 ' + p.otherLane + ' 项' : '') +
    (p.skipped ? '，跳过 ' + p.skipped + ' 项' : '')
}
function enter(event, column) {
  if (!previews.value[column]) return
  event.preventDefault()
  event.dataTransfer.dropEffect = 'move'
  over.value = column
}
function stop() { over.value = ''; moving.value = null }
</script>
<template>
  <div v-if="groups.waiting.length" class="kanban-tools">
    <button @click="emit('waiting')">
      <TodoIcon name="waiting" :size="15" />等待与验收 · {{ groups.waiting.length }} ↗
    </button>
  </div>
  <div class="kanban">
    <section v-for="c in lanes" :key="c.id" :data-column="c.id" :aria-label="c.name" class="lane"
      :class="{target: over===c.id}" @dragover="enter($event,c.id)"
      @dragleave="!$event.currentTarget.contains($event.relatedTarget) && over===c.id && (over='')"
      @drop.prevent="moving && move(moving.id,moving.from,c.id)">
      <h3><i></i>{{ c.name }}<span>{{ groups[c.id].length }}</span></h3>
      <div v-if="previews[c.id] && tree.nodes.get(moving.id)?.children.length" class="batch-preview">{{ preview(previews[c.id]) }}</div>
      <template v-for="t in c.rows" :key="t.id">
        <div v-if="t.children.length" class="group-card"
          :style="{ '--depth':t.path.length }"
          :class="{ moving: moving?.id===t.id && moving.from===c.id, folded:collapsed[c.id].has(t.id) }"
          :draggable="canDrag(t,c.id)" @dragstart="drag($event,t,c.id)" @dragend="stop"
          @click="openBackground($event,open,t.id)">
          <button class="fold" :aria-label="(collapsed[c.id].has(t.id)?'展开':'折叠')+t.title"
            :aria-expanded="!collapsed[c.id].has(t.id)" @click="toggle(c.id,t.id)">
            <TodoIcon name="down" :size="15" />
          </button>
          <button class="group-title" @click="open(t.id)">{{ t.title }}</button>
          <small :title="'已完成 '+t.finished+' / '+t.total+' 项'">{{ t.finished }}/{{ t.total }}</small>
          <TodoIcon v-if="canDrag(t,c.id)" name="grip" :size="17" />
          <select v-if="mobile && writable" :aria-label="'整组移动'+t.title" value=""
            :disabled="!columns.some(dest => plan(t,c.id,dest.id))"
            @change="move(t.id,c.id,$event.target.value); $event.target.value=''">
            <option disabled value="">整组移动</option>
            <template v-for="dest in columns" :key="dest.id">
              <option v-if="plan(t,c.id,dest.id)" :value="dest.id">
                {{ dest.name }} · {{ preview(plan(t,c.id,dest.id)) }}
              </option>
            </template>
          </select>
        </div>
        <article v-else class="work-card" :style="{ '--depth':t.path.length }"
          :class="{moving:moving?.id===t.id}" :draggable="canDrag(t,c.id)"
          @dragstart="drag($event,t,c.id)" @dragend="stop" @click="openBackground($event,open,t.id)">
          <div class="card-source">
            <span>{{ names.get(t.listId) }}</span>
            <b v-if="t.effective && !t.done" :class="'p'+t.effective">P{{ t.effective }}</b>
          </div>
          <button class="card-title" :class="{done:t.done}" @click="open(t.id)">{{ t.title }}</button>
          <button v-if="!t.done && t.blockers.length" class="blocker" @click="open(t.blockers[0])">
            等待 · {{ tree.nodes.get(t.blockers[0]).title }} ↗
          </button>
          <footer v-if="t.dueDate || (mobile && writable)">
            <time v-if="t.dueDate" :datetime="t.dueDate" :class="{late:!t.done && t.dueDate<today}">
              {{ t.dueDate===today?'今天':t.dueDate.slice(5) }}截止
            </time>
            <select v-if="mobile && writable" :aria-label="t.title+'的状态'" :value="c.id" :disabled="!!t.blockers.length && c.id==='todo'"
              @change="move(t.id,c.id,$event.target.value)">
              <option v-for="dest in columns" :key="dest.id" :value="dest.id"
                :disabled="dest.id!==c.id && !plan(t,c.id,dest.id)">{{ dest.name }}</option>
            </select>
          </footer>
        </article>
      </template>
      <p v-if="!groups[c.id].length">{{ previews[c.id] ? '放到这里' : '暂无'+c.name+'任务' }}</p>
    </section>
  </div>
</template>
<style>
.kanban-tools,.lane h3,.card-source,.work-card footer { display:flex; align-items:center; gap:7px }
.kanban-tools { flex-wrap:wrap; justify-content:space-between; margin:12px 0 }
.todo .board-filter { max-width:min(40cqi,210px); font-size:13px; min-height:34px; padding:4px 10px; border:1px solid var(--border); border-radius:8px; background:white }
.todo .board-heading>div:has(.board-filter) { display:flex; align-items:center; gap:10px }
.kanban-tools button { color:var(--green) }
.kanban { display:grid; grid-template-columns:repeat(3,minmax(0,1fr)); gap:12px }
.lane { min-height:325px; border-radius:13px; padding:10px; background:#f3f5f6; --accent:#697986 }
.lane[data-column=doing] { background:#fef6e7; --accent:#a05b0a }
.lane[data-column=done] { background:var(--wash); --accent:var(--green) }
.lane.target { outline:2px dashed var(--accent); outline-offset:-3px }
.lane h3 { margin:3px 4px 13px; color:var(--accent); font-size:14px; font-weight:650 }
.lane h3 i { width:9px; height:9px; border-radius:50%; background:currentColor }
.lane h3 span { margin-left:auto; font-size:12px; border-radius:20px; padding:1px 8px; background:#ffffffc9 }
.lane p { text-align:center; font-size:12px; color:var(--muted); padding:25px 0; border:1px dashed #64787045; border-radius:9px }
.work-card { padding:12px; border:1px solid #162f2315; border-radius:10px; background:white; cursor:pointer; box-shadow:0 2px 3px #153a2806 }
.group-card,.work-card { margin-left:calc(var(--depth) * 9px); margin-top:8px }
.group-card { display:flex; align-items:center; gap:3px; border-radius:8px; padding:2px 4px; color:var(--accent); cursor:pointer; background:#ffffff90 }
.group-card[draggable=true],.group-card[draggable=true] .group-title { cursor:grab }
.group-card.moving { opacity:.5 }
.group-card:hover { background:#fff }
.group-card .group-title { flex:1; font-weight:650; font-size:13px; text-align:left; justify-content:flex-start; overflow-wrap:anywhere; padding:3px; min-height:30px }
.group-card .fold { padding:4px; flex:none; min-height:30px }
.group-card.folded .fold svg { transform:rotate(-90deg) }
.group-card small { padding:0 3px; flex:none; font-variant-numeric:tabular-nums }
.group-card select { width:84px; min-height:36px; border:1px solid #d8e0dc; color:inherit; background:white; border-radius:7px; font-size:12px }
.batch-preview { font-size:12px; color:var(--accent); padding:6px; text-align:center; background:white; border-radius:7px; position:sticky; top:4px }
.work-card[draggable=true] { cursor:grab }
.work-card:hover { border-color:var(--accent) }
.work-card.moving { opacity:.48 }
.card-source,.work-card time { font-size:11px; color:var(--muted) }
.card-source span { overflow:hidden; white-space:nowrap; text-overflow:ellipsis }
.card-source b { margin-left:auto }
.card-source b.p1,.work-card .late { color:#b0392c }
.todo .work-card .card-title,.todo .work-card .blocker { display:block; text-align:left; width:100%; overflow-wrap:anywhere; padding:6px 0; font-size:14px; font-weight:620; background:none }
.todo .work-card .blocker { font-size:12px; font-weight:450; color:#935218; min-height:0 }
.work-card footer { flex-wrap:wrap; justify-content:space-between }
.todo .work-card select { margin-left:auto; width:auto; min-height:38px; font-size:14px; border:1px solid #d8e0dc; border-radius:7px; padding:3px 8px; color:var(--accent); cursor:pointer; background:#fafbf9 }
.todo .work-card select:disabled { cursor:default }
.doing-label { color:#99570e; background:#fef4df; padding:1px 6px; border-radius:5px; white-space:nowrap }
@container board (max-width:620px) {
  .kanban { grid-template-columns:1fr }
  .lane { min-height:0 }
  .lane[data-column=doing] { order:-1 }
  .lane p { padding:10px }
}
</style>
