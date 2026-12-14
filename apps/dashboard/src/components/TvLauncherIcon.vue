<script setup lang="ts">
import { WEBOS_APP_IDS } from '../services/webos'

defineProps<{ appId: string }>()
</script>

<template>
  <svg viewBox="0 0 32 32" fill="none" stroke="currentColor" stroke-width="1.8"
    stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
    <g v-if="appId === WEBOS_APP_IDS.youtube">
      <rect x="3" y="7" width="26" height="18" rx="5" /><path d="m13 12 7 4-7 4Z" fill="currentColor" />
    </g>
    <g v-else-if="appId === WEBOS_APP_IDS.netflix">
      <rect x="3" y="5" width="26" height="22" rx="3" /><path d="M9 5v22M23 5v22M3 12h6m-6 8h6m14-8h6m-6 8h6" />
    </g>
    <g v-else-if="appId === WEBOS_APP_IDS.primeVideo">
      <path d="m11 4 14 8-14 8ZM4 24c7 5 16 5 24 0m-6-1 6 1-2 5" />
    </g>
    <path v-else-if="appId === WEBOS_APP_IDS.disneyPlus" d="m16 3 3.7 7.9 8.8 1-6.5 6 1.9 8.7-7.9-4.3-7.9 4.3 1.9-8.7-6.5-6 8.8-1Z" />
    <path v-else-if="appId === WEBOS_APP_IDS.moonlight" d="M17 4a12 12 0 1 0 11 16A11 11 0 0 1 17 4Zm7 1v8m-4-4h8" />
    <g v-else><rect x="2" y="10" width="28" height="19" rx="4" /><path d="m8 2 8 8 8-8" /></g>
  </svg>
</template>
