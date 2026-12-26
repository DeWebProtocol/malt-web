<script setup>
import { computed, ref } from 'vue'
import { bucketUsageBytes, bucketUsagePercent, canManageBucket, canDeleteBucket, formatDate, formatStorage } from '../lib/bucket-display.mjs'
import BucketIcon from './BucketIcon.vue'
import ConsoleIcon from './ConsoleIcon.vue'

const props = defineProps({
  buckets: { type: Array, required: true },
  appBuckets: Map,
  selected: String,
  busy: Boolean,
  navigationBusy: Boolean
})
defineEmits(['open', 'settings'])
const query = ref('')
const order = ref('default')
const list = ref(false)
const visible = computed(() => {
  const find = query.value.trim().toLowerCase()
  const items = props.buckets.filter(b => !find || [b.name, b.id].some(text => text.toLowerCase().includes(find)))
  if (order.value === 'name') items.sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }))
  if (order.value === 'usage') items.sort((a, b) => bucketUsageBytes(b) - bucketUsageBytes(a))
  if (order.value === 'recent') items.sort((a, b) => Date.parse(b.updated_at) - Date.parse(a.updated_at))
  return items
})
</script>

<template>
  <div class="collection-bar">
    <label class="search-field">
      <ConsoleIcon name="search" />
      <input v-model="query" type="search" aria-label="Search Buckets" placeholder="Search Buckets" />
    </label>
    <select v-model="order" aria-label="Sort Buckets">
      <option value="default">Default</option>
      <option value="recent">Updated</option>
      <option value="name">Name A–Z</option>
      <option value="usage">Most used</option>
    </select>
    <div class="view-switch" role="group" aria-label="Bucket view">
      <button type="button" aria-label="Grid view" title="Grid view" :aria-pressed="!list" @click="list = false"><ConsoleIcon name="grid" /></button>
      <button type="button" aria-label="List view" title="List view" :aria-pressed="list" @click="list = true"><ConsoleIcon name="list" /></button>
    </div>
  </div>
  <ul v-if="visible.length" class="malt-app__bucket-table" :class="{ compact: list }">
    <li v-for="bucket in visible" :key="bucket.id" class="tile" :class="{ current: bucket.id === selected }">
      <button type="button" class="malt-app__bucket-card" :aria-current="bucket.id === selected ? 'true' : undefined" :title="bucket.name + ' · ' + bucket.id"
        :disabled="navigationBusy || bucket.state === 'archived'"
        @click="$emit('open', bucket)">
        <span v-if="appBuckets?.has(bucket.id)" class="app-badge"><ConsoleIcon name="grid" :size="20" /><span>{{ appBuckets.get(bucket.id) }}</span></span>
        <BucketIcon v-else :encrypted="bucket.encryption === 'e2ee'" :archived="bucket.state === 'archived'" />
        <strong>{{ bucket.name }}</strong>
        <span class="tile-info">
          <span class="access" :class="{ restricted: bucket.state !== 'active' }">
            {{ bucket.state === 'read_only' ? 'Read only' : bucket.state === 'archived' ? 'Archived' : bucket.role }}
          </span>
          <span v-if="bucket.encryption === 'e2ee'" class="extension-label">Open in MALT Extension ↗</span>
          <span v-else class="updated">{{ formatDate(bucket.updated_at) }}</span>
        </span>
        <span v-if="bucket.quota_bytes > 0" class="capacity">
          <span class="meter"><i :style="{ width: bucketUsagePercent(bucket) + '%' }" :class="{ near: bucketUsagePercent(bucket) >= 90 }"></i></span>
          <span>{{ formatStorage(bucketUsageBytes(bucket)) }} <span class="of">of</span> {{ formatStorage(bucket.quota_bytes) }}</span>
        </span>
        <span v-else class="capacity">
          <span>{{ formatStorage(bucketUsageBytes(bucket)) }} used · Account quota only</span>
        </span>
        <span class="malt-app__sr-only">{{ bucket.id }}</span>
      </button>
      <button v-if="!bucket.encryption && (canManageBucket(bucket) || canDeleteBucket(bucket))"
        class="tile-actions" type="button" :aria-label="'Settings for ' + bucket.name" title="Bucket settings"
        :disabled="busy" @click="$emit('settings', bucket)">
        <ConsoleIcon name="more" /><span class="malt-app__sr-only">Settings</span>
      </button>
    </li>
  </ul>
  <div v-else class="no-match" role="status">
    No matching Buckets.
    <button type="button" @click="query = ''">Clear search</button>
  </div>
</template>

