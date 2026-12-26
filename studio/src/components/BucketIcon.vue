<script setup>
import { useId } from 'vue'
defineProps({ encrypted: Boolean, archived: Boolean })
const id = useId()
</script>

<template>
  <svg class="bucket-icon" :class="{ encrypted, archived }" viewBox="0 0 80 72" aria-hidden="true">
    <defs>
      <linearGradient :id="id" x2="0.16" y2="1">
        <stop stop-color="var(--folder-lit)" />
        <stop offset="1" stop-color="var(--folder-edge)" />
      </linearGradient>
    </defs>
    <path d="M5 56V14q0-5 5-5h18q3 0 5 2l6 6h27q6 0 6 6v32q0 6-6 6H11q-6 0-6-5Z" fill="var(--folder-back)"/>
    <path d="m12 24 51-8a3 3 0 0 1 4 3l2 26-57 6Z" fill="#e9edec" stroke="#0001" />
    <path d="m13 27 52-6q4-.5 4 3v24H13Z" fill="white" stroke="#0001" />
    <path d="M5 56V31q0-4 5-4h62q5 0 4 5l-5 25q-.8 5-6 5H11q-6 0-6-6Z" :fill="'url(#' + id + ')'" stroke="#11121518" />
    <path v-if="encrypted" d="M34 43h12v10H34zM36 43v-3a4 4 0 0 1 8 0v3" fill="none" stroke="var(--folder-ink)" stroke-width="2.4" stroke-linejoin="round"/>
    <path v-else d="M30 41h4v12h-4zm4-4h4v4h-4zm4 4h4v8h-4zm4-4h4v4h-4zm4 4h4v12h-4z" transform="matrix(1 0 -.09 1 4 0)" fill="var(--folder-ink)"/>
  </svg>
</template>

<style scoped>
.bucket-icon {
  --folder-lit: #dcff88;
  --folder-edge: #b5ea48;
  --folder-back: #709b24;
  --folder-ink: #253109;
  filter: drop-shadow(0 3px 2px #20291214);
}
.encrypted {
  --folder-lit: #41464d;
  --folder-edge: #1b1d22;
  --folder-back: #15161a;
  --folder-ink: #cdff62;
}
.archived {
  --folder-lit: #e4e7ec;
  --folder-edge: #c9ced3;
  --folder-back: #949b9e;
  --folder-ink: #686f77;
}
</style>
