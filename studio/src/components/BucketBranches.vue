<script setup>
import { computed, onUnmounted, ref, watch } from 'vue'
import ConsoleIcon from './ConsoleIcon.vue'
import { createBucketBranch, fetchBranchCommit } from '../lib/malt-client.mjs'
import { deviceSource } from '../lib/commit-signing.mjs'
import { branchChanges } from '../lib/branch-changes.mjs'

const props = defineProps({
  access: { type: Object, required: true },
  root: String,
  conflict: String,
  conflictCount: Number,
  loadBranches: { type: Function, required: true },
  writable: Boolean,
  authorize: { type: Function, required: true },
  verify: { type: Function, required: true }
})
const dialog = ref(null)
const branches = ref([])
const selected = ref(null)
const commit = ref(null)
const changes = ref([])
const compareMain = ref(false)
const name = ref('')
const failure = ref('')
const created = ref('')
const busy = ref(false)
const saving = ref(false)
const main = computed(() => branches.value.find(item => item.kind === 'main'))
const query = ref('')
const pageSize = 60
const limit = ref(pageSize)
const filtered = computed(() => {
  const text = query.value.trim().toLowerCase()
  return text ? changes.value.filter(row => row.path.toLowerCase().includes(text)) : changes.value
})
watch(query, () => { limit.value = pageSize })

let request
function cancel() {
  request?.abort()
  request = null
  busy.value = false
  saving.value = false
}
function reset() {
  branches.value = []
  selected.value = null
  commit.value = null
  changes.value = []
  name.value = ''
  failure.value = ''
  created.value = ''
}
onUnmounted(cancel)
watch([() => props.access.bucketID, () => props.access.baseURL, () => props.access.apiKey, () => props.access.layout], () => {
  cancel()
  dialog.value?.close()
  reset()
})

async function run(operation, permission = 'read') {
  cancel()
  request = new AbortController()
  const { signal } = request
  failure.value = ''
  created.value = ''
  busy.value = true
  saving.value = permission === 'write'
  try {
    await props.authorize(permission)
    signal.throwIfAborted()
    await operation({ ...props.access, signal })
  } catch (err) {
    if (!signal.aborted) failure.value = err.message || String(err)
  } finally {
    if (!signal.aborted) {
      busy.value = false
      saving.value = false
    }
  }
}

async function inspect(access, branch) {
  selected.value = branch
  commit.value = null
  changes.value = []
  query.value = ''
  limit.value = pageSize
  if (!branch?.commit_id) return
  const result = await fetchBranchCommit(access, branch)
  access.signal.throwIfAborted()
  commit.value = result
  const before = compareMain.value ? main.value.root : result.base_root
  const rows = await props.verify(access.signal, provider => branchChanges(access, before, result.root, provider))
  access.signal.throwIfAborted()
  changes.value = rows
}

function select(branch) {
  if (!branch || saving.value || branch === selected.value) return
  name.value = ''
  compareMain.value = false
  run(access => inspect(access, branch))
}

async function refresh(access, preferred) {
  const refs = await props.loadBranches(access.signal)
  access.signal.throwIfAborted()
  branches.value = refs
  compareMain.value = false
  const branch = refs.find(item => item.name === preferred) || refs.find(item => item.root === props.root) || refs[0]
  name.value = ''
  await inspect(access, branch)
}

function open() {
  reset()
  dialog.value.showModal()
  run(access => refresh(access, props.conflict))
}

function create() {
  const source = selected.value
  const draft = name.value.trim()
  if (!props.writable || busy.value || !draft || !commit.value || commit.value.id !== source?.commit_id) return
  run(async access => {
    const branch = await createBucketBranch(access, source, draft)
    access.signal.throwIfAborted()
    created.value = branch.name
    name.value = ''
    await refresh(access, branch.name)
  }, 'write')
}
</script>

