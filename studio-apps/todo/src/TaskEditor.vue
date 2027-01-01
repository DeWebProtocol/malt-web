<script setup>
import { useTaskText } from './task-text.mjs'
import { computed, nextTick, onMounted, reactive, ref, watch } from 'vue'
import DeleteConfirm from './DeleteConfirm.vue'
import TodoIcon from './TodoIcon.vue'
import DestinationFields from './DestinationFields.vue'
import { destination, everyday, inboxOf, taskKind } from './daily.mjs'
import PlanFields from './PlanFields.vue'
import { addMinutes, clock } from './planner.mjs'
import { endTime, timeRange } from './schedule.mjs'
import DateField from './DateField.vue'
import TimeRange from './TimeRange.vue'
import { renderNote } from './markdown.mjs'
import { addTasks, buildTree, editTask, moveTask, priorities, removeSubtree } from './model.mjs'
import { changedFields, deletionImpact } from './interactions.mjs'

const tr = useTaskText()
const props = defineProps({ editor: Object, state: Object, tree: Object, inline: Boolean, blocked: Boolean })
const emit = defineEmits(['save', 'cancel', 'draft'])
const editing = props.editor.action === 'edit'
const target = props.tree.nodes.get(props.editor.id)
const name = ref(editing ? target.title : props.editor.follow ? (tr('验收')+' · '+target.title).slice(0,140) : '')
const description = ref(editing ? target.description : '')
const inbox = inboxOf(props.state).id
const originalList = editing && taskKind(target,inbox)==='simple' ? everyday : target?.listId ?? props.editor.listId
const listId = ref(props.editor.promote ? props.editor.projects.find(p=>p.name===target.title)?.id ?? '' : originalList)
const initialSlot = props.editor.slot
const date = ref(editing ? target.today ?? '' : initialSlot?.day ?? props.editor.today ?? '')
const startTime = ref(initialSlot ? clock(initialSlot.start) : '')
const end = ref(initialSlot ? endTime(initialSlot) : '')
watch(date,value=>{ if (!value) startTime.value = end.value = '' })
const parentId = ref(editing ? target.parentId : target?.id ?? null)
const projectName = ref(props.editor.promote ? target.title.slice(0,40) : '')
const priority = ref(editing ? target.priority : parentId.value ? 'inherit' : 0)
const due = ref(editing ? target.dueDate ?? '' : '')
const preview = ref(false)
const removing = ref(false)
const error = ref('')
const field = ref()
const source = editing ? target : props.editor.follow ? {stage:target.stage==='review'?'review':'waiting',
  waitingFor:target.waitingFor || target.title, expected:target.expected,
  followUp:target.followUp || (!target.expected && target.stage!=='review' ? addMinutes(new Date(),1440) : '')} : {}
const plan = reactive({
  doing: !!source.inProgress, completed: !!source.done,
  slots: (source.slots || []).map(s => ({ ...s })),
  dependsOn: [...(source.dependsOn || [])], minutes: source.minutes || '', energy: source.energy || 'auto',
  stage: source.stage || 'ready', waitingFor: source.waitingFor || '', expected: source.expected || '',
  followUp: source.followUp || '', deferred: source.deferred || ''
})
const advanced = ref(editing || !!props.editor.slot || props.editor.follow)
const parent = computed(() => props.tree.nodes.get(parentId.value))
const heading = computed(() => editing ? tr('编辑任务') : target ? tr('拆分「{n}」',target.title) : tr('添加任务'))
const impact = computed(() => deletionImpact(props.tree, target))
function values() {
  return {
    title: name.value, description: description.value, priority: priority.value, startTime:startTime.value, end:end.value,
    listId:listId.value, projectName:projectName.value, parentId: parentId.value, dueDate: due.value || null, today:date.value, ...plan,
    minutes: plan.minutes === '' ? 0 : plan.minutes,
    slots: plan.slots.map(s => ({ ...s })), dependsOn: [...plan.dependsOn]
  }
}
const initial = values()
if (props.editor.organize !== undefined) listId.value = props.editor.organize
const changes = computed(() => changedFields(initial, values()))
const modified = computed(() => Object.keys(changes.value).length > 0)
watch(() => removing.value || modified.value, active => {
  if (props.inline) emit('draft', active)
}, { flush: 'sync' })

