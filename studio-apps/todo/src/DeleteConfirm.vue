<script setup>
import { useTaskText } from './task-text.mjs'
import { onBeforeUnmount, onMounted, ref, useId } from 'vue'
import TodoIcon from './TodoIcon.vue'

defineProps({ kind:String, title:String, blocked:Boolean, references:{ type:Array, default:()=>[] } })
const tr = useTaskText()
const emit = defineEmits(['cancel','confirm'])
const panel = ref()
const id = useId()
onMounted(()=>panel.value.showModal())
onBeforeUnmount(()=>panel.value.close())
</script>

<template>
  <dialog ref="panel" class="delete-confirm" :aria-labelledby="id" :aria-describedby="id+'-text'"
    @cancel.stop.prevent="emit('cancel')" @keydown.esc.stop>
    <div class="delete-body">
      <span class="delete-icon"><TodoIcon name="trash" :size="21" /></span>
      <div>
        <h2 :id="id">{{ references.length ? tr('暂时无法删除') : tr('删除{n}？',tr(kind)) }}</h2>
        <div :id="id+'-text'">
          <p class="delete-title">{{ title }}</p>
          <template v-if="references.length">
            <p>{{ tr('以下任务依赖这项任务或它的子任务，请先解除依赖。') }}</p>
            <ul><li v-for="task in references" :key="task.id">{{ task.title }}</li></ul>
          </template>
          <slot v-else />
        </div>
      </div>
    </div>
    <div class="delete-actions">
      <button autofocus @click="emit('cancel')">{{ references.length ? tr('返回编辑') : tr('取消') }}</button>
      <button v-if="!references.length" :disabled="blocked" class="delete-accept" @click="emit('confirm')">{{ tr('确认删除') }}</button>
    </div>
  </dialog>
</template>

<style>
.todo dialog.delete-confirm { width:min(404px,92vw); background:white; border-radius:18px; padding:0; color:var(--ink) }
.todo dialog.delete-confirm::backdrop { background:rgb(14 34 28 / .35) }
.delete-body { padding:24px 22px 22px; display:grid; grid-template-columns:auto minmax(0,1fr); gap:14px; overflow-wrap:anywhere }
.delete-icon { display:grid; place-items:center; background:#fff0ec; color:#b83a2d; width:40px; height:40px; border-radius:12px }
.delete-confirm .delete-body h2 { font-size:17px; margin:1px 0 10px }
.delete-body p,.delete-body ul { font-size:13px; line-height:1.65; color:var(--muted); margin-top:5px }
.delete-body p.delete-title { color:var(--ink); font-size:15px; font-weight:600 }
.delete-body ul { padding-left:18px }
.delete-actions { position:sticky; bottom:0; display:flex; justify-content:flex-end; gap:10px; padding:14px 20px; border-top:1px solid var(--border); background:white }
.delete-actions button { border:1px solid var(--border); padding:7px 16px; font-weight:600 }
.delete-actions .delete-accept { background:#be392c; color:white; border-color:transparent }
.delete-actions .delete-accept:hover:not(:disabled) { background:#a52c21 }
.delete-actions button:focus-visible { outline-color:var(--green) }
</style>
