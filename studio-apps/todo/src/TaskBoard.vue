<script setup>
import { computed, onUnmounted, ref } from 'vue'
import { columns, boardTasks, checklist, columnOf, planBoardMove } from './board.mjs'
import { summary } from './markdown.mjs'
import { openBackground } from './interactions.mjs'
import TodoIcon from './TodoIcon.vue'

const props = defineProps({ tree: Object, today: String, writable: Boolean, filter: String })
const emit = defineEmits(['open', 'move', 'waiting'])
const groups = computed(() => boardTasks(props.tree, props.filter))
const expanded = defineModel('expanded', { required:true })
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

function toggle(id) {
  const next = new Set(expanded.value)
  if (next.has(id)) next.delete(id)
  else next.add(id)
  expanded.value = next
}
function open(id) { emit('open', id) }
function dateLabel(day) { return day === props.today ? '今天' : day.slice(5) }
function protectedLabel(t) {
  if (t.done) return ''
  if (t.blockers.length) return '等待前置任务'
  if (t.stage === 'waiting') return '等待结果'
  if (t.stage === 'review') return '待验收'
  return ''
}
function plan(t, to) {
  return props.writable && t && planBoardMove(t, columnOf(t), to)
}
function canMove(t) { return columns.some(c => plan(t, c.id)) }
function move(t, to) {
  if (plan(t, to)) emit('move', t.id, columnOf(t), to)
  stop()
}
function check(t) {
  // Unchecking a row resumes it in this card, even if it was the only
  // completed row and no other descendant had an explicit doing flag.
  move(t, t.done ? (plan(t, 'doing') ? 'doing' : 'todo') : 'done')
}
function drag(event, t) {
  if (mobile.value || !canMove(t)) {
    event.preventDefault()
    return
  }
  moving.value = { id:t.id, from:columnOf(t) }
  event.dataTransfer.effectAllowed = 'move'
  event.dataTransfer.setData('text/plain', t.id)
}
const dragged = computed(() => {
  if (!moving.value) return
  const t = props.tree.nodes.get(moving.value.id)
  if (t && columnOf(t) === moving.value.from) return t
})
const previews = computed(() => Object.fromEntries(columns.map(c => [c.id, plan(dragged.value,c.id)])))
function enter(event, column) {
  if (!previews.value[column]) return
  event.preventDefault()
  event.dataTransfer.dropEffect = 'move'
  over.value = column
}
function stop() { over.value = ''; moving.value = null }
</script>