function escape() {
  if (removing.value) removing.value = false
  else if (!props.inline || modified.value) emit('cancel')
}
function titleEnter(event) {
  if (event.isComposing) return
  event.preventDefault()
  if (modified.value) save()
}
watch(parentId, id => {
  if (!id && priority.value === 'inherit') priority.value = target?.effective ?? 0
  if (id && !editing && !priority.value) priority.value = 'inherit'
})
onMounted(() => { if (!props.inline) nextTick(() => field.value?.focus()) })

function save() {
  if (props.blocked) return
  error.value = ''
  try {
    if (!name.value.trim()) throw new Error(tr('请填写任务名称。'))
    const scheduled = date.value || due.value || plan.slots.length || plan.doing || plan.completed || plan.stage!=='ready'
    const simple = listId.value===inbox && !parentId.value && !target?.children?.length && scheduled
    const [base, project] = destination(props.state,simple ? everyday : listId.value,projectName.value)
    const slots = plan.slots.map(s => ({ ...s }))
    if (date.value && startTime.value) {
      slots.unshift({ id:crypto.randomUUID(), day:date.value, ...timeRange(startTime.value,end.value) })
    }
    if (editing) {
      const patch = { ...changes.value }
      delete patch.startTime
      delete patch.end
      if (startTime.value) patch.slots = slots
      if (initial.today && initial.slots.length===1 && initial.slots[0].day===initial.today && slots.length===1) {
        if (patch.today && !patch.slots) patch.slots = [{ ...slots[0],day:patch.today }]
        else if (patch.slots && !('today' in patch)) patch.today = slots[0].day
      }
      if ('title' in patch) patch.title = name.value.trim().replace(/[\r\n]+/g, ' ')
      if (patch.stage && patch.stage !== 'waiting') patch.followUp = patch.expected = ''
      if (patch.stage === 'ready') patch.waitingFor = ''
      const updated = changedFields(initial, patch)
      if (!Object.keys(updated).length) return emit('cancel')
      const moved = moveTask(base, target.id, parentId.value, project)
      delete updated.parentId
      delete updated.listId
      delete updated.projectName
      const next = editTask(moved, target.id, updated)
      if ((updated.doing || updated.completed) && buildTree(next.tasks).nodes.get(target.id).blockers.length) {
        throw new Error(tr('请先完成前置任务。'))
      }
      return emit('save', next, target.id)
    }
    const fields = { title: name.value.trim(), priority: priority.value, dueDate: due.value || null, parentId: parentId.value }
    const extra = { ...plan, slots, dependsOn: [...plan.dependsOn],
      minutes: plan.minutes === '' ? 0 : plan.minutes }
    if (extra.stage !== 'waiting') extra.followUp = extra.expected = ''
    if (extra.stage === 'ready') extra.waitingFor = ''
    if (date.value) extra.today = date.value
    let origin = props.editor.promote ? moveTask(base,target.id,null,project) : base
    if (props.editor.follow && !target.children.length) origin = editTask(origin,target.id,
      {stage:'ready',doing:false,waitingFor:'',expected:'',followUp:'',today:''})
    const state = addTasks(origin, { ...fields, listId: project })
    if (props.editor.onBoard && project===everyday) extra.onBoard = true
    if (advanced.value || extra.today || extra.onBoard) {
      state.tasks = state.tasks.map((t,i) => i < props.state.tasks.length ? t : { ...t, ...extra,
        slots: extra.slots.map(s => ({ ...s, id: crypto.randomUUID() })) })
      if (extra.doing) {
        const { nodes } = buildTree(state.tasks)
        if (state.tasks.slice(props.state.tasks.length).some(t => nodes.get(t.id).blockers.length)) {
          throw new Error(tr('请先完成前置任务。'))
        }
      }
    }
    emit('save', state, state.tasks[props.state.tasks.length].id)
  } catch (err) {
    error.value = err.message
  }
}
</script>