<template>
  <button class="branches-trigger" type="button" aria-haspopup="dialog" @click="open">
    <svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" aria-hidden="true">
      <circle cx="4" cy="3" r="2"/><circle cx="4" cy="13" r="2"/><circle cx="12" cy="3" r="2"/>
      <path d="M4 5v6M12 5c0 6-8 1-8 6"/>
    </svg>
    Branches
    <span v-if="conflict" class="conflict-count" role="status" title="View saved conflict branches">
      {{ conflictCount || 1 }} {{ conflictCount > 1 ? 'conflicts' : 'conflict' }}
    </span>
  </button>
  <dialog ref="dialog" class="branch-dialog" aria-label="Bucket branches" @close="cancel">
    <header>
      <h2>Branches</h2>
      <button type="button" class="icon" title="Refresh branches" aria-label="Refresh branches"
        :disabled="saving" @click="run(access => refresh(access, selected?.name))">
        <ConsoleIcon name="refresh" />
      </button>
      <button type="button" class="icon" aria-label="Close" title="Close" @click="dialog.close()">
        <ConsoleIcon name="close" />
      </button>
    </header>
    <div class="branch-body">
      <nav aria-label="Compare branches">
        <button v-for="item in branches" :key="item.name" type="button" :disabled="saving"
          :aria-pressed="item.name === selected?.name" @click="select(item)">
          <span>{{ item.name }}</span>
          <small>
            <b v-if="item.kind === 'conflict'">Conflict</b>
            <template v-else-if="item.kind === 'main'">Default</template>
            <template v-else>Named</template>
            · Rev {{ item.revision }}
          </small>
        </button>
      </nav>
      <select v-if="selected" class="branch-switch" aria-label="Inspect branch" :disabled="saving"
        :value="selected.name" @change="select(branches.find(item => item.name === $event.target.value))">
        <option v-for="item in branches" :key="item.name" :value="item.name">
          {{ item.name }} · Rev {{ item.revision }}
        </option>
      </select>
      <section :key="selected?.name" aria-label="Branch details">
        <p v-if="created" role="status" class="success">Created {{ created }}. The original branch is unchanged.</p>
        <div v-if="selected" class="branch-title">
          <h3>{{ selected.name }}</h3>
          <span v-if="selected.root && selected.root === root" title="This root is open in the file browser">Current root</span>
        </div>
        <p v-if="selected?.kind === 'conflict'" class="notice">
          This version is saved on a conflict branch.
          <template v-if="writable">Create a named branch here to keep both main and the saved conflict intact.</template>
        </p>
        <template v-if="commit">
          <p class="commit-message">{{ commit.message || 'Latest commit' }}<span v-if="commit.author"> · {{ commit.author }}</span></p>
          <details class="signature">
            <summary>
              <ConsoleIcon name="proof" :size="16" />
              {{ commit.signer === 'gateway' ? 'Gateway merge' : 'Client signed' }}
              <code>{{ commit.id.slice(0, 12) }}</code>
            </summary>
            <div class="signing-device">
              <code>Commit · {{ commit.id }}</code>
              <template v-if="commit.signing_device">
                <strong>{{ commit.signing_device.label || commit.signing_device.name || 'Signing key' }}</strong>
                · {{ commit.format === 'ssh' ? 'SSH Ed25519' : 'Ed25519' }}
                <small v-if="commit.signing_device.label && commit.signing_device.name && commit.signing_device.label !== commit.signing_device.name">
                  Device · {{ commit.signing_device.name }}
                </small>
                <code>{{ commit.signing_device.key_id }}</code>
                <small v-if="commit.signing_device.method">
                  Gateway record · {{ deviceSource(commit.signing_device.method) }}
                  <template v-if="commit.signing_device.credential_id"> · {{ commit.signing_device.credential_id }}</template>
                  <template v-if="commit.signing_device.method !== 'gateway'"> · Device names are descriptive only.</template>
                </small>
              </template>
            </div>
          </details>
        </template>
        <form v-if="writable && commit" @submit.prevent="create">
          <input v-model="name" required maxlength="128" aria-label="New branch name" :disabled="saving"
            placeholder="New branch name" autocapitalize="off" :spellcheck="false" />
          <button type="submit" :disabled="busy || !name.trim()">Create branch</button>
        </form>
        <p v-if="failure" role="alert">{{ failure }}</p>
        <p v-if="busy" role="status">{{ saving && !created ? 'Creating branch…' : 'Loading branches and verifying changes…' }}</p>
        <p v-else-if="!commit && !failure">No commits yet.</p>
        <template v-else-if="commit">
          <div class="changes-heading">
            <h4>Changes <span v-if="!failure">{{ changes.length }}</span></h4>
            <label v-if="selected?.kind !== 'main' && main">
              <input v-model="compareMain" type="checkbox" @change="run(access => inspect(access, selected))" />
              Compare with main
            </label>
          </div>
          <template v-if="!failure">
            <small>{{ compareMain ? 'Main compared with this branch' : 'In the latest commit' }}</small>
            <input v-if="changes.length > 12" v-model="query" type="search" class="path-search" aria-label="Filter changed paths" placeholder="Filter changed paths" />
            <p v-if="!changes.length">No file or directory changes.</p>
            <p v-else-if="!filtered.length">No paths match your search.</p>
            <details v-for="row in filtered.slice(0, limit)" :key="row.path" class="change">
              <summary><b :class="row.status">{{ row.status }}</b> <span>{{ row.path }}</span></summary>
              <code v-if="row.from">Before · {{ row.from }}</code>
              <code v-if="row.to">After · {{ row.to }}</code>
            </details>
            <button v-if="filtered.length > limit" type="button" class="more" @click="limit += pageSize">
              Show more ({{ filtered.length - limit }} remaining)
            </button>
          </template>
        </template>
      </section>
    </div>
  </dialog>
