<script setup>
import { ref, shallowRef, watch } from 'vue'
import { reviewTask } from './agent.mjs'

const props = defineProps({ state:Object, root:String, baseId:String })
const emit = defineEmits(['open'])
const modal = ref(null)
const input = ref('')
const selected = shallowRef(null)
const error = ref('')
function clear() {
  input.value = ''
  selected.value = null
  error.value = ''
}
watch(() => [props.root, props.baseId, props.state], () => modal.value?.close())
function check() {
  try {
    const proposal = JSON.parse(input.value)
    const task = reviewTask(props.state, props.root, proposal)
    if (selected.value) {
      modal.value.close()
      emit('open', task.id)
    } else selected.value = { title:task.title, proposal }
  } catch {
    error.value = '请检查提案、项目和版本。已完成、阻塞或暂缓的任务无法导入。'
  }
}
</script>
<template>
  <button @click="modal.showModal()">查看 Agent 提案</button>
  <dialog ref="modal" aria-label="核对完成提案" @close="clear">
    <form @submit.prevent="check">
      <h2>核对完成提案</h2>
      <template v-if="selected">
        <strong>{{ selected.title }}</strong>
        <p>任务 {{ selected.proposal.task }} · 未完成 → 已完成</p>
        <p>请对照 Studio 中的存储桶 ID。打开后，由你在任务详情中手动完成。</p>
        <code>{{ selected.proposal.bucket_id }}</code>
        <code>{{ root }}</code>
      </template>
      <label v-else>粘贴提案 JSON。此操作只会定位任务。
        <textarea v-model="input" maxlength="2048" rows="5" required spellcheck="false" />
      </label>
      <p v-if="error" role="alert">{{ error }}</p>
      <footer>
        <button type="button" @click="modal.close()">取消</button>
        <button type="submit">{{ selected ? '打开任务' : '核对' }}</button>
      </footer>
    </form>
  </dialog>
</template>
<style scoped>
dialog { width:min(28rem,90vw); padding:1.4rem; border:none; border-radius:16px; color:inherit; overflow-wrap:anywhere }
dialog::backdrop { background:#152e2940 }
form { display:grid; gap:1rem; text-align:left }
h2, p { margin:0 }
textarea { display:block; width:100%; margin-top:.7rem; font:inherit }
footer { display:flex; justify-content:flex-end; gap:.5rem }
footer button { padding:.5rem 1rem }
footer button:last-child { background:#24614c; color:white; border-radius:8px }
</style>