<template>
  <section class="editor" :class="{ inline }" @keydown.esc.stop.prevent="escape">
    <div v-if="!inline" class="editor-head">
      <strong>{{ heading }}</strong>
      <button v-if="editing" class="danger" :disabled="blocked" @click="removing = true"><TodoIcon name="trash" :size="15" />{{ tr('删除') }}</button>
    </div>
    <DeleteConfirm v-if="removing" :kind="taskKind(target,inbox)==='inbox' ? tr('收集箱事项') : tr('任务')"
      :title="target.title" :blocked="blocked" :references="impact.references" @cancel="removing=false"
      @confirm="emit('save', removeSubtree(state, target.id))">
      <p v-if="impact.descendants">{{ tr('同时删除 {n} 个子任务。', impact.descendants) }}</p>
      <p v-if="modified">{{ tr('尚未保存的修改也会丢失。') }}</p>
      <p v-else>{{ tr('删除后可在底部提示中恢复。') }}</p>
    </DeleteConfirm>
    <div v-if="editing" class="editor-head">
      <textarea v-if="inline" ref="field" v-model="name" rows="1" :aria-label="tr('任务名称')" maxlength="140" class="edit-title"
        :placeholder="tr('任务名称')" @keydown.enter="titleEnter" />
      <input v-else ref="field" v-model="name" :aria-label="tr('任务名称')" maxlength="140"
        @keydown.enter="titleEnter" />
      <button v-if="inline" class="danger" :disabled="blocked" @click="removing = true"><TodoIcon name="trash" :size="15" />{{ tr('删除') }}</button>
    </div>
    <textarea v-else ref="field" v-model="name" rows="3" maxlength="6000" :aria-label="tr('每行一个任务')"
      :placeholder="tr('每行一项，可粘贴多行。例如「检查手机登录 p1」')" @keydown.ctrl.enter.prevent="save" @keydown.meta.enter.prevent="save"></textarea>
    <template v-if="editing">
      <slot />
      <div class="note-tools">
        <strong>{{ tr('Markdown 正文') }}</strong>
        <small>{{ description.length }} / 2000</small>
        <button type="button" :aria-pressed="preview" @click="preview = !preview">{{ preview ? tr('继续编辑') : tr('预览') }}</button>
      </div>
      <div v-if="preview" class="markdown" v-html="renderNote(description)"></div>
      <textarea v-else v-model="description" rows="4" :aria-label="tr('Markdown 正文')" maxlength="2000"
        :placeholder="tr('用 Markdown 记录目标、思路和进展…')" @keydown.ctrl.enter.prevent="save" @keydown.meta.enter.prevent="save"></textarea>
    </template>
    <div class="fields">
      <label v-if="editor.promote">{{ tr('拆分后归入项目') }}
        <select v-model="listId" :aria-label="tr('拆分后归入项目')">
          <option value="">{{ tr('新建项目') }}</option>
          <option v-for="p in editor.projects" :key="p.id" :value="p.id">{{ p.name }}</option>
        </select>
      </label>
      <label v-if="editor.promote && !listId">{{ tr('项目名称') }}<input v-model="projectName" maxlength="40"></label>
      <DestinationFields v-if="editing || !target" :projects-only="!editing && editor.projectView" v-model:list="listId" v-model:parent="parentId"
        v-model:name="projectName" :state="state" :tree="tree" :task="editing ? target : null" />
      <label>{{ tr('优先级') }}
        <select v-model="priority">
          <option v-if="parent" value="inherit">{{ tr('跟随上级') }} · {{ tr(priorities[parent.effective]) }}</option>
          <option v-for="p in [1,2,3,0]" :key="p" :value="p">{{ tr(priorities[p]) }}</option>
        </select>
      </label>
      <DateField v-if="!editing || !target.children.length" :label="tr('执行日期')" optional v-model="date" />
      <TimeRange v-if="date && (!editing || !source.slots?.length)" optional v-model:start="startTime" v-model:end="end" />
      <DateField :label="tr('截止日期')" optional v-model="due" />
    </div>
    <button v-if="!advanced" @click="advanced = true">＋ {{ tr('排期、等待或前置任务') }}</button>
    <PlanFields v-if="advanced" :date="date" :tree="tree" :target="editing ? target : null" :plan="plan" :branch="editing && !!target.children.length" />
    <p v-if="error" role="alert">{{ error }}</p>
    <div v-if="!inline || modified || blocked" class="actions">
      <button @click="emit('cancel')">{{ inline ? tr('取消修改') : tr('取消') }}</button>
      <button class="primary" :disabled="blocked || (editing && !modified) || !name.trim()" @click="save">{{ editing ? tr('保存') : target ? tr('添加子任务') : tr('添加') }}</button>
    </div>
  </section>
</template>