<style scoped>
.collection-bar, .view-switch, .tile-info { display: flex; align-items: center; gap: 10px; }
.collection-bar { margin: 30px 0 16px; }
.collection-bar select { width: auto; font-size: 13px; height: 38px; font-weight: 500; }
.view-switch { background: #e9ecee; padding: 3px; border-radius: 9px; gap: 2px; }
.view-switch button { padding: 0 9px; min-height: 32px; border: 0; color: #606970; background: transparent; }
.view-switch [aria-pressed="true"] { background: white; color: #171a1d; box-shadow: 0 1px 4px #18210a20; }
.malt-app__bucket-table { margin: 0; padding: 0; list-style: none; display: grid; gap: 16px; grid-template-columns: repeat(4, minmax(0, 1fr)); }
.tile { position: relative; min-width: 0; }
.tile .malt-app__bucket-card {
  width: 100%; min-height: 208px; height: 100%; display: grid; align-content: start; gap: 0;
  grid-template-columns: minmax(0, 1fr); align-items: center; justify-items: start;
  border-radius: 15px; padding: 17px 20px 20px; text-align: left; background: #fff;
  color: #171a1d; box-shadow: 0 2px 3px #17211104; transition: box-shadow .16s, border-color .16s;
}
.tile.current .malt-app__bucket-card { border-color: #8ca364; }
.tile:hover .malt-app__bucket-card:not(:disabled) { background: #fff; border-color: #b0b9ab; box-shadow: 0 5px 18px #1d2b1710; }
.tile .bucket-icon { width: 65px; margin: -2px 0 10px -4px; }
.app-badge { display: inline-flex; align-items: center; gap: 6px; padding: 8px 10px; margin-bottom: 19px; background: #cdfc5f; font-size: 13px; font-weight: 650; border-radius: 10px; }
.app-badge { max-width: 90%; }
.app-badge span { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; max-width: 100%; }
.compact .app-badge { flex-direction: column; margin: 0; gap: 1px; font-size: 10px; padding: 5px; }
.tile strong { font-size: 16px; font-weight: 650; line-height: 24px; letter-spacing: -.025em; width: calc(100% - 26px); text-overflow: ellipsis; overflow: hidden; white-space: nowrap; }
.tile-info, .capacity { font-weight: 450; color: #606971; font-size: 12px; }
.tile-info { margin: 5px 0 20px; gap: 8px; flex-wrap: wrap; }
.access { font-weight: 550; text-transform: capitalize; }
.access.restricted { color: #905421; }
.updated::before, .extension-label::before { content: "·"; margin-right: 8px; }
.capacity { display: flex; flex-direction: column; gap: 7px; width: 100%; font-variant-numeric: tabular-nums; }
.meter { display: block; overflow: hidden; border-radius: 3px; height: 4px; background: #edf0f1; }
.meter i { display: block; background: #4b5652; height: 100%; border-radius: inherit; }
.meter .near { background: #cf7b24; }
.tile .tile-actions { position: absolute; top: 78px; right: 10px; min-height: 36px; width: 32px; padding: 0; border: 0; background: transparent; opacity: 0; }
.tile:hover .tile-actions, .tile:focus-within .tile-actions { opacity: 1; }
.compact { grid-template-columns: 1fr; gap: 6px; }
.compact .malt-app__bucket-card { min-height: 72px; grid-template-columns: 48px minmax(0, 1.25fr) minmax(165px, 1fr) minmax(150px, .8fr); padding: 10px 56px 10px 18px; border-radius: 10px; }
.compact .bucket-icon { width: 38px; margin: 0; }
.compact strong { font-size: 14px; }
.compact .tile-info { margin: 0; padding-right: 12px; }
.compact .tile-actions { top: calc(50% - 18px); }
.no-match { text-align: center; padding: 44px 0; }
.no-match button { margin-left: 8px; }
@media (max-width: 1050px) { .malt-app__bucket-table:not(.compact) { grid-template-columns: repeat(3, minmax(0, 1fr)); } }
@media (hover: none), (pointer: coarse) { .tile .tile-actions { opacity: 1; } }
@media (max-width: 780px) {
  .malt-app__bucket-table:not(.compact) { grid-template-columns: repeat(2, minmax(0, 1fr)); }
  .compact .malt-app__bucket-card { grid-template-columns: 46px minmax(0, 1fr) 120px; }
  .compact .tile-info { grid-column: 2; }
  .compact .bucket-icon, .compact .app-badge { grid-row: 1 / 3; }
  .compact .capacity { grid-column: 3; grid-row: 1 / 3; }
}
@media (max-width: 580px) {
  .collection-bar { margin: 20px 0 12px; gap: 6px; flex-wrap: wrap; }
  .collection-bar select { max-width: 96px; padding: 4px; font-size: 12px; }
  .view-switch button { padding: 0 6px; }
  .malt-app__bucket-table { gap: 10px; }
  .tile .malt-app__bucket-card { min-height: 169px; padding: 11px; border-radius: 12px; }
  .tile .bucket-icon { width: 49px; margin: 0 0 4px; }
  .tile strong { font-size: 14px; width: calc(100% - 18px); }
  .tile .tile-actions { top: 54px; right: 0; opacity: 1; }
  .tile-info { gap: 0; margin: 0 0 14px; }
  .updated, .extension-label::before, .tile-info:has(.extension-label) .access { display: none; }
  .tile-info, .capacity { font-size: 11px; }
  .compact .malt-app__bucket-card { min-height: 0; padding: 12px 38px 12px 10px; grid-template-columns: 40px minmax(0, 1fr); }
  .compact .capacity { grid-column: 2; grid-row: auto; gap: 4px; margin-top: 6px; }
  .compact .bucket-icon { width: 32px; align-self: start; }
  .compact .tile-actions { top: 8px; }
}
@media (max-width: 359px) {
  .collection-bar .search-field { flex-basis: 100%; }
  .collection-bar select { flex: 1; max-width: none; }
  .tile .capacity { align-self: end; }
  .tile .malt-app__bucket-card { grid-template-rows: auto auto 1fr auto; align-content: stretch; }
  .compact .malt-app__bucket-card { grid-template-rows: auto; }
}
</style>
