<script setup>
import { navigation } from './navigation.mjs'
import { computed, nextTick, ref, watch } from 'vue'
import { ordinary } from './projects.mjs'
import TodoIcon from './TodoIcon.vue'
const props = defineProps({ mode:String, options:Array, simple:Boolean, locale:String })
const text = computed(() => navigation(props.locale))
const emit = defineEmits(['switch'])
const root = defineModel('root',{required:true})
const strip = ref()
watch(root, async () => {
  await nextTick()
  const el = strip.value?.querySelector('[aria-pressed=true]')
  if (el) strip.value.scrollLeft = el.offsetLeft - (strip.value.clientWidth-el.offsetWidth)/2
},{immediate:true})
</script>
<template>
  <div class="project-switch">
    <div role="group" :aria-label="text.projectViews" class="switch-mode">
      <button v-for="(label,key) in {board:text.tabs.board,graph:text.graph}" :key="key"
        :aria-pressed="mode===key" @click="emit('switch',key)">
        <TodoIcon :name="key" :size="16" />{{ label }}
      </button>
    </div>
    <div ref="strip" class="root-strip" role="group" :aria-label="text.filter">
      <button :aria-pressed="!root" @click="root=''">{{ text.all }}</button>
      <button v-for="t in options" :key="t.id" :title="t.list+' / '+t.title" :aria-pressed="root===t.id"
        @click="root=t.id"><span>{{ t.label }}</span></button>
      <button v-if="simple" :aria-pressed="root===ordinary" @click="root=ordinary">{{ text.ordinary }}</button>
    </div>
  </div>
</template>
<style>
.todo .board-heading .project-switch { flex:1; min-width:0; display:flex; flex-wrap:nowrap; gap:16px; align-items:center }
.switch-mode,.root-strip { display:flex; align-items:center; gap:3px; white-space:nowrap }
.switch-mode { flex:none; background:#e9efe8; border-radius:10px; padding:3px }
.project-switch button { min-height:31px; padding:5px 11px; color:var(--muted); flex:none }
.todo .switch-mode button[aria-pressed=true] { background:white; color:var(--pine); font-weight:650; box-shadow:0 1px 4px #20352f18 }
.root-strip { position:relative; min-width:0; overflow-x:auto; scrollbar-width:thin; scrollbar-color:#d3ddd5 transparent }
.root-strip span { max-width:min(24cqi,210px); overflow:hidden; text-overflow:ellipsis }
.todo .root-strip button[aria-pressed=true] { background:var(--pine); color:white }
@container board (max-width:740px) {
  .todo .board-heading:has(.project-switch) { display:grid; grid-template-columns:1fr auto; gap:10px 4px }
  .todo .board-heading .project-switch { display:contents }
  .board-heading:has(.project-switch) .actions { grid-row:1; grid-column:2 }
  .switch-mode { justify-self:start }
  .root-strip { grid-column:1/-1 }
  .root-strip span { max-width:51cqi }
  .project-switch button { padding:5px 8px }
}
@container board (max-width:390px) {
  .switch-mode svg { display:none }
}
</style>
