<script setup>
import { computed } from 'vue'
const props = defineProps({ release: { type: Object, required: true } })
const manifest = computed(() => props.release.pkg.manifest)
</script>

<template>
  <div class="app-review">
    <header><strong>{{ manifest.name }}</strong><span>{{ manifest.version }}</span></header>
    <small>{{ manifest.id }} · {{ release.source === 'local' ? 'Local build' : release.publisherId || 'Embedded app' }}</small>
    <p>{{ manifest.description }}</p>
    <div v-if="release.source !== 'local'">{{ manifest.permissions && !manifest.permissions.includes('data.write') ? 'Read' : 'Read and change' }} data in this Bucket</div>
    <p v-if="release.releaseNotes">{{ release.releaseNotes }}</p>
    <details v-if="release.release"><summary>Release Root · {{ release.release.slice(0, 15) }}…</summary><code>{{ release.release }}</code></details>
    <details v-else><summary>Package SHA-256 · {{ release.sha256.slice(0, 12) }}…</summary><code>{{ release.sha256 }}</code></details>
    <p>Only open apps you trust. Data is unencrypted and readable by content CID.</p>
  </div>
</template>

<style scoped>
.app-review { display: grid; gap: 6px; border: 1px solid #cbd8b4; background: #f7fbee; border-radius: 12px; padding: 14px; font-size: 13px; overflow-wrap: anywhere; }
header { display: flex; gap: 10px; align-items: baseline; justify-content: space-between; }
strong { font-size: 16px; }
header span, small, summary, p { color: #596463; }
summary { cursor: pointer; }
code { word-break: break-all; }
p { margin: 0; font-size: 12px; }
</style>
