<script setup>
import { useTaskText } from './task-text.mjs'
import { onBeforeUnmount, onMounted, ref } from 'vue'
import TodoIcon from './TodoIcon.vue'

const tr = useTaskText()

const props = defineProps({ anchor:Object, title:String })
const emit = defineEmits(['close'])
const panel = ref()
let observer
function position() {
  const el = panel.value
  if (!el) return
  if (window.innerWidth<=540) {
    el.style.removeProperty('top')
    el.style.removeProperty('left')
    return
  }
  const box = props.anchor.getBoundingClientRect()
  const limit = window.innerHeight-el.offsetHeight-12
  const below = box.bottom+8
  const above = box.top-el.offsetHeight-8
  const y = below<=limit ? below : above>=12 ? above : Math.min(limit,below)
  el.style.top = Math.max(12,y)+'px'
  el.style.left = Math.max(12,Math.min(window.innerWidth-el.offsetWidth-12,box.left))+'px'
}
onMounted(()=>{
  panel.value.showModal()
  position()
  observer = new ResizeObserver(position)
  observer.observe(panel.value)
  window.addEventListener('resize',position)
})
onBeforeUnmount(()=>{
  window.removeEventListener('resize',position)
  observer?.disconnect()
  panel.value.close()
})
</script>

<template>
  <Teleport to=".todo">
    <dialog ref="panel" class="picker-panel" :aria-label="title" @cancel.prevent="emit('close')" @keydown.esc.stop>
      <div class="picker-heading">
        <strong>{{ title }}</strong>
        <button :aria-label="tr('关闭')" @click="emit('close')"><TodoIcon name="close" :size="16" /></button>
      </div>
      <slot />
    </dialog>
  </Teleport>
</template>

<style>
.picker-field { display:grid; gap:5px; min-width:0; color:#48555f; font-size:12px }
.todo button.picker-value { display:flex; justify-content:flex-start; gap:7px; min-height:38px; border:1px solid #d9e2dc; border-radius:9px; background:white; padding:7px 9px; font-size:13px; color:var(--pine); font-weight:550; font-variant-numeric:tabular-nums }
.todo .picker-value svg { color:var(--green) }
.picker-value span { white-space:nowrap; text-overflow:ellipsis; overflow:hidden }
.todo button.picker-value:hover:not(:disabled),.todo button.picker-value[aria-expanded=true] { background:#f0f7f2; border-color:#83ac99 }
.todo button.picker-value.compact { border:0; background:#eff4ee; min-height:29px; padding:5px 8px; font-size:12px }
.todo button.picker-value.compact:hover:not(:disabled) { background:#dcebe2 }
.todo dialog.picker-panel { position:fixed; inset:auto; margin:0; padding:16px; width:min(342px,calc(100vw - 24px)); max-width:none; max-height:calc(100dvh - 24px); background:#fff; border:1px solid #dce6df; border-radius:18px; box-shadow:0 14px 44px #123a2926,0 2px 8px #1830240a; scrollbar-width:thin; overscroll-behavior:contain }
.todo dialog.picker-panel::backdrop { background:rgb(18 45 34 / .10) }
.picker-heading,.picker-foot { display:flex; align-items:center; gap:8px }
.picker-heading { margin-bottom:12px; font-size:15px }
.picker-heading strong { min-width:0; overflow:hidden; text-overflow:ellipsis; white-space:nowrap }
.picker-heading button { margin-left:auto; color:#5b7069; min-height:28px; width:28px; padding:4px }
.picker-foot { margin-top:12px; padding-top:12px; border-top:1px solid #e6ece7; justify-content:flex-end }
.picker-foot .clear-value { color:var(--muted); margin-right:auto }
.picker-foot .primary { padding-inline:18px; border-radius:9px }
.picker-choices { display:flex; gap:6px }
.picker-choices button { flex:1; padding:5px 2px; background:#f3f6f3; color:#37594c; min-height:34px; font-size:12px; white-space:nowrap }
.picker-panel button:hover:not(:disabled,.primary) { background:#e6f1ea }
.picker-panel .picker-choices button[aria-pressed=true] { background:#dff1e6; color:#135d46; box-shadow:inset 0 0 0 1px #84b9a3; font-weight:650 }
@media(max-width:540px) {
  .todo dialog.picker-panel { inset:auto 0 0; width:100%; max-height:90dvh; border-radius:20px 20px 0 0; padding:18px 18px max(18px,env(safe-area-inset-bottom)) }
  .todo dialog.picker-panel::backdrop { background:rgb(14 34 28 / .33) }
  .picker-panel button { min-height:40px }
}
</style>
