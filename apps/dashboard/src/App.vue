<script setup lang="ts">
import { nextTick, onBeforeUnmount, onMounted } from 'vue'
import { RouterView, useRouter } from 'vue-router'
import NavigationRail from './components/NavigationRail.vue'
import { useSpatialNavigation } from './composables/useSpatialNavigation'
import { useDoorbellStore } from './stores/doorbell'

// Single keyboard handler for the whole app; views must not register their own.
useSpatialNavigation()

const doorbell = useDoorbellStore()
const router = useRouter()

async function focusSection(hash: string) {
  await nextTick()
  if (!hash) return
  document.getElementById(hash.slice(1))?.focus()
}

function viewDoorbellFromBanner() {
  doorbell.dismissRingBanner()
  void router.push({ path: '/doorbell', query: { autoplay: '1' } })
}

onMounted(() => {
  doorbell.connectEvents()
})

onBeforeUnmount(() => {
  doorbell.disconnectEvents()
})
</script>

<template>
  <div v-if="doorbell.ringBanner.visible" class="ring-banner" role="alert" aria-live="assertive">
    <button
      type="button"
      class="ring-banner-action"
      data-spatial-focus
      @click="viewDoorbellFromBanner"
    >
      <span class="ring-banner-dot" aria-hidden="true">◉</span>
      <span>{{ doorbell.ringBanner.message }}</span>
    </button>
    <button
      type="button"
      class="ring-banner-dismiss"
      data-spatial-focus
      @click="doorbell.dismissRingBanner()"
    >
      Dismiss
    </button>
  </div>
  <NavigationRail @select="focusSection" />
  <RouterView />
</template>
