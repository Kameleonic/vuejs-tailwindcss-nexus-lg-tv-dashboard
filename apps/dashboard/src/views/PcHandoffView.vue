<script setup lang="ts">
import { computed, onMounted, ref, watch } from 'vue'
import ScreenHeader from '../components/ScreenHeader.vue'
import HomeIcon from '../components/HomeIcon.vue'
import GameLibrary from '../components/GameLibrary.vue'
import type { HandoffScreen } from '../data/pcHandoff'
import type { HostState } from '../data/gaming'
import { readPcPreferences } from '../data/pcPreferences'
import { launchWebOsApp, WEBOS_APP_IDS } from '../services/webos'
import { useGatewayAuthStore } from '../stores/gatewayAuth'

interface HandoffStatusResponse {
  host?: {
    state?: 'available' | 'offline' | 'unknown'
    detail?: string
  }
}

const props = defineProps<{ screen: HandoffScreen }>()
const root = ref<HTMLElement>()
const hostState = ref<'available' | 'offline' | 'unknown'>('unknown')
const hostDetail = ref('Unconfigured')
const launchStatus = ref('')
// On the Gaming screen the game library reports the streaming host it will actually launch on.
const gamingHost = ref<{ state: HostState; label: string } | null>(null)
const libraryHost = computed(() => {
  const host = gamingHost.value
  return props.screen.id === 'gaming' && host && host.state !== 'unconfigured' && host.state !== 'unknown' ? host : null
})
function onGamingHost(state: HostState, label: string) {
  gamingHost.value = { state, label }
}

const preferences = computed(() => readPcPreferences(props.screen.id))
const choices = [
  { key: 'moonlight', label: 'Moonlight', action: 'Launch Moonlight' },
  { key: 'hdmi1', label: 'HDMI 1', action: 'Switch to HDMI 1' },
  { key: 'hdmi2', label: 'HDMI 2', action: 'Switch to HDMI 2' },
] as const
const launchers = computed(() => {
  const preferred = preferences.value.preferred
  return [...choices].sort((a, b) => Number(b.key === preferred) - Number(a.key === preferred))
})

async function triggerLaunch(appId: string, label: string) {
  const mode = props.screen.id
  launchStatus.value = `Launching ${label}…`
  const result = await launchWebOsApp(appId)
  if (mode === props.screen.id) launchStatus.value = result.ok ? `Opened ${label}.` : result.message
}

const badgeText = computed(() => {
  if (libraryHost.value) return libraryHost.value.state === 'offline' ? 'PC HOST · OFFLINE' : 'PC HOST · ONLINE'
  if (hostState.value === 'available') return 'SUNSHINE HOST · ONLINE'
  if (hostState.value === 'offline') return 'SUNSHINE HOST · OFFLINE'
  return 'SUNSHINE HOST · UNCONFIGURED'
})

const statusLine = computed(() => {
  if (libraryHost.value) return libraryHost.value.label
  if (hostState.value === 'available') return `Sunshine PC host: Online (${hostDetail.value})`
  if (hostState.value === 'offline') return `Sunshine PC host: Offline (${hostDetail.value})`
  return props.screen.status
})

async function probeHandoffHost() {
  if (typeof globalThis.fetch !== 'function') return
  const auth = useGatewayAuthStore()
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), 5000)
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
  root.value?.querySelector<HTMLElement>('#screen-title')?.focus({ preventScroll: true })
}

onMounted(() => {
  focusHeading()
  void probeHandoffHost()
})
watch(() => props.screen.id, () => {
  launchStatus.value = ''
  gamingHost.value = null
  focusHeading()
}, { flush: 'post' })
</script>

<template>
  <main ref="root" class="dashboard nexus-screen" aria-labelledby="screen-title">
    <ScreenHeader :title="props.screen.title" :icon="props.screen.id" />

    <div class="handoff">
      <section class="handoff-status" aria-labelledby="handoff-state">
        <div class="handoff-panel-heading">
          <h2 id="handoff-state">PC handoff</h2>
          <span class="simulator-label" :data-mode="(libraryHost ? libraryHost.state !== 'offline' : hostState === 'available') ? 'live' : 'sample'">
            {{ badgeText }}
          </span>
        </div>
        <p class="handoff-state-text" :data-state="libraryHost ? (libraryHost.state === 'offline' ? 'offline' : 'available') : hostState">{{ statusLine }}</p>
        <p class="handoff-summary">{{ props.screen.summary }}</p>
        <div class="detail-actions">
          <button
            v-for="launcher in launchers"
            :key="launcher.key"
            type="button"
            class="handoff-action"
            :class="{ 'handoff-action-primary': launcher.key === preferences.preferred }"
            data-spatial-focus
            @click="triggerLaunch(WEBOS_APP_IDS[launcher.key], launcher.label)"
          >
            <HomeIcon :name="launcher.key === 'moonlight' ? 'play' : 'tv'" />
            {{ launcher.action }}
          </button>
          <RouterLink class="handoff-action" :to="'/settings/' + screen.id" data-spatial-focus>
            <HomeIcon name="pair" /> {{ screen.title }} settings
          </RouterLink>
        </div>
        <p v-if="launchStatus" class="launch-feedback" role="status">{{ launchStatus }}</p>
      </section>

      <GameLibrary v-if="props.screen.id === 'gaming'" @host="onGamingHost" />

      <div :class="{ 'handoff-columns': preferences.showGuide }">
        <section v-if="preferences.showGuide" class="handoff-guide" aria-labelledby="handoff-steps-title">
          <h2 id="handoff-steps-title" class="list-heading">How the handoff works</h2>
          <ol class="handoff-steps">
            <li v-for="step in props.screen.steps" :key="step">{{ step }}</li>
          </ol>
        </section>

        <section class="handoff-guide" aria-labelledby="handoff-limits-title">
          <h2 id="handoff-limits-title" class="list-heading">Limits in this build</h2>
          <ul class="handoff-limits">
            <li v-for="limit in props.screen.limits" :key="limit">{{ limit }}</li>
          </ul>
        </section>
      </div>
    </div>
  </main>
</template>

<style scoped>
.handoff {
  gap: clamp(14px, 1.1vw, 24px);
  margin-top: 0;
}

.handoff-status, .handoff-guide {
  padding: clamp(18px, 1.8vw, 34px);
  border: 1px solid var(--screen-border);
  border-radius: clamp(12px, 1vw, 20px);
  background: linear-gradient(128deg, #102240, var(--screen-panel) 63%, #071426);
}

.handoff-panel-heading {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
}

.handoff-panel-heading h2 { font-size: clamp(23px, 1.85vw, 36px); font-weight: 725; }
.handoff-state-text[data-state='offline'] { color: #ffd1b1; }
.handoff-summary, .handoff-steps, .handoff-limits { color: #d1dcec; }
.handoff-columns { gap: clamp(14px, 1.1vw, 24px); }

.handoff-action {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 10px;
  min-height: clamp(44px, 3.25vw, 62px);
  padding: 0 clamp(14px, 1.4vw, 27px);
  border: 1px solid #647d9b;
  border-radius: 8px;
  background: #172a47;
  color: #f5faff;
  font-size: clamp(16px, 1.12vw, 22px);
  font-weight: 650;
}

.handoff-action svg { width: 1.26em; }
.handoff-action:hover { background: #253f62; }
.handoff-action-primary { border-color: var(--teal, #00f1dc); background: var(--teal, #00f1dc); color: #071422; }
.handoff-action-primary:hover { background: var(--teal, #00f1dc); color: #071422; filter: brightness(1.14); }
</style>
