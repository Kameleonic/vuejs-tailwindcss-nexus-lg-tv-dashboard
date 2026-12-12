<script setup lang="ts">
import { computed, onMounted, ref, watch } from 'vue'
import type { HandoffScreen } from '../data/pcHandoff'
import { launchWebOsApp, WEBOS_APP_IDS } from '../services/webos'
import { useGatewayAuthStore } from '../stores/gatewayAuth'

interface HandoffStatusResponse {
  host?: {
    state?: 'available' | 'offline' | 'unknown'
    detail?: string
  }
}

const props = defineProps<{ screen: HandoffScreen }>()
const heading = ref<HTMLElement>()
const hostState = ref<'available' | 'offline' | 'unknown'>('unknown')
const hostDetail = ref('Unconfigured')
const launchStatus = ref('')

async function triggerLaunch(appId: string, label: string) {
  launchStatus.value = `Launching ${label}…`
  const result = await launchWebOsApp(appId)
  launchStatus.value = result.ok ? `Opened ${label}.` : result.message
}

const badgeText = computed(() => {
  if (hostState.value === 'available') return 'SUNSHINE HOST · ONLINE'
  if (hostState.value === 'offline') return 'SUNSHINE HOST · OFFLINE'
  return 'SUNSHINE HOST · UNCONFIGURED'
})

const statusLine = computed(() => {
  if (hostState.value === 'available') return `Sunshine PC host: Online (${hostDetail.value})`
  if (hostState.value === 'offline') return `Sunshine PC host: Offline (${hostDetail.value})`
  return props.screen.status
})

async function probeHandoffHost() {
  if (typeof globalThis.fetch !== 'function') return
  const auth = useGatewayAuthStore()
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), 1800)
  try {
    const res = await fetch(auth.apiUrl('/api/v1/handoff/status'), {
      headers: { Accept: 'application/json', ...auth.authHeaders() },
      signal: controller.signal,
    })
    if (!res.ok) return
    const payload = (await res.json()) as HandoffStatusResponse
    const nextState = payload?.host?.state
    if (nextState === 'available' || nextState === 'offline' || nextState === 'unknown') {
      hostState.value = nextState
      hostDetail.value = payload?.host?.detail || nextState
    }
  } catch {
    hostState.value = 'unknown'
    hostDetail.value = 'Unconfigured'
  } finally {
    clearTimeout(timer)
  }
}

// Focus the heading on entry and route switch; Esc or Left returns to the rail.
function focusHeading() {
  heading.value?.focus()
}

onMounted(() => {
  focusHeading()
  void probeHandoffHost()
})
watch(() => props.screen.id, focusHeading, { flush: 'post' })
</script>

<template>
  <main class="dashboard" :aria-labelledby="`${props.screen.id}-title`">
    <header class="dashboard-header">
      <h1 :id="`${props.screen.id}-title`" ref="heading" tabindex="-1">{{ props.screen.title }}</h1>
      <span class="simulator-label" :data-mode="hostState === 'available' ? 'live' : 'sample'">
        {{ badgeText }}
      </span>
    </header>

    <div class="handoff">
      <section class="handoff-status" aria-labelledby="handoff-state">
        <p id="handoff-state" class="section-label">Status</p>
        <p class="handoff-state-text" :data-state="hostState">{{ statusLine }}</p>
        <p class="handoff-summary">{{ props.screen.summary }}</p>
        <div class="detail-actions">
          <button
            type="button"
            class="feature-button"
            data-spatial-focus
            @click="triggerLaunch(WEBOS_APP_IDS.moonlight, 'Moonlight')"
          >
            Launch Moonlight
          </button>
          <button
            type="button"
            class="refresh-button detail-secondary-btn"
            data-spatial-focus
            @click="triggerLaunch(WEBOS_APP_IDS.hdmi1, 'HDMI 1')"
          >
            Switch to HDMI 1
          </button>
          <button
            type="button"
            class="refresh-button detail-secondary-btn"
            data-spatial-focus
            @click="triggerLaunch(WEBOS_APP_IDS.hdmi2, 'HDMI 2')"
          >
            Switch to HDMI 2
          </button>
        </div>
        <p v-if="launchStatus" class="launch-feedback" role="status">{{ launchStatus }}</p>
      </section>

      <div class="handoff-columns">
        <section aria-labelledby="handoff-steps-title">
          <h2 id="handoff-steps-title" class="list-heading">How the handoff works</h2>
          <ol class="handoff-steps">
            <li v-for="step in props.screen.steps" :key="step">{{ step }}</li>
          </ol>
        </section>

        <section aria-labelledby="handoff-limits-title">
          <h2 id="handoff-limits-title" class="list-heading">Limits in this build</h2>
          <ul class="handoff-limits">
            <li v-for="limit in props.screen.limits" :key="limit">{{ limit }}</li>
          </ul>
        </section>
      </div>
    </div>
  </main>
</template>
