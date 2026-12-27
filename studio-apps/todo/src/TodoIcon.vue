<script setup>
defineProps({ name: { type: String, required: true }, size: { type: Number, default: 18 } })
const paths = {
  grip: 'M9 5h.1M15 5h.1M9 12h.1M15 12h.1M9 19h.1M15 19h.1',
  todo: 'm3 6 2 2 4-4m-6 9 2 2 4-4m-6 9 2 2 4-4M13 6h8m-8 7h8m-8 7h8',
  tasks: 'M4 4v14h6M4 11h6M10 4h11M14 11h7M14 18h7',
  next: 'M6 20V4m-4 4 4-4 4 4m3-2h8m-8 6h6m-6 6h4',
  plus: 'M12 5v14M5 12h14',
  down: 'm6 9 6 6 6-6',
  list: 'M8 5h13M8 12h13M8 19h13M3 5h.6M3 12h.6M3 19h.6'
}
</script>

<template>
  <svg :width="size" :height="size" viewBox="0 0 24 24" aria-hidden="true" fill="none"
       stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" stroke-width="1.8">
    <path :d="paths[name]" />
  </svg>
</template>
