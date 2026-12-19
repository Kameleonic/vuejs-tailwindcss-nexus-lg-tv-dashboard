<script setup lang="ts">
defineProps<{ name: string }>()
</script>

<template>
  <svg v-if="name === 'brand'" viewBox="0 0 58 52" aria-hidden="true" fill="none">
    <path d="M5 48V5l42 27" stroke="#00dbd9" stroke-width="5" />
    <path d="m5 48 19-15" stroke="#007e8c" stroke-width="5" />
    <path d="M53 4v44L10 21" stroke="#df168f" stroke-width="5" />
    <path d="m53 4-18 15" stroke="#8e145f" stroke-width="5" />
  </svg>
  <svg v-else viewBox="0 0 32 32" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.8"
    stroke-linecap="round" stroke-linejoin="round">
    <path v-if="name === 'home'" d="M3 13 16 3l13 10v14a1 1 0 0 1-1 1h-9v-5h-6v5H4a1 1 0 0 1-1-1Z" />
    <g v-else-if="name === 'library'">
      <path d="m2 11 12-7a4 4 0 0 1 4 0l12 7a1 1 0 0 1 0 2l-12 7a4 4 0 0 1-4 0L2 13a1 1 0 0 1 0-2Z" />
      <path d="m6 15-4 2a1 1 0 0 0 0 2l12 7a4 4 0 0 0 4 0l12-7a1 1 0 0 0 0-2l-4-2M6 22l-4 2a1 1 0 0 0 0 2l12 7a4 4 0 0 0 4 0l12-7a1 1 0 0 0 0-2l-4-2" transform="translate(0 -1) scale(1 .93)" />
      <path d="m14 9 5 3-5 3Z" fill="currentColor" stroke="none" />
    </g>
    <g v-else-if="name === 'tv'"><rect x="2" y="10" width="28" height="19" rx="4" /><path d="m8 2 8 8 8-8" /></g>
    <path v-else-if="name === 'music'" d="M11 24V7l16-4v17M11 24c0 5-9 6-9 1s9-6 9-1Zm16-4c0 5-9 6-9 1s9-6 9-1ZM11 11l16-4" />
    <g v-else-if="name === 'gaming'">
      <path d="M10 7c-5-1-7 3-9 14-1 7 4 7 7 3l3-3h10l3 3c3 4 8 4 7-3-2-11-4-15-9-14l-6 1Z" />
      <path d="M7 14h6m-3-3v6m12-5h.1m4 3h.1m-4 3h.1m-4-3h.1" />
    </g>
    <g v-else-if="name === 'doorbell'">
      <rect x="6" y="2" width="20" height="28" rx="5" /><circle cx="16" cy="11" r="4" />
      <path d="M16 24h.1" />
    </g>
    <path v-else-if="name === 'iot'" d="M3 13 16 3l13 10M6 12v15h5m15-15v15h-6m-4 0v-5m-4-5h8v2a4 4 0 0 1-8 0zm2 0v-4m4 4v-4" />
    <g v-else-if="name === 'washer'">
      <rect x="4" y="2" width="24" height="28" rx="3" />
      <circle cx="16" cy="19" r="6" />
      <path d="M4 9h24M9 5.5h2m10 0h2" />
    </g>
    <g v-else-if="name === 'desktop'"><rect x="2" y="3" width="28" height="19" rx="3" /><path d="M16 22v7m-8 0h16" /></g>
    <path v-else-if="name === 'activity'" d="M1 17h7l4-11 6 23 4-12h9" />
    <g v-else-if="name === 'mission'">
      <circle cx="16" cy="16" r="12" /><circle cx="16" cy="16" r="6" />
      <path d="M16 16 27 5M16 1v5m0 20v5M1 16h5m20 0h5" />
    </g>
    <g v-else-if="name === 'pair'">
      <path d="m12 2 1-1h6l1 4 3 1 4-2 3 4-3 3 1 3 3 1v5l-4 1-1 3 1 4-4 2-3-3-3 1-1 3h-5l-1-4-3-1-3 1-3-4 3-3-1-3-3-1v-5l4-1 1-3-1-3 4-3 3 3 3-1Z" transform="translate(1 1) scale(.94)" />
      <circle cx="16" cy="16" r="5" />
    </g>
    <path v-else-if="name === 'play'" d="m8 4 21 12L8 28Z" fill="currentColor" />
    <g v-else-if="name === 'info'"><circle cx="16" cy="16" r="14" /><path d="M16 14v9m0-14h.1" /></g>
    <path v-else-if="name === 'wifi'" d="M2 11a22 22 0 0 1 28 0M6 16a15 15 0 0 1 20 0m-15 5a8 8 0 0 1 10 0m-5 5h.1" stroke-width="2.6" />
  </svg>
</template>
