<script setup>
import { computed, ref, shallowRef, watch } from 'vue'
import { reviewTask } from './agent.mjs'

const props = defineProps({ state:Object, root:String, baseId:String, locale:String })
const emit = defineEmits(['open'])
const copy = {
  en: ['Review Agent proposal', 'Check completion proposal', 'Paste proposal JSON to locate a task. This does not change it.',
    'Task', 'Open → Completed', 'Compare the bucket ID with Studio. After opening the task, mark it complete yourself.',
    'Check the proposal, project and version. Completed, blocked or deferred tasks cannot be imported.', 'Cancel', 'Check', 'Open task'],
  'zh-CN': ['查看 Agent 提案', '核对完成提案', '粘贴提案 JSON。此操作只会定位任务。',
    '任务', '未完成 → 已完成', '请对照 Studio 中的存储桶 ID。打开后，由你在任务详情中手动完成。',
    '请检查提案、项目和版本。已完成、阻塞或暂缓的任务无法导入。', '取消', '核对', '打开任务'],
  ja: ['Agent の提案を確認', '完了の提案を照合', '提案の JSON を貼り付けてタスクを探します。変更は行いません。',
    'タスク', '未完了 → 完了', 'Studio のバケット ID と照合してください。開いた後、詳細画面で手動で完了にします。',
    '提案、プロジェクト、バージョンを確認してください。完了済み、ブロック中、延期中のタスクは対象外です。', 'キャンセル', '照合', 'タスクを開く'],
  ko: ['Agent 제안 검토', '완료 제안 확인', '제안 JSON을 붙여 넣어 작업을 찾으세요. 작업은 변경되지 않습니다.',
    '작업', '미완료 → 완료', 'Studio의 버킷 ID와 비교하세요. 작업을 연 후 상세 화면에서 직접 완료로 표시하세요.',
    '제안, 프로젝트, 버전을 확인하세요. 완료되었거나 차단 또는 연기된 작업은 가져올 수 없습니다.', '취소', '확인', '작업 열기']
}
const text = computed(() => {
  const [review, title, paste, task, change, confirm, invalid, cancel, check, open] = copy[props.locale] ?? copy.en
  return { review, title, paste, task, change, confirm, invalid, cancel, check, open }
})
const modal = ref(null)
const input = ref('')
const selected = shallowRef(null)
const error = ref(false)
function clear() {
  input.value = ''
  selected.value = null
  error.value = false
}
watch(() => [props.root, props.baseId, props.state], () => modal.value?.close())
function check() {
  try {
    error.value = false
    const proposal = JSON.parse(input.value)
    const task = reviewTask(props.state, props.root, proposal)
    if (selected.value) {
      modal.value.close()
      emit('open', task.id)
    } else selected.value = { title:task.title, proposal }
  } catch {
    error.value = true
  }
}
</script>
<template>
  <button @click="modal.showModal()">{{ text.review }}</button>
  <dialog ref="modal" :aria-label="text.title" @close="clear">
    <div class="proposal">
      <h2>{{ text.title }}</h2>
      <template v-if="selected">
        <strong>{{ selected.title }}</strong>
        <p>{{ text.task }} {{ selected.proposal.task }} · {{ text.change }}</p>
        <p>{{ text.confirm }}</p>
        <code>{{ selected.proposal.bucket_id }}</code>
        <code>{{ root }}</code>
      </template>
      <label v-else>{{ text.paste }}
        <textarea v-model="input" maxlength="2048" rows="5" required spellcheck="false" />
      </label>
      <p v-if="error" role="alert">{{ text.invalid }}</p>
      <footer>
        <button type="button" @click="modal.close()">{{ text.cancel }}</button>
        <button type="button" :disabled="!input.trim()" @click="check">{{ selected ? text.open : text.check }}</button>
      </footer>
    </div>
  </dialog>
</template>
<style scoped>
dialog { width:min(28rem,90vw); padding:1.4rem; border:none; border-radius:16px; color:inherit; overflow-wrap:anywhere }
dialog::backdrop { background:#152e2940 }
.proposal { display:grid; gap:1rem; text-align:left }
h2, p { margin:0 }
textarea { display:block; width:100%; margin-top:.7rem; font:inherit }
footer { display:flex; justify-content:flex-end; gap:.5rem }
footer button { padding:.5rem 1rem }
footer button:disabled { opacity:.55 }
footer button:last-child { background:#24614c; color:white; border-radius:8px }
</style>
