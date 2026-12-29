<script setup>
import { computed } from 'vue'
import TaskEditor from './TaskEditor.vue'
import { priorities, maxDepth } from './model.mjs'
import { checkAt, clock } from './planner.mjs'
import { renderNote } from './markdown.mjs'

const props = defineProps({
  task: Object, state: Object, tree: Object, editor: Object,
  writable: Boolean, undo: Boolean
})
defineEmits(['open', 'list', 'start', 'save', 'undo', 'cancel', 'toggle','patch'])
const list = computed(() => props.state.lists.find(item => item.id === props.task.listId))
const html = computed(() => renderNote(props.task.description))
</script>

<template>
  <article class="page" aria-label="任务详情">
    <div class="trail">
      <button :disabled="!!editor" @click="$emit('list', list.id)">{{ list.name }}</button>
      <template v-for="id in task.path" :key="id">
        <span>›</span>
        <button :disabled="!!editor" @click="$emit('open', id)">{{ tree.nodes.get(id).title }}</button>
      </template>
    </div>
    <div class="board-heading">
      <h2 :class="{done: task.done}">{{ task.title }}</h2>
      <div v-if="writable && !editor" class="actions">
        <button v-if="undo" @click="$emit('undo')">撤销</button>
        <button class="primary" @click="$emit('start', 'edit', task.id)">编辑</button>
      </div>
    </div>
    <div class="meta">
      <button v-if="!task.children.length" :disabled="!writable || !!editor || (!task.done && (!!task.blockers.length || task.stage==='waiting'))" @click="$emit('toggle')">
        {{ task.done ? '✓ 已完成 · 重新打开' : task.stage==='review' ? '验收通过' : '标记完成' }}
      </button>
      <span v-else>{{ task.finished }} / {{ task.total }} 项完成</span>
      <span>{{ priorities[task.effective] }}</span>
      <time v-if="task.dueDate">{{ task.dueDate }} 截止</time>
    </div>
    <template v-if="!editor">
      <div class="meta" v-if="!task.done && (task.stage==='waiting' || task.stage==='review')">
        <span>{{ task.stage==='waiting'?'等待结果':'待验收' }} · {{ task.waitingFor }}</span>
        <span v-if="task.stage==='waiting' && checkAt(task)">{{ checkAt(task).replace('T',' ') }} 跟进</span>
        <button v-if="writable && task.stage==='waiting'" @click="$emit('patch',{stage:'review'})">收到结果</button>
      </div>
      <div class="meta" v-for="id in task.prerequisites" :key="id">
        <button @click="$emit('open',id)">{{ tree.nodes.get(id).done?'✓ 前置已完成':'等待前置任务' }} · {{ tree.nodes.get(id).title }}</button>
      </div>
      <div class="meta" v-for="s in task.slots" :key="s.id">
        <button :disabled="!writable" @click="$emit('start','edit',task.id)">{{ s.day }}　{{ clock(s.start) }}–{{ clock(s.start+s.duration) }}</button>
      </div>
    </template>
    <TaskEditor v-if="editor?.action === 'edit'" :editor="editor" :tree="tree" :state="state"
      @save="(value, id) => $emit('save', value, id)" @cancel="$emit('cancel')" />
    <template v-else>
      <div v-if="html" class="markdown" v-html="html"></div>
      <button v-else-if="writable" class="add-note" :disabled="!!editor" @click="$emit('start', 'edit', task.id)">
        添加 Markdown 正文…
      </button>
      <p v-else class="add-note">暂无正文</p>
    </template>
    <div class="board-heading children">
      <h3>子任务 · {{ task.children.length }}</h3>
      <button v-if="writable && task.path.length + 1 < maxDepth" :disabled="!!editor"
        @click="$emit('start', 'split', task.id)">＋ 添加子任务</button>
    </div>
    <TaskEditor v-if="editor?.action === 'split'" :editor="editor" :tree="tree" :state="state"
      @save="(value, id) => $emit('save', value, id)" @cancel="$emit('cancel')" />
    <button v-for="child in task.children" :key="child.id" class="child" :disabled="!!editor" @click="$emit('open', child.id)">
      <span :class="{done: child.done}">{{ child.title }}</span><small>{{ child.finished }}/{{ child.total }} ›</small>
    </button>
  </article>
</template>
