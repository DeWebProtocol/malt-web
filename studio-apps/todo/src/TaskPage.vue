<script setup>
import { computed } from 'vue'
import TaskEditor from './TaskEditor.vue'
import { priorities, maxDepth } from './model.mjs'
import { renderNote } from './markdown.mjs'

const props = defineProps({
  task: Object, state: Object, tree: Object, editor: Object,
  busy: Boolean, writable: Boolean, undo: Boolean
})
defineEmits(['open', 'list', 'start', 'save', 'undo', 'cancel', 'toggle'])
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
        <button v-if="undo" :disabled="busy" @click="$emit('undo')">撤销</button>
        <button class="primary" :disabled="busy" @click="$emit('start', 'edit', task.id)">编辑</button>
      </div>
    </div>
    <div class="meta">
      <button v-if="!task.children.length" :disabled="!writable || busy || !!editor" @click="$emit('toggle')">
        {{ task.done ? '✓ 已完成 · 重新打开' : '标记完成' }}
      </button>
      <span v-else>{{ task.finished }} / {{ task.total }} 项完成</span>
      <span>{{ priorities[task.effective] }}</span>
      <time v-if="task.dueDate">{{ task.dueDate }} 截止</time>
    </div>
    <TaskEditor v-if="editor?.action === 'edit'" :inert="busy" :editor="editor" :tree="tree" :state="state"
      @save="(value, id) => $emit('save', value, id)" @cancel="$emit('cancel')" />
    <template v-else>
      <div v-if="html" class="markdown" v-html="html"></div>
      <button v-else-if="writable" class="add-note" :disabled="busy || !!editor" @click="$emit('start', 'edit', task.id)">
        添加 Markdown 正文…
      </button>
      <p v-else class="add-note">暂无正文</p>
    </template>
    <div class="board-heading children">
      <h3>子任务 · {{ task.children.length }}</h3>
      <button v-if="writable && task.path.length + 1 < maxDepth" :disabled="busy || !!editor"
        @click="$emit('start', 'split', task.id)">＋ 添加子任务</button>
    </div>
    <TaskEditor v-if="editor?.action === 'split'" :inert="busy" :editor="editor" :tree="tree" :state="state"
      @save="(value, id) => $emit('save', value, id)" @cancel="$emit('cancel')" />
    <button v-for="child in task.children" :key="child.id" class="child" :disabled="!!editor" @click="$emit('open', child.id)">
      <span :class="{done: child.done}">{{ child.title }}</span><small>{{ child.finished }}/{{ child.total }} ›</small>
    </button>
  </article>
</template>
