<script setup>
import { useTaskText } from './task-text.mjs'
import { nextTick, onBeforeUnmount, onMounted, ref } from 'vue'
import CaptureBar from './CaptureBar.vue'
import HabitEditor from './HabitEditor.vue'

const tr = useTaskText()

defineProps({ state:Object, tree:Object, options:Array, day:String, error:String })
const emit = defineEmits(['quick','habit','cancel'])
const panel = ref()
const bar = ref()
const habit = ref('')
onMounted(()=>{
  panel.value.showModal()
  bar.value.focusTitle()
})
onBeforeUnmount(()=>panel.value.close())
function submit(draft) {
  if (draft.habit) habit.value = draft.title
  else emit('quick',draft)
}
function cancel() {
  if (!habit.value) return emit('cancel')
  habit.value = ''
  nextTick(()=>bar.value?.focusTitle())
}
</script>

<template>
  <dialog ref="panel" class="command-box" :aria-label="tr('快速记录')" @cancel.prevent="cancel">
    <div v-if="!habit" class="command-heading">
      <strong>{{ tr('快速记录') }}</strong>
      <span>{{ tr('输入 / 选择命令') }}</span>
      <button :aria-label="tr('关闭快速记录')" @click="cancel">Esc</button>
    </div>
    <CaptureBar ref="bar" v-show="!habit" view="today" :tree="tree" :state="state" :options="options"
      :day="day" @quick="submit" />
    <HabitEditor v-if="habit" :day="day" :draft="habit" @save="emit('habit',$event)" @cancel="cancel" />
    <p v-if="error" role="alert">{{ error }}</p>
  </dialog>
</template>

<style>
.todo dialog.command-box { width:min(670px,94vw); margin:clamp(16px,16dvh,160px) auto auto; max-height:80dvh; background:white; padding:14px; scrollbar-width:thin }
.command-heading { display:flex; gap:12px; align-items:center; color:var(--pine); padding:0 3px 10px }
.command-heading span { font-size:12px; color:var(--muted) }
.command-heading button { margin-left:auto; font-size:12px; border:1px solid var(--border); min-height:26px; padding:3px 8px; color:var(--muted) }
.command-box .entry-line { flex-wrap:wrap }
.command-box .command-menu { position:static; order:1; flex-basis:100%; box-shadow:none; max-height:40dvh }
</style>