<template>
  <button v-if="groups.waiting.length" class="kanban-waiting" @click="emit('waiting')">
    <TodoIcon name="waiting" :size="15" />等待与验收 · {{ groups.waiting.length }} ↗
  </button>
  <div class="kanban">
    <section v-for="c in columns" :key="c.id" :data-column="c.id" :aria-label="c.name" class="lane"
      :class="{target: over===c.id}" @dragover="enter($event,c.id)"
      @dragleave="!$event.currentTarget.contains($event.relatedTarget) && over===c.id && (over='')"
      @drop.prevent="move(dragged,c.id)">
      <h3><i></i>{{ c.name }}<span>{{ groups[c.id].length }}</span></h3>
      <div v-if="dragged?.children.length && c.id!==moving.from" class="batch-preview">
        {{ previews[c.id] ? (previews[c.id].skipped ? '保留 '+previews[c.id].skipped+' 项受限任务' : '整卡移动') : '请先处理前置、等待或验收任务' }}
      </div>
      <article v-for="t in groups[c.id]" :key="t.id" class="work-card" :class="{moving:moving?.id===t.id}"
        :draggable="!mobile && canMove(t)" @dragstart="drag($event,t)" @dragend="stop"
        @click="openBackground($event,open,t.id)">
        <div class="card-head">
          <input v-if="c.id==='doing' && !t.children.length" type="checkbox" :aria-label="'完成'+t.title"
            :disabled="!plan(t,'done')" @change="check(t)">
          <button class="card-title" @click="open(t.id)">{{ t.title }}</button>
          <div v-if="c.id==='doing' && t.children.length" class="card-progress">
            <progress :value="t.finished" :max="t.total" :aria-label="t.title+'完成进度'"></progress>
            <span>{{ t.finished }}/{{ t.total }}</span>
          </div>
          <label v-if="mobile && writable" class="card-move">
            <TodoIcon name="down" :size="17" />
            <select :aria-label="'移动'+t.title" :value="c.id" :disabled="!canMove(t)" @change="move(t,$event.target.value)">
              <option v-for="dest in columns" :key="dest.id" :value="dest.id"
                :disabled="dest.id!==c.id && !plan(t,dest.id)">{{ dest.name }}</option>
            </select>
          </label>
          <template v-if="c.id==='doing'">
            <time v-if="t.dueDate" :datetime="t.dueDate" :title="t.dueDate+' 截止'" :class="{late:t.dueDate<today}">{{ dateLabel(t.dueDate) }}</time>
            <b v-if="t.effective" :class="'rank p'+t.effective">P{{ t.effective }}</b>
          </template>
        </div>
        <p v-if="c.id==='todo' && t.description" class="card-desc">{{ summary(t.description) }}</p>
        <template v-if="c.id==='doing' && t.children.length">
          <div class="card-checklist" :aria-label="t.title+'子任务'" role="group">
            <div v-for="child in checklist(t,expanded)" :key="child.id" class="check-item"
              :style="{ '--indent':child.path.length-t.path.length-1 }"
              @click.stop="openBackground($event,open,child.id)">
              <input type="checkbox" :checked="child.done" :indeterminate="!child.done && child.finished>0"
                :disabled="!plan(child,child.done?'todo':'done')" :aria-label="(child.done?'重新打开':'完成')+child.title"
                @change="check(child)">
              <button class="check-name" :class="{done:child.done}" @click="open(child.id)">{{ child.title }}</button>
              <button v-if="child.children.length" class="check-fold" :aria-expanded="expanded.has(child.id)"
                :aria-label="(expanded.has(child.id)?'折叠':'展开')+child.title" @click="toggle(child.id)">
                {{ child.finished }}/{{ child.total }}<TodoIcon name="down" :size="13" />
              </button>
              <small v-if="protectedLabel(child)" class="check-state">{{ protectedLabel(child) }}</small>
              <time v-else-if="child.dueDate && !child.done" :datetime="child.dueDate" :title="child.dueDate+' 截止'"
                :class="{late:child.dueDate<today}">{{ dateLabel(child.dueDate) }}</time>
              <b v-if="child.effective && !child.done" :class="'rank p'+child.effective">P{{ child.effective }}</b>
            </div>
          </div>
        </template>
      </article>
      <p v-if="!groups[c.id].length" class="lane-empty">{{ previews[c.id] ? '放到这里' : '暂无'+c.name+'任务' }}</p>
    </section>
  </div>
</template>

