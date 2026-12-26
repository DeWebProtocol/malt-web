<script setup>
import { computed, onMounted, onBeforeUnmount, ref, shallowRef } from 'vue'
import { migrationPlan } from '../apps/migration.mjs'
import { getCatalog, getPackage, inspectRelease } from '../apps/packages.mjs'
import { transportLimit } from '../../../studio-apps/release.mjs'
import AppReview from './AppReview.vue'
import ConsoleIcon from './ConsoleIcon.vue'

const props = defineProps({ current: Object, disabled: Boolean, localOnly: Boolean })
const selection = defineModel()
const catalog = shallowRef([])
const loading = ref(!props.localOnly)
const query = ref('')
const tag = ref('')
const tags = computed(() => [...new Set(catalog.value.flatMap(entry => entry.tagIds))].sort())
const results = computed(() => {
  const term = query.value.trim().toLowerCase()
  return catalog.value.filter(({ manifest, tagIds }) =>
    (!tag.value || tagIds.includes(tag.value)) &&
    [manifest.id, manifest.name, manifest.description, ...tagIds].some(text => text.toLowerCase().includes(term)))
})
const loadingPackage = ref(false)
const failure = ref('')
const input = ref()
const controller = new AbortController()
onMounted(async () => {
  if (props.localOnly) return
  try {
    const entries = await getCatalog(controller.signal)
    catalog.value = entries.filter(entry => entry.status === 'published' && (!props.current ||
      (props.current.pkg.manifest.id === entry.manifest.id && props.current.publisherId === entry.publisherId)))
  } catch {
    failure.value = 'Store unavailable. You can still preview a local release.'
  } finally {
    loading.value = false
  }
})
onBeforeUnmount(() => controller.abort())

async function select(load) {
  if (loadingPackage.value || props.disabled) return
  failure.value = ''
  selection.value = null
  loadingPackage.value = true
  try {
    const app = await load()
    if (controller.signal.aborted) return
    if (props.current && app.pkg.manifest.id !== props.current.pkg.manifest.id) {
      throw new Error('Select a release of ' + props.current.pkg.manifest.id + '.')
    }
    if (props.current && app.pkg.manifest.dataVersion !== props.current.pkg.manifest.dataVersion) {
      migrationPlan(props.current, app)
    }
    selection.value = app
  } catch (err) {
    failure.value = err instanceof SyntaxError ? 'Invalid package JSON.' : err.message
  } finally {
    loadingPackage.value = false
  }
}

function importFile(event) {
  const file = event.target.files?.[0]
  event.target.value = ''
  if (!file) return
  select(async () => {
    if (file.size > transportLimit) throw new Error('Studio release exceeds 16 MiB')
    return inspectRelease(new Uint8Array(await file.arrayBuffer()))
  })
}
</script>

<template>
  <div class="app-picker">
    <div class="source">
      <strong>{{ localOnly ? 'Development' : current ? 'Versions' : 'App Store' }}</strong>
      <input ref="input" type="file" accept=".studio.json,.json" hidden aria-label="App package" @change="importFile" />
      <button type="button" :disabled="disabled || loadingPackage" @click="input.click()">
        <ConsoleIcon name="upload" :size="15" />Local preview
      </button>
    </div>
    <div v-if="catalog.length && !current" class="filters">
      <input v-model="query" aria-label="Search apps" type="search" placeholder="Search apps or tags"
        @keydown.enter.prevent @input="selection = null" :disabled="disabled || loadingPackage" />
      <select v-model="tag" aria-label="Filter by tag" :disabled="disabled || loadingPackage" @change="selection = null">
        <option value="">All tags</option>
        <option v-for="key of tags" :key="key" :value="key">{{ key }}</option>
      </select>
    </div>
    <small v-if="loadingPackage || loading" role="status">{{ loadingPackage ? 'Checking package…' : 'Loading catalog…' }}</small>
    <small v-else-if="!localOnly && !results.length && !failure">No matching releases</small>
    <div v-if="results.length" class="choices">
      <button v-for="item in results" :key="item.root" type="button"
        :disabled="disabled || loadingPackage || current?.release === item.root"
        :aria-pressed="selection?.source === 'store' && selection.release === item.root" @click="select(() => getPackage(item, controller.signal))">
        <span class="initial">{{ item.manifest.name.slice(0,1) }}</span>
        <span class="app-name">{{ item.manifest.name }}<small>{{ item.tagIds.join(' · ') || item.manifest.id }}</small></span>
        <small>{{ item.manifest.version }}{{ current?.release === item.root ? ' · Installed' : '' }}</small>
      </button>
    </div>
    <p v-if="failure" class="malt-app__error" role="alert">{{ failure }}</p>
    <AppReview v-if="selection" :release="selection" />
    <small v-if="selection?.source === 'store' && current && selection.pkg.manifest.dataVersion !== current.pkg.manifest.dataVersion">
      Review data upgrade from format {{ current.pkg.manifest.dataVersion }} to {{ selection.pkg.manifest.dataVersion }}.
      The selected release will receive a temporary copy of this Bucket's records. Confirm the result before saving.
    </small>
    <small v-else-if="selection?.source === 'store' && current">Only the release binding will change. Existing data stays in this Bucket.</small>
    <small v-else-if="localOnly || selection?.source === 'local'">Read-only preview in this tab. Editing needs your confirmation. No code is installed.</small>
  </div>
</template>

<style scoped>
.app-picker { display: grid; gap: 10px; min-width: 0; }
.source, .choices button { display: flex; align-items: center; justify-content: space-between; gap: 6px; }
.source { font-size: 14px; }
.source input[hidden] { display: none; }
.choices { display: grid; grid-template-columns: minmax(0, 1fr); gap: 8px; max-height: 190px; overflow: auto; }
.choices button { min-width: 0; padding: 12px; height: auto; }
.choices button[aria-pressed=true] { background: #f0fadc; border-color: #89ad38; }
.initial { display: grid; place-items: center; flex: none; width: 26px; height: 26px; border-radius: 8px; background: #cdfc5f; font-weight: 700; }
.app-name { flex: 1; text-align: left; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
small { font-size: 12px; color: #59686d; line-height: 1.45; font-weight: 400; }
.filters { display: grid; grid-template-columns: minmax(0, 1fr) minmax(124px, 34%); gap: 8px; }
.filters input,.filters select { width: 100%; min-width: 0; border: 1px solid #d5dadd; background: white; color: #20282c; font: inherit; font-size: 13px; padding: 8px; border-radius: 9px; }
@media (max-width: 365px) {
  .filters { grid-template-columns: minmax(0, 1fr); }
  .source { flex-wrap: wrap; }
}
.app-name small { display: block; overflow: hidden; text-overflow: ellipsis; }
.choices button:nth-child(even) .initial { background: #d7ebff; }
</style>
