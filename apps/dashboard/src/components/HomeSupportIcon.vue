<script setup lang="ts">
defineProps<{ name: string }>()
</script>

<template>
  <svg viewBox="0 0 32 32" fill="none" stroke="currentColor" stroke-width="1.7"
    stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
    <g v-if="name === 'services'">
      <rect x="3" y="4" width="26" height="9" rx="2.5" /><rect x="3" y="19" width="26" height="9" rx="2.5" />
      <path d="M8 8.5h.2m-.2 15h.2m13-15h3m-3 15h3M16 13v6" />
    </g>
    <path v-else-if="name === 'activity'" d="M2 17h6l4-11 5 21 5-14 3 4h5" />
    <path v-else-if="name === 'refresh'" d="M27 12A11 11 0 0 0 7 8l-3 4m0-6v6h6m-5 8a11 11 0 0 0 20 4l3-4m0 6v-6h-6" />
    <path v-else-if="name === 'clock'" d="M16 9v8l5 3m8-4A13 13 0 1 1 3 16a13 13 0 0 1 26 0Z" />
    <g v-else-if="name === 'recordings'"><circle cx="16" cy="16" r="12" /><circle cx="16" cy="16" r="5" fill="currentColor" stroke="none" /></g>
    <path v-else-if="name === 'downloads'" d="M16 3v16m-6-6 6 6 6-6M5 20v7h22v-7" />
    <g v-else-if="name === 'devices'"><rect x="3" y="4" width="19" height="17" rx="2" /><rect x="20" y="13" width="9" height="15" rx="2" /><path d="M12 22v5m-5 0h10m7.5-3h.1" /></g>
    <g v-else-if="name === 'tv'"><rect x="3" y="10" width="26" height="19" rx="3" /><path d="m9 3 7 7 7-7" /></g>
    <path v-else-if="name === 'alert'" d="M16 10v8m0 4h.1M14.3 4.6a2 2 0 0 1 3.4 0l11 20a2 2 0 0 1-1.8 3H5.1a2 2 0 0 1-1.8-3Z" />
    <path v-else-if="name === 'up'" d="M16 27V5m-8 8 8-8 8 8" />
  </svg>
</template>
