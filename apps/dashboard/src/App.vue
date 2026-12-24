<script setup lang="ts">
import { nextTick, onBeforeUnmount, onMounted, provide, ref, watch } from 'vue'
import { RouterView, useRouter } from 'vue-router'
import AmbientOverlay from './components/AmbientOverlay.vue'
import NavigationRail from './components/NavigationRail.vue'
import RingBanner from './components/RingBanner.vue'
import { useAmbientIdle } from './composables/useAmbientIdle'
import { useBackLayer } from './composables/useBackLayer'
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
const hidden = ref(document.hidden)
const inactiveRoutes = ['/music', '/doorbell', '/pair']
const { ambientActive, close, refresh } = useAmbientIdle(() =>
  inactiveRoutes.includes(router.currentRoute.value.path)
  || doorbell.ringBanner.visible || doorbell.isLive || doorbell.isWaking
  || doorbell.status.state === 'ringing',
)

provide('ambienceCovered', ambientActive)
useBackLayer(() => ambientActive.value, () => close(true))

watch(() => router.currentRoute.value.path, () => {
  close(false)
  refresh()
})

const RECONNECT_INTERVAL_MS = 15000
let reconnectTimer: ReturnType<typeof setInterval> | null = null

async function focusSection(hash: string) {
  await nextTick()
  if (!hash) return
  document.getElementById(hash.slice(1))?.focus()
}

function reconnectIfNeeded() {
  if (auth.authState === 'revoked') return
  if (dashboard.dataSource !== 'live' || dashboard.stale || auth.authState === 'offline') {
    void dashboard.load()
    void doorbell.fetchStatus()
  }
  else if (!doorbell.gatewayReachable) void doorbell.fetchStatus()
  if (!doorbell.sseConnected) {
    doorbell.disconnectEvents()
    doorbell.connectEvents()
  }
}

function onOnline() {
  reconnectIfNeeded()
}

function onVisibilityChange() {
  hidden.value = document.hidden
  if (document.visibilityState === 'visible') {
    reconnectIfNeeded()
    if (dashboard.dataSource === 'live') void dashboard.refreshLive()
  }
}

onMounted(() => {
  doorbell.connectEvents()
  dashboard.startPolling()
  window.addEventListener('online', onOnline)
  document.addEventListener('visibilitychange', onVisibilityChange)
  reconnectTimer = setInterval(() => {
    if (dashboard.dataSource !== 'live' || dashboard.stale || auth.authState === 'offline' || !doorbell.gatewayReachable) {
      reconnectIfNeeded()
    }
  }, RECONNECT_INTERVAL_MS)
})

onBeforeUnmount(() => {
  window.removeEventListener('online', onOnline)
  document.removeEventListener('visibilitychange', onVisibilityChange)
  dashboard.stopPolling()
  if (reconnectTimer) {
    clearInterval(reconnectTimer)
    reconnectTimer = null
  }
  doorbell.disconnectEvents()
})
</script>

<template>
  <div
    class="nexus-shell"
    :data-nexus-quiet="ambientActive || hidden ? 'true' : undefined"
    :aria-hidden="ambientActive ? 'true' : undefined"
  >
    <RingBanner />
    <NavigationRail v-if="!['/music', '/mission'].includes(router.currentRoute.value.path)" @select="focusSection" />
    <RouterView />
  </div>
  <AmbientOverlay v-if="ambientActive" />
</template>
