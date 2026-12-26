<script setup>
import { onMounted, onUnmounted, ref } from 'vue'
import { browserSigningKey, deviceSource, parseSigningKey, signingKeyID } from '../lib/commit-signing.mjs'
import {
  fetchLoginDevices, fetchSigningKeys, labelSigningKey, revokeLoginDevice, unlabelSigningKey
} from '../lib/malt-client.mjs'

const props = defineProps({
  baseURL: { type: String, required: true },
  author: { type: String, required: true },
  tenant: { type: String, required: true },
  publicKey: Function,
  disabled: Boolean
})

const keys = ref([])
const devices = ref([])
const browser = ref(null)
const editing = ref(null)
const name = ref('')
const pasted = ref('')
const revoking = ref('')
const busy = ref(false)
const failure = ref('')
let pending
onUnmounted(() => pending?.abort())

async function run(operation) {
  if (busy.value) return
  busy.value = true
  failure.value = ''
  const { baseURL, author, tenant } = props
  const controller = new AbortController()
  pending = controller
  const timeout = setTimeout(() => controller.abort(), 20000)
  try {
    await operation({ baseURL, author, tenant, signal: controller.signal })
  } catch (error) {
    failure.value = controller.signal.aborted ? 'Device request timed out.' : error.message || String(error)
  } finally {
    clearTimeout(timeout)
    pending = null
    busy.value = false
  }
}

function refresh() {
  return run(async access => {
    const results = await Promise.allSettled([
      fetchSigningKeys(access).then(values => { keys.value = values }),
      fetchLoginDevices(access).then(values => { devices.value = values })
    ])
    const failed = results.find(result => result.status === 'rejected')
    if (failed) throw failed.reason
  })
}

onMounted(async () => {
  refresh()
  try {
    const key = props.publicKey ? await props.publicKey() : await browserSigningKey(props.baseURL, props.author)
    browser.value = { ...key, id: await signingKeyID(key.format, key.public_key) }
  } catch {
    // Viewing and revoking login credentials does not require a local signer.
    browser.value = null
  }
})

function edit(key) {
  name.value = key?.name || ''
  pasted.value = ''
  editing.value = key
}
function save() {
  run(async access => {
    const { public_key, format } = editing.value.id ? editing.value : await parseSigningKey(pasted.value)
    await labelSigningKey({ ...access, public_key, format, name: name.value })
    edit(null)
    keys.value = await fetchSigningKeys(access)
  })
}
function clearLabel(id) {
  run(async access => {
    await unlabelSigningKey({ ...access, id })
    keys.value = await fetchSigningKeys(access)
  })
}
function revoke(id) {
  run(async access => {
    await revokeLoginDevice({ ...access, id })
    revoking.value = ''
    devices.value = await fetchLoginDevices(access)
  })
}

function displayTime(value) {
  return new Date(value).toLocaleString()
}
</script>

<template>
  <section class="devices malt-app__passkeys" aria-label="Signing devices">
    <div>
      <h3>Signing devices</h3>
      <p>Label a public key to recognize its commits. Labels are private and do not grant or revoke access.</p>
    </div>
    <details v-if="browser">
      <summary>This browser · {{ browser.name }}</summary>
      <code>{{ browser.id }}</code>
      <code>{{ browser.format }} {{ browser.public_key }}</code>
    </details>
    <div v-if="keys.length" class="malt-app__passkey-list">
      <div v-for="key in keys" :key="key.id">
        <span>
          <strong>{{ key.name || 'Unnamed key' }}</strong>
          <template v-if="key.id === browser?.id"> · This browser</template>
          <small>
            {{ key.format === 'ssh' ? 'SSH Ed25519' : 'Ed25519' }}
            <template v-if="key.method"> · {{ deviceSource(key.method) }}</template>
            · {{ key.labeled ? 'Labeled' : 'No label' }}
          </small>
          <small v-if="key.labeled && key.observed_name && key.observed_name !== key.name">
            Last device · {{ key.observed_name }}
          </small>
          <code>{{ key.id }}</code>
          <small>
            Added {{ displayTime(key.created_at) }}
            <template v-if="key.last_seen_at"> · Last used {{ displayTime(key.last_seen_at) }}</template>
          </small>
        </span>
        <div class="actions">
          <button type="button" :disabled="disabled || busy" @click="edit(key)">{{ key.labeled ? 'Rename' : 'Label' }}</button>
          <button v-if="key.labeled" type="button" :disabled="disabled || busy" @click="clearLabel(key.id)">Remove label</button>
        </div>
      </div>
    </div>
    <p v-else-if="!busy && !failure" class="malt-app__empty">Keys appear here when you push a commit.</p>
    <form v-if="editing" @submit.prevent="save">
      <code v-if="editing.id">{{ editing.id }}</code>
      <label v-else>
        Public key
        <input v-model="pasted" required maxlength="1024" autocomplete="off" spellcheck="false"
          :disabled="disabled || busy" placeholder="Paste malt signing-key output or an Ed25519 public key" />
      </label>
      <label>
        Device label
        <input v-model="name" maxlength="64" required autocomplete="off" :disabled="disabled || busy" placeholder="Work laptop" />
      </label>
      <div class="actions">
        <button type="submit" :disabled="disabled || busy || !name.trim()">Save label</button>
        <button type="button" :disabled="busy" @click="edit(null)">Cancel</button>
      </div>
    </form>
    <div v-else class="actions">
      <button type="button" :disabled="disabled || busy" @click="edit({})">Label a public key</button>
      <button v-if="browser && !keys.some(key => key.id === browser.id)" type="button" :disabled="disabled || busy" @click="edit(browser)">
        Label this browser
      </button>
    </div>

    <div>
      <h3>Device logins</h3>
      <p>Revoking a login disables that credential. Earlier signed commits stay verifiable.</p>
    </div>
    <div v-if="devices.length" class="malt-app__passkey-list">
      <div v-for="device in devices" :key="device.id">
        <span>
          <strong>{{ device.name }}</strong>
          <small>Login ID · {{ device.id }}</small>
          <code>{{ device.fingerprint }}</code>
          <small>Added {{ displayTime(device.created_at) }}</small>
          <small v-if="device.revoked_at">Revoked {{ displayTime(device.revoked_at) }}</small>
        </span>
        <div v-if="!device.revoked_at" class="actions">
          <template v-if="revoking === device.id">
            <button type="button" :disabled="disabled || busy" @click="revoke(device.id)">Confirm revocation</button>
            <button type="button" :disabled="busy" @click="revoking = ''">Cancel</button>
          </template>
          <button v-else type="button" :disabled="disabled || busy" @click="revoking = device.id">Revoke login</button>
        </div>
      </div>
    </div>
    <p v-else-if="!busy && !failure" class="malt-app__empty">No device logins.</p>
    <p v-if="failure" role="alert" class="malt-app__error">
      {{ failure }} <button type="button" :disabled="disabled || busy" @click="refresh">Refresh devices</button>
    </p>
  </section>
</template>

<style scoped>
.devices { min-width: 0; overflow-wrap: anywhere; }
.devices p, .devices small { color: var(--malt-gh-muted); }
.devices p[role=alert] { color: var(--malt-gh-danger, #bf3232); }
summary { cursor: pointer; }
code { display: block; user-select: all; font-size: 12px; margin: 4px 0; }
form { display: grid; gap: 12px; max-width: 680px; }
.actions { display: flex; flex-wrap: wrap; gap: 8px; }
@media (max-width: 640px) {
  .malt-app__passkey-list > div { flex-direction: column; align-items: start; }
}
</style>
