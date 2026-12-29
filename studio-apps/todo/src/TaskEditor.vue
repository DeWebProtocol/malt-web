<script setup>
import { computed, nextTick, onMounted, reactive, ref, watch } from 'vue'
import PlanFields from './PlanFields.vue'
import { renderNote } from './markdown.mjs'
import { addTasks, editTask, eligibleParents, priorities, removeSubtree } from './model.mjs'

const props = defineProps({ editor: Object, state: Object, tree: Object })
const emit = defineEmits(['save', 'cancel'])
const editing = props.editor.action === 'edit'
const target = props.tree.nodes.get(props.editor.id)
const name = ref(editing ? target.title : '')
const description = ref(editing ? target.description : '')
const listId = ref(target?.listId ?? props.editor.listId)
const parentId = ref(editing ? target.parentId : target?.id ?? null)
const priority = ref(editing ? target.priority : parentId.value ? 'inherit' : 0)
const due = ref(editing ? target.dueDate ?? '' : '')
const preview = ref(false)
const removing = ref(false)
const error = ref('')
const field = ref()
const source = editing ? target : {}
const plan = reactive({
  slots: (props.editor.slot ? [props.editor.slot] : source.slots || []).map(s => ({ ...s })),
  dependsOn: [...(source.dependsOn || [])], minutes: source.minutes || '', energy: source.energy || 'auto',
  stage: source.stage || 'ready', waitingFor: source.waitingFor || '', expected: source.expected || '',
  followUp: source.followUp || '', deferred: source.deferred || ''
})
const advanced = ref(editing || !!props.editor.slot)
const parent = computed(() => props.tree.nodes.get(parentId.value))
const parents = computed(() => editing ? eligibleParents(props.tree, target) : [])
const heading = editing ? '编辑任务' : target ? '拆分「' + target.title + '」' : '添加任务'
watch(parentId, id => {
  if (!id && priority.value === 'inherit') priority.value = target.effective
})
onMounted(() => nextTick(() => field.value?.focus()))

function save() {
  try {
    if (!name.value.trim()) throw new Error('请填写任务名称。')
    const fields = { title: name.value.trim(), priority: priority.value, dueDate: due.value || null, parentId: parentId.value }
    const extra = { ...plan, slots: plan.slots.map(s => ({ ...s })), dependsOn: [...plan.dependsOn],
      minutes: plan.minutes === '' ? 0 : plan.minutes }
    if (extra.stage !== 'waiting') extra.followUp = extra.expected = ''
    if (extra.stage === 'ready') extra.waitingFor = ''
    if (props.editor.today && !editing) extra.today = props.editor.today
    const state = editing
      ? editTask(props.state, target.id, { ...fields, ...extra, description: description.value })
      : addTasks(props.state, { ...fields, listId: listId.value })
    if (!editing && (advanced.value || extra.today)) {
      state.tasks = state.tasks.map((t,i) => i < props.state.tasks.length ? t : { ...t, ...extra,
        slots: extra.slots.map(s => ({ ...s, id: crypto.randomUUID() })) })
    }
    emit('save', state, editing ? target.id : state.tasks[props.state.tasks.length].id)
  } catch (err) {
    error.value = err.message
  }
}
</script>

<template>
  <section class="editor" @keydown.esc.stop="emit('cancel')">
    <strong>{{ heading }}</strong>
    <template v-if="removing">
      <p>删除此任务{{ target.children.length ? '及其全部下级任务' : '' }}？</p>
      <div class="actions">
        <button @click="removing = false">取消</button>
        <button class="danger" @click="emit('save', removeSubtree(state, target.id))">确认删除</button>
      </div>
    </template>
    <template v-else>
      <input v-if="editing" ref="field" v-model="name" aria-label="任务名称" maxlength="140"
        @keydown.enter.prevent="!$event.isComposing && save()" />
      <textarea v-else ref="field" v-model="name" rows="3" maxlength="6000" aria-label="每行一个任务"
        placeholder="每行一项，可粘贴多行。例如「检查手机登录 p1」" @keydown.ctrl.enter.prevent="save" @keydown.meta.enter.prevent="save"></textarea>
      <template v-if="editing">
        <div class="note-tools">
          <strong>Markdown 正文</strong>
          <small>{{ description.length }} / 2000</small>
          <button type="button" :aria-pressed="preview" @click="preview = !preview">{{ preview ? '继续编辑' : '预览' }}</button>
        </div>
        <div v-if="preview" class="markdown" v-html="renderNote(description)"></div>
        <textarea v-else v-model="description" rows="4" aria-label="Markdown 正文" maxlength="2000"
          placeholder="用 Markdown 记录目标、思路和进展…" @keydown.ctrl.enter.prevent="save" @keydown.meta.enter.prevent="save"></textarea>
      </template>
      <div class="fields">
        <label v-if="editing">上级任务
          <select v-model="parentId">
            <option :value="null">顶层任务</option>
            <option v-for="node in parents" :key="node.id" :value="node.id">{{ [...node.path.map(id => tree.nodes.get(id).title), node.title].join(' / ') }}</option>
          </select>
        </label>
        <label v-else-if="!target">清单
          <select v-model="listId">
            <option v-for="list in state.lists" :key="list.id" :value="list.id">{{ list.name }}</option>
          </select>
        </label>
        <label>优先级
          <select v-model="priority">
            <option v-if="parent" value="inherit">跟随上级 · {{ priorities[parent.effective] }}</option>
            <option v-for="p in [1,2,3,0]" :key="p" :value="p">{{ priorities[p] }}</option>
          </select>
        </label>
        <label>截止日期<input v-model="due" type="date" min="0001-01-01" max="9999-12-31" /></label>
      </div>
      <button v-if="!advanced" @click="advanced = true">＋ 排期、等待或前置任务</button>
      <PlanFields v-if="advanced" :tree="tree" :target="editing ? target : null" :plan="plan" :branch="editing && !!target.children.length" />
      <p v-if="error" role="alert">{{ error }}</p>
      <div class="actions">
        <button v-if="editing" class="danger" @click="removing = true">删除</button>
        <button @click="emit('cancel')">取消</button>
        <button class="primary" @click="save">{{ editing ? '保存' : target ? '添加子任务' : '添加' }}</button>
      </div>
    </template>
  </section>
</template>
