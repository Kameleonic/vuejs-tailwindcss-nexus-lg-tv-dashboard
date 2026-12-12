<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { useDoorbellStore } from '../stores/doorbell'

const doorbell = useDoorbellStore()
const route = useRoute()
const router = useRouter()
const startButton = ref<HTMLButtonElement>()

const formattedCountdown = computed(() => {
  const total = Math.max(0, doorbell.remainingSeconds)
  const mins = Math.floor(total / 60)
  const secs = total % 60
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`
})

const stateLabel = computed(() => {
  switch (doorbell.status.state) {
    case 'live':
      return 'LIVE STREAM'
    case 'waking':
      return 'WAKING'
    case 'ringing':
      return 'RINGING'
    case 'sleeping':
      return 'SLEEPING'
    default:
      return 'OFFLINE'
  }
})

const isRealVideoStream = computed(() => {
  const session = doorbell.status.session
  if (!session?.streamUrl) return false
  return (
    session.protocol === 'mse-mp4' ||
    /^https?:\/\//i.test(session.streamUrl) ||
    /\.(mp4|m3u8)(\?|$)/i.test(session.streamUrl)
  )
})

function onBeforeUnload() {
  if (!doorbell.isLive && !doorbell.isWaking) return
  if (typeof navigator !== 'undefined' && typeof navigator.sendBeacon === 'function') {
    navigator.sendBeacon('/api/v1/doorbell/stream/stop')
  }
}

function onBackKey(event: KeyboardEvent) {
  if (!doorbell.isLive && !doorbell.isWaking) return
  if (['Escape', 'Backspace', 'BrowserBack', 'GoBack'].includes(event.key) || event.keyCode === 461) {
    void doorbell.stopLive()
  }
}

onMounted(async () => {
  window.addEventListener('beforeunload', onBeforeUnload)
  window.addEventListener('keydown', onBackKey, true)
  await doorbell.fetchStatus()
  if (route.query.autoplay === '1') {
    await doorbell.startLive()
    void router.replace({ path: '/doorbell' })
  }
  startButton.value?.focus()
})

onBeforeUnmount(() => {
  window.removeEventListener('beforeunload', onBeforeUnload)
  window.removeEventListener('keydown', onBackKey, true)
  if (doorbell.isLive || doorbell.isWaking) {
    void doorbell.stopLive()
  }
})
</script>

<template>
  <main class="dashboard" aria-labelledby="doorbell-title">
    <header class="dashboard-header">
      <h1 id="doorbell-title" tabindex="-1">Front Door</h1>
      <div class="header-actions">
        <span class="simulator-label" :data-mode="doorbell.isLive ? 'live' : 'sample'">
          {{ doorbell.status.model }} · {{ stateLabel }}
        </span>
      </div>
    </header>

    <section class="doorbell-stage" aria-label="Doorbell camera view">
      <div v-if="doorbell.isWaking" class="doorbell-stage-inner" role="status">
        <p class="section-label">Connecting</p>
        <p class="doorbell-stage-title">Waking Eufy C31…</p>
        <p class="doorbell-stage-note">Establishing bounded local stream session.</p>
      </div>

      <div v-else-if="doorbell.isLive && doorbell.status.session" class="doorbell-stage-inner doorbell-live-feed">
        <div class="doorbell-live-bar">
          <span class="live-dot">● LIVE</span>
          <span class="countdown-pill">Auto-stop in {{ formattedCountdown }}</span>
        </div>
        <video
          v-if="isRealVideoStream"
          :src="doorbell.status.session.streamUrl"
          class="doorbell-video"
          autoplay
          playsinline
          controls
        />
        <template v-else>
          <p class="doorbell-stage-title">Front Door · Mock Live Stage</p>
          <p class="doorbell-stage-note">
            Session {{ doorbell.status.session.sessionId }} · Protocol {{ doorbell.status.session.protocol }}
          </p>
          <p class="doorbell-stage-note">
            Press Stop or Back/Esc at any time to immediately end the stream and preserve battery.
          </p>
        </template>
      </div>

      <div v-else class="doorbell-stage-inner">
        <p class="section-label">{{ doorbell.status.mode === 'mock' ? 'Mock provider ready' : 'Eufy provider' }}</p>
        <p class="doorbell-stage-title">
          {{ doorbell.status.state === 'offline' ? 'Gateway offline' : 'Camera sleeping' }}
        </p>
        <p class="doorbell-stage-note">
          {{
            doorbell.status.state === 'offline'
              ? 'Start the local Nexus gateway on 127.0.0.1:8787 to control the doorbell.'
              : 'On-demand wake keeps battery impact low. Live view auto-stops after the configured TTL.'
          }}
        </p>
      </div>
    </section>

    <div class="doorbell-controls">
      <button
        ref="startButton"
        type="button"
        class="feature-button doorbell-action"
        data-spatial-focus
        :disabled="doorbell.busy || doorbell.isLive"
        @click="doorbell.startLive()"
      >
        {{ doorbell.isWaking ? 'Waking…' : 'Start Live View' }}
      </button>

      <button
        type="button"
        class="refresh-button doorbell-action"
        data-spatial-focus
        :disabled="!doorbell.isLive && !doorbell.isWaking"
        @click="doorbell.stopLive()"
      >
        Stop
      </button>

      <button
        v-if="doorbell.status.mode === 'mock'"
        type="button"
        class="refresh-button doorbell-action"
        data-spatial-focus
        @click="doorbell.triggerMockRing()"
      >
        Simulate Ring (Mock)
      </button>
    </div>

    <dl class="doorbell-meta">
      <div>
        <dt>Model</dt>
        <dd>{{ doorbell.status.model }}</dd>
      </div>
      <div>
        <dt>Power</dt>
        <dd>
          {{ doorbell.status.powerMode }}
          <span v-if="doorbell.status.batteryPercent !== null">
            ({{ doorbell.status.batteryPercent }}%)
          </span>
        </dd>
      </div>
      <div>
        <dt>Event stream</dt>
        <dd>{{ doorbell.sseConnected ? 'Connected (SSE)' : 'Reconnecting / polling' }}</dd>
      </div>
    </dl>
  </main>
</template>
