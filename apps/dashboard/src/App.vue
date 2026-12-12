<script setup lang="ts">
import { nextTick, onBeforeUnmount, onMounted } from 'vue'
import { RouterView, useRouter } from 'vue-router'
import NavigationRail from './components/NavigationRail.vue'
import { useSpatialNavigation } from './composables/useSpatialNavigation'
import { useDashboardStore } from './stores/dashboard'
import { useDoorbellStore } from './stores/doorbell'
import { useGatewayAuthStore } from './stores/gatewayAuth'

// Single keyboard handler for the whole app; views must not register their own.
useSpatialNavigation()

const auth = useGatewayAuthStore()
const dashboard = useDashboardStore()
const doorbell = useDoorbellStore()
const router = useRouter()

const RECONNECT_INTERVAL_MS = 15000
let reconnectTimer: ReturnType<typeof setInterval> | null = null

async function focusSection(hash: string) {
  await nextTick()
  if (!hash) return
  document.getElementById(hash.slice(1))?.focus()
}

function viewDoorbellFromBanner() {
  doorbell.dismissRingBanner()
  void router.push({ path: '/doorbell', query: { autoplay: '1' } })
}

function reconnectIfNeeded() {
  if (auth.authState === 'revoked') return
  if (dashboard.dataSource !== 'live' || auth.authState === 'offline') {
    void dashboard.load()
    void doorbell.fetchStatus()
  }
  if (!doorbell.sseConnected) {
    doorbell.disconnectEvents()
    doorbell.connectEvents()
  }
}

function onOnline() {
  reconnectIfNeeded()
}

function onVisibilityChange() {
  if (document.visibilityState === 'visible') {
    reconnectIfNeeded()
  }
}

onMounted(() => {
  doorbell.connectEvents()
  window.addEventListener('online', onOnline)
  document.addEventListener('visibilitychange', onVisibilityChange)
  reconnectTimer = setInterval(() => {
    if (dashboard.dataSource !== 'live' || auth.authState === 'offline') {
      reconnectIfNeeded()
    }
  }, RECONNECT_INTERVAL_MS)
})

onBeforeUnmount(() => {
  window.removeEventListener('online', onOnline)
  document.removeEventListener('visibilitychange', onVisibilityChange)
  if (reconnectTimer) {
    clearInterval(reconnectTimer)
    reconnectTimer = null
  }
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
