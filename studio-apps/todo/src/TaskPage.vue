<script setup>
import { useTaskText, useTaskDate, listName } from './task-text.mjs'
import { computed, ref, watch } from 'vue'
import TaskEditor from './TaskEditor.vue'
import { priorities, maxDepth } from './model.mjs'
import { checkAt, clock } from './planner.mjs'
import { renderNote } from './markdown.mjs'
import { taskKind, inboxOf, everyday } from './daily.mjs'

const tr = useTaskText()
const format = useTaskDate()
const props = defineProps({
  task: Object, state: Object, tree: Object, editor: Object, writable: Boolean
})
const emit = defineEmits(['open', 'list', 'start', 'save', 'cancel', 'toggle', 'patch', 'draft'])
const list = computed(() => props.state.lists.find(item => item.id === props.task.listId))
const kind = computed(() => taskKind(props.task,inboxOf(props.state).id))
const trail = computed(() => {
  if (kind.value==='simple') return { id:everyday, name:tr('普通事项') }
  if (kind.value==='project' && list.value.id===inboxOf(props.state).id) return { id:null, name:tr('任务树') }
  return { id:list.value.id, name:listName(list.value,tr) }
})
const splitting = computed(() => props.editor?.action === 'split')
const revision = ref(0)
// A confirmed edit or an external update while clean resets the form. A
// conflicting snapshot is held back by useTodoEdits until the draft is closed.
watch(() => props.task, () => revision.value++)
function cancelDraft() {
  revision.value++
  emit('cancel')
}
</script>

<template>
  <article class="page" :aria-label="tr('任务详情')">
    <div class="trail">
      <button :disabled="!!editor" @click="emit('list',trail.id)">{{ trail.name }}</button>
      <template v-for="id in task.path" :key="id">
        <span>›</span>
        <button :disabled="!!editor" @click="emit('open', id)">{{ tree.nodes.get(id).title }}</button>
      </template>
    </div>
    <TaskEditor v-if="(writable || editor?.action === 'draft') && !splitting" :key="revision" inline
      :editor="{ action:'edit', id:task.id }" :tree="tree" :state="state" :blocked="!writable"
      @save="(value, id) => emit('save', value, id)" @cancel="cancelDraft" @draft="emit('draft',$event)">
      <div class="meta">
        <button v-if="!task.children.length && !task.done && !task.blockers.length && (!task.stage || task.stage==='ready')"
          :disabled="!!editor" @click="emit('patch',{doing:!task.inProgress,deferred:''})">{{ task.inProgress ? tr('移回待办') : tr('开始执行') }}</button>
        <button v-if="!task.children.length" :disabled="!!editor || (!task.done && (!!task.blockers.length || task.stage==='waiting'))" @click="emit('toggle')">
          {{ task.done ? tr('✓ 已完成 · 重新打开') : task.stage==='review' ? tr('验收通过') : tr('标记完成') }}
        </button>
        <span v-else>{{ task.finished }} / {{ task.total }} {{ tr('项完成') }}</span>
        <template v-if="!editor && !task.done && task.stage==='waiting'">
          <span v-if="checkAt(task)">{{ format(checkAt(task)) }} {{ tr('跟进') }}</span>
          <button @click="emit('patch',{stage:'review'})">{{ tr('收到结果') }}</button>
        </template>
        <button v-for="id in task.prerequisites" :key="id" :disabled="!!editor" @click="emit('open',id)">
          {{ tree.nodes.get(id).done?tr('✓ 前置已完成'):tr('等待前置任务') }} · {{ tree.nodes.get(id).title }}
        </button>
      </div>
    </TaskEditor>
    <template v-else>
      <h2 :class="{done: task.done}">{{ task.title }}</h2>
      <div class="meta">
        <span>{{ task.finished }} / {{ task.total }} {{ tr('项完成') }}</span>
        <span v-if="task.inProgress">{{ tr('进行中') }}</span>
        <span>{{ tr(priorities[task.effective]) }}</span>
        <time v-if="task.dueDate">{{ tr('{n}截止',format(task.dueDate)) }}</time>
        <span v-if="!task.done && (task.stage==='waiting' || task.stage==='review')">
          {{ task.stage==='waiting'?tr('等待结果'):tr('待验收') }} · {{ task.waitingFor }}
          {{ task.stage==='waiting' && checkAt(task) ? format(checkAt(task)) + ' · ' + tr('跟进') : '' }}
        </span>
        <button v-for="id in task.prerequisites" :key="id" :disabled="!!editor" @click="emit('open',id)">
          {{ tree.nodes.get(id).done?tr('✓ 前置已完成'):tr('等待前置任务') }} · {{ tree.nodes.get(id).title }}
        </button>
        <span v-for="s in task.slots" :key="s.id">{{ format(s.day) }}　{{ clock(s.start) }}–{{ clock(s.start+s.duration) }}</span>
      </div>
      <div v-if="task.description" class="markdown" v-html="renderNote(task.description)"></div>
      <p v-else class="add-note">{{ tr('暂无正文') }}</p>
    </template>
    <div v-if="kind==='project'" class="board-heading children">
      <h3>{{ tr('子任务') }} · {{ task.children.length }}</h3>
      <button v-if="writable && task.path.length + 1 < maxDepth && !task.done" :disabled="!!editor"
        @click="emit('start','split',task.id,null,{follow:true})">＋ {{ tr('拆出验收任务') }}</button>
      <button v-if="writable && task.path.length + 1 < maxDepth && !['waiting','review'].includes(task.stage)" :disabled="!!editor"
        @click="emit('start', 'split', task.id)">＋ {{ tr('添加子任务') }}</button>
    </div>
    <TaskEditor v-if="splitting" :editor="editor" :tree="tree" :state="state"
      @save="(value, id) => emit('save', value, id)" @cancel="emit('cancel')" />
    <button v-for="child in task.children" :key="child.id" class="child" :disabled="!!editor" @click="emit('open', child.id)">
      <span :class="{done: child.done}">{{ child.title }}</span><small>{{ child.finished }}/{{ child.total }} ›</small>
    </button>
  </article>
</template>
