<script setup>
defineProps({ name: { type: String, required: true }, size: { type: Number, default: 18 } })
const paths = {
  ticket:'M5 3l3 2 4-2 4 2 3-2v18l-3-2-4 2-4-2-3 2zM8 9h8m-8 4h8m-8 3h4',
  play:'M7 4l12 8-12 8z',
  pause:'M8 5v14m8-14v14',
  inbox:'M3 13l3-9h12l3 9v6H3zM3 13h5l2 3h4l2-3h5',
  habits:'M12 3a9 9 0 1 0 9 9M12 7a5 5 0 1 0 5 5m-5 0 8-8m-3 3V4l3-2v3h3l-3 3h-3',
  review:'M8 5H4v16h16V5h-4M8 3h8v4H8zM8 12h8m-8 4h5',
  board: 'M3 4h18v16H3zM9 4v16M15 4v16M5.5 8h1M11.5 8h1M17.5 8h1M5.5 12h1',
  now: 'M12 3a9 9 0 1 0 .01 0M12 7v5l4 2',
  today: 'M7 12a5 5 0 1 0 10 0 5 5 0 1 0-10 0M12 2v2m0 16v2M2 12h2m16 0h2M5 5l1 1m12 12 1 1M5 19l1-1M18 6l1-1',
  calendar: 'M4 4h16v16H4zM4 9h16M4 14h16M10 9v11M15 9v11',
  waiting: 'M5 3h14M5 21h14M7 3v5l10 8v5M17 3v5L7 16v5',
  graph: 'M3 4h6v5H3zM3 15h6v5H3zM15 9h6v6h-6zM9 6l6 5M9 18l6-5',
  grip: 'M9 5h.1M15 5h.1M9 12h.1M15 12h.1M9 19h.1M15 19h.1',
  todo: 'm3 6 2 2 4-4m-6 9 2 2 4-4m-6 9 2 2 4-4M13 6h8m-8 7h8m-8 7h8',
  tasks: 'M4 4v14h6M4 11h6M10 4h11M14 11h7M14 18h7',
  next: 'M6 20V4m-4 4 4-4 4 4m3-2h8m-8 6h6m-6 6h4',
  check:'m5 12 4 4L19 6',
  trash:'M3 6h18M9 6V3h6v3M6 6l1 15h10l1-15M10 10v7m4-7v7',
  plus: 'M12 5v14M5 12h14',
  close: 'M6 6l12 12M18 6 6 18',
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