<style>
.todo .board-filter { max-width:min(40cqi,210px); font-size:13px; min-height:34px; padding:4px 10px; border:1px solid var(--border); border-radius:8px; background:white }
.todo .board-heading>div:has(.board-filter) { display:flex; align-items:center; gap:10px }
.kanban-waiting { color:var(--green); margin-bottom:8px }
.kanban { display:grid; grid-template-columns:minmax(0,1fr) minmax(0,1.38fr) minmax(0,.85fr); gap:12px }
.lane { min-height:325px; border-radius:13px; padding:10px; background:#f3f5f6; --accent:#586977 }
.lane[data-column=doing] { background:#fef6e7; --accent:#a05b0a }
.lane[data-column=done] { background:var(--wash); --accent:var(--green) }
.lane.target { outline:2px dashed var(--accent); outline-offset:-3px }
.lane h3,.card-head,.card-progress,.check-item { display:flex; align-items:center; gap:7px }
.lane h3 { margin:3px 4px 13px; color:var(--accent); font-size:14px; font-weight:650 }
.lane h3 i { width:9px; height:9px; border-radius:50%; background:currentColor }
.lane h3 span { margin-left:auto; font-size:12px; border-radius:20px; padding:1px 8px; background:#ffffffc9 }
.lane-empty { text-align:center; font-size:12px; color:var(--muted); padding:25px 0; border:1px dashed #64787045; border-radius:9px }
.work-card { padding:10px 12px; border:1px solid #162f2315; border-radius:10px; background:white; cursor:pointer; box-shadow:0 2px 3px #153a2806; container:card / inline-size }
.work-card + .work-card { margin-top:9px }
.batch-preview { font-size:12px; color:var(--accent); padding:6px; text-align:center; background:white; border-radius:7px; position:sticky; top:4px; z-index:1 }
.work-card[draggable=true] { cursor:grab }
.work-card:hover { border-color:var(--accent) }
.work-card.moving { opacity:.48 }
.todo .work-card :is(.card-title,.check-name) { display:block; flex:1; text-align:left; padding:2px 0; min-height:23px; overflow-wrap:anywhere; font-size:14px; font-weight:650; background:none }
.todo .work-card .check-name { font-size:13px; font-weight:450; min-height:32px }
.todo .work-card .check-name:hover { color:var(--green); text-decoration:underline }
.work-card .card-desc { color:var(--muted); margin:4px 0 1px; font-size:12px; display:-webkit-box; -webkit-line-clamp:3; -webkit-box-orient:vertical; overflow:hidden; overflow-wrap:anywhere }
.todo .work-card .card-title:has(+ .card-progress),
.todo .work-card .check-name:has(+ .check-fold) { flex:0 1 auto }
.work-card :is(.card-progress,.check-fold) { flex:none; margin-right:auto; color:var(--muted); font:500 11px/1.4 system-ui; font-variant-numeric:tabular-nums; white-space:nowrap }
.card-progress { gap:6px }
.card-progress progress { width:clamp(36px,16cqi,64px); appearance:none; height:5px; border:0; border-radius:5px; overflow:hidden; background:#f2efe9; accent-color:#d58b26 }
.card-checklist { margin-top:6px }
.card-progress progress::-webkit-progress-bar { background:#f2efe9 }
.card-progress progress::-webkit-progress-value { background:#d58b26; border-radius:5px }
.check-item { padding-left:calc(var(--indent) * 12px); min-height:34px }
.check-item + .check-item { border-top:1px solid #f0f2f1 }
.work-card input[type=checkbox] { flex:none; width:16px; height:16px; margin:0 1px; accent-color:var(--green); cursor:pointer }
.work-card input:disabled { cursor:default }
.work-card time,.check-state { font-size:11px; color:var(--muted); white-space:nowrap }
.work-card .late,.work-card .check-state { color:#aa5024 }
.work-card .rank { border-radius:5px; font-size:10px; font-weight:650; padding:2px 5px; color:#375777; background:#eaf2fb; line-height:1.4 }
.work-card .rank.p1 { color:#b0392c; background:#ffeded }
.work-card .rank.p2 { color:#955608; background:#fff3dc }
.work-card .check-fold { padding:0; gap:3px }
.work-card .check-fold[aria-expanded=false] svg { transform:rotate(-90deg) }
.card-move { flex:none; display:grid; position:relative; place-items:center; width:34px; height:34px; border-radius:6px; color:var(--accent); background:#f5f7f6 }
.card-move:focus-within { outline:2px solid var(--accent) }
.card-move select { position:absolute; inset:0; width:100%; height:100%; opacity:0; cursor:pointer }
.doing-label { color:#99570e; background:#fef4df; padding:1px 6px; border-radius:5px; white-space:nowrap }
@container card (max-width:255px) {
  .card-progress progress { display:none }
  .check-item time { display:none }
  .check-item { gap:5px; padding-left:calc(var(--indent) * 6px) }
}
@container board (max-width:620px) {
  .kanban { grid-template-columns:1fr }
  .lane { min-height:0 }
  .lane[data-column=doing] { order:-1 }
  .lane-empty { padding:10px }
  .check-item { min-height:42px }
  .work-card input[type=checkbox] { width:20px; height:20px }
}
</style>