</template>

<style scoped>
.branches-trigger .conflict-count {
  color: #854000;
  background: #fff1d9;
  font-size: 12px;
  font-weight: 600;
  line-height: 18px;
  white-space: nowrap;
  padding: 0 6px;
  border-radius: 9px;
}

.branch-dialog {
  --line: #e3e6e7;
  --muted: #60666d;
  color: #171a1d;
  background: white;
  border: 0;
  border-radius: 16px;
  box-shadow: 0 20px 90px #11121533;
  padding: 0;
  width: min(880px, 94vw);
  height: min(690px, 86dvh);
  max-height: 94dvh;
  overflow: hidden;
  font-size: 14px;
  line-height: 1.5;
  text-align: left;
  white-space: normal;
}
.branch-dialog::backdrop { background: #11121559; }
.branch-dialog[open] { display: flex; flex-direction: column; }
header, .branch-title, .changes-heading, form, summary, .branch-dialog label {
  display: flex;
  align-items: center;
  gap: 10px;
}
header { padding: 14px 18px 14px 24px; gap: 4px; border-bottom: 1px solid var(--line); }
h2, h3, h4 { margin: 0; font-weight: 650; letter-spacing: -.02em; }
h2 { margin-right: auto; font-size: 18px; }
h3 { font-size: 21px; line-height: 1.3; }
h4 { font-size: 16px; }
header button.icon { padding: 0; width: 36px; min-height: 36px; border-color: transparent; }
.branch-body { flex: 1; min-height: 0; display: grid; grid-template-columns: 27% minmax(0, 1fr); }
nav, section { overflow: auto; min-width: 0; overflow-wrap: anywhere; overscroll-behavior: contain; }
nav { padding: 12px; border-right: 1px solid var(--line); background: #f8f9f8; }
nav button {
  display: block;
  text-align: left;
  width: 100%;
  height: auto;
  padding: 10px 12px;
  margin-bottom: 4px;
  white-space: normal;
  overflow-wrap: anywhere;
  background: transparent;
  border: 0;
  border-radius: 9px;
  box-shadow: none;
  font-size: 14px;
}
nav button:hover:not(:disabled) { background: #ecefed; }
nav button[aria-pressed=true], nav button[aria-pressed=true]:hover:not(:disabled) { background: #e7f9c4; color: #171a1d; }
nav small { margin-top: 2px; }
nav small b { color: #864205; }
.branch-switch { display: none; }
section { padding: 24px 28px; }
.branch-title { flex-wrap: wrap; }
.branch-title span, h4 span { font-size: 12px; font-weight: 600; line-height: 1.4; padding: 3px 8px; border-radius: 6px; background: #eff1f2; }
.branch-title span { background: #ceff62; }
.branch-dialog p { margin: 12px 0; }
.branch-dialog .commit-message { margin: 8px 0 0; }
small, code { display: block; color: var(--muted); font-size: 12px; font-weight: 400; }
summary { cursor: pointer; list-style: none; }
summary::-webkit-details-marker { display: none; }
summary::after { content: ''; flex: none; margin-left: auto; width: 6px; height: 6px; border-right: 1.5px solid var(--muted); border-bottom: 1.5px solid var(--muted); transform: rotate(45deg); }
details[open] > summary::after { transform: rotate(225deg); }
.signature summary { gap: 6px; font-size: 13px; padding: 7px 5px 7px 0; color: #326045; }
.signature code, .change code { white-space: normal; }
.signature summary code { margin-left: auto; }
.signature summary::after { margin-left: 6px; }
.signing-device { background: #f6f7f8; border-radius: 8px; padding: 12px; font-size: 13px; }
.signing-device code { margin: 4px 0; }
form { margin-top: 16px; }
.branch-dialog input, .branch-dialog select { width: 100%; min-width: 0; font: inherit; padding: 8px 11px; border-color: var(--line); border-radius: 8px; }
form button[type=submit] { min-height: 39px; flex-shrink: 0; }
form button[type=submit]:not(:disabled) { background: #171a1d; border-color: #171a1d; color: white; }
form button[type=submit]:hover:not(:disabled) { background: #373c40; }
[role=alert], .success, .notice { padding: 10px 12px; border-radius: 8px; font-size: 13px; }
[role=alert] { background: #fff0f0; color: #ae2626; }
.success { background: #edf9ed; color: #245a33; }
.notice { background: #fff5df; color: #773e0f; }
.changes-heading { margin-top: 20px; padding-top: 19px; border-top: 1px solid var(--line); justify-content: space-between; flex-wrap: wrap; }
.changes-heading h4 span { vertical-align: middle; }
.changes-heading label { font-weight: 500; cursor: pointer; gap: 6px; }
.changes-heading input { width: 16px; height: 16px; padding: 0; margin: 0; accent-color: #171a1d; }
.changes-heading + small { margin: 2px 0 12px; }
.path-search { margin-bottom: 10px; }
.change { border-bottom: 1px solid var(--line); }
.change summary { padding: 10px 5px 10px 0; font-size: 13px; }
.change b { flex: 0 0 64px; font-size: 11px; font-weight: 600; text-align: center; border-radius: 5px; padding: 3px; background: #eaf1ff; color: #2855a2; }
.change .Added { background: #e3f6e8; color: #206339; }
.change .Deleted { background: #fce9e7; color: #a7302a; }
.change code { padding-bottom: 10px; }
.more { margin-top: 12px; }
@media (max-width: 640px) {
  .branch-dialog { width: 94vw; max-width: 94vw; height: 92dvh; }
  header { padding: 10px 12px 10px 16px; }
  header button.icon { width: 40px; min-height: 40px; }
  .branch-body { grid-template-columns: minmax(0, 1fr); grid-template-rows: auto minmax(0, 1fr); }
  nav { display: none; }
  .branch-dialog select.branch-switch { display: block; margin: 16px 16px 0; width: calc(100% - 32px); }
  section { padding: 16px; grid-row: 2; }
  h3 { font-size: 18px; }
  .branch-dialog input, .branch-dialog select { font-size: 16px; }
  form { flex-wrap: wrap; }
  form button[type=submit] { width: 100%; }
  .change summary { min-height: 46px; }
}
</style>
