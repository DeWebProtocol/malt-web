<script setup>
import { nextTick, onBeforeMount, onBeforeUnmount, ref, watch } from 'vue'
import defaults from '../../../studio-apps/dev/skin.css?raw'
import bootstrap from '../apps/frame-bootstrap.js?raw'

const props = defineProps({
  session: { type: Object, required: true }, commit: { type: Function, required: true },
  name: String, busy: Boolean, writable: Boolean, status: String
})
const emit = defineEmits(['editing'])
const frame = ref()
const blocked = ref(false)
const dialog = ref()
const link = ref(null)
let port
let sentRoot
let loaded = false
const pending = ref(false)

// The initial document transfers a channel out. A later iframe navigation
// must never inherit data or receive a new port through a "load" handler.
const nonce = crypto.randomUUID()
const policy = "default-src 'none'; base-uri 'none'; form-action 'none'; script-src 'unsafe-inline'; " +
  "style-src 'unsafe-inline'; img-src data:; font-src data:; connect-src 'none'"
// Keep the exact rendering of pre-store packages on their old contract.
const skin = props.session.source === 'embedded' ? '' : '<style>' + defaults + '</style>'
// Give relative fragments a document-local base before the policy disallows
// later base declarations. No app markup runs before the policy is in force.
const documentSource = '<!doctype html><meta charset="utf-8"><base href="about:srcdoc">' +
  '<meta http-equiv="Content-Security-Policy" content="' +
  policy + '">' + skin + '<script data-token="' + nonce + '">' + bootstrap + '<\/script>' + props.session.pkg.html

function externalDestination(value) {
  if (typeof value !== 'string' || value.length > 2048 || !/^https:\/\//i.test(value) ||
      /[\s\\\u0000-\u001f\u007f]/u.test(value)) return null
  try {
    const url = new URL(value)
    if (url.username || url.password || url.protocol !== 'https:' || url.href.length > 2048) return null
    return url
  } catch { return null }
}

function finishLink(approved) {
  if (!link.value) return
  const { id, href } = link.value
  link.value = null
  dialog.value?.close()
  if (approved) window.open(href, '_blank', 'noopener,noreferrer')
  port?.postMessage({ type: 'externalResult', id, approved })
}

async function requestLink(data) {
  if (typeof data.id !== 'string' || !data.id || data.id.length > 64) return
  const url = externalDestination(data.url)
  if (!url || link.value || document.activeElement !== frame.value || !navigator.userActivation?.isActive) {
    port.postMessage({ type: 'externalResult', id: data.id, approved: false })
    return
  }
  link.value = { id: data.id, href: url.href, host: url.host }
  await nextTick()
  if (link.value) dialog.value.showModal()
}

function sync() {
  if (!port) return
  // Show first-run content without implying that it already exists in the
  // Bucket. Only the host's explicit initialization action can seed it.
  const records = props.session.source === 'local' && !props.session.root
    ? props.session.pkg.initial : props.session.records
  const root = props.session.root || 'empty'
  const message = { type: 'sync', root, name: props.name, busy: props.busy || pending.value,
    writable: props.writable, status: props.status, externalLinks: true }
  if (sentRoot !== root) {
    sentRoot = root
    message.records = records
  }
  port.postMessage(message)
}

async function receive({ data }) {
  if (!port) return
  if (data?.type === 'openExternal') return requestLink(data)
  if (data?.type === 'editing') {
    emit('editing', props.writable && data.value === true)
    return
  }
  if (data?.type !== 'commit' || typeof data.id !== 'string' || data.id.length > 64) return
  const reply = { type: 'result', id: data.id, ok: false }
  if (pending.value || props.busy || !props.writable || data.root !== (props.session.root || 'empty')) {
    port.postMessage({ ...reply, error: 'This snapshot is not writable.' })
    return
  }
  pending.value = true
  sync()
  try {
    await props.commit({ ...data, root: props.session.root }, props.session)
    reply.ok = true
  } catch {
    // Account, Gateway and signing errors stay in Studio.
    reply.error = 'Studio rejected this change. Check the Bucket status.'
  } finally {
    pending.value = false
    await nextTick()
    sync()
    port?.postMessage(reply)
  }
}

function connect(event) {
  if (port || !frame.value || event.source !== frame.value.contentWindow ||
      event.origin !== 'null' || event.data !== nonce || !event.ports[0]) return
  window.removeEventListener('message', connect)
  port = event.ports[0]
  port.onmessage = receive
  sync()
}

function disconnect() {
  finishLink(false)
  window.removeEventListener('message', connect)
  port?.close()
  port = null
  sentRoot = undefined
  emit('editing', false)
}

function stopApp() {
  if (blocked.value) return
  blocked.value = true
  disconnect()
}

// The parent policy stops network navigations before a request. Do not keep
// a replacement document (e.g. a local blob or a browser error page) active.
function frameLoaded() {
  if (loaded) stopApp()
  loaded = true
}
function navigationBlocked(event) {
  if (event.effectiveDirective !== 'frame-src' || event.disposition !== 'enforce' ||
      (event.target !== document && event.target !== frame.value)) return
  stopApp()
}
function reopen() {
  loaded = false
  window.addEventListener('message', connect)
  blocked.value = false
}

watch(() => [props.session, props.busy, props.writable, props.status, props.name], sync)
onBeforeMount(() => {
  window.addEventListener('message', connect)
  document.addEventListener('securitypolicyviolation', navigationBlocked)
})
onBeforeUnmount(() => {
  document.removeEventListener('securitypolicyviolation', navigationBlocked)
  disconnect()
})
</script>

<template>
  <div v-if="blocked" role="alert">
    Studio blocked a page change inside this app.
    <button type="button" :disabled="pending" @click="reopen">Reopen app</button>
  </div>
  <iframe v-else ref="frame" class="studio-app-frame" sandbox="allow-scripts" referrerpolicy="no-referrer"
    :title="session.pkg.manifest.name" :srcdoc="documentSource" @load="frameLoaded"></iframe>
  <dialog v-if="link" ref="dialog" class="external-link" aria-labelledby="external-title" @cancel.prevent="finishLink(false)">
    <h2 id="external-title">Open an external link?</h2>
    <p>{{ session.pkg.manifest.name }} wants to open <strong>{{ link.host }}</strong> in a new tab.</p>
    <p>The destination will receive the address below. Check it for private data before continuing.</p>
    <code dir="ltr">{{ link.href }}</code>
    <footer>
      <button type="button" autofocus @click="finishLink(false)">Cancel</button>
      <button type="button" @click="finishLink(true)">Open link</button>
    </footer>
  </dialog>
</template>

<style scoped>
.studio-app-frame { width: 100%; min-height: 350px; flex: 1 0 0; border: 0; }
.external-link { width: min(28rem, 90vw); border: 0; border-radius: 12px; overflow-wrap: anywhere; }
.external-link::backdrop { background: rgb(0 0 0 / 45%); }
.external-link code { display: block; max-height: 35vh; overflow: auto; padding: 12px; background: #8882; }
.external-link footer { display: flex; justify-content: end; gap: 8px; margin: 16px 0 8px; }
</style>
