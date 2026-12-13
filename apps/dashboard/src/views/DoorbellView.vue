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

const batteryLevel = computed(() => {
  const percent = doorbell.status.batteryPercent
  if (percent === null) return 'unknown'
  if (percent <= 20) return 'low'
  if (percent <= 50) return 'mid'
  return 'high'
})

const historyRanges = [
  { value: 'today', label: 'Today' },
  { value: '7d', label: '7 days' },
  { value: '30d', label: '30 days' },
] as const

const EVENT_LABELS: Record<string, string> = {
  ring: 'Doorbell ring',
  motion: 'Motion',
  stream_waking: 'Live view requested',
  stream_live: 'Live view started',
  stream_stopped: 'Live view stopped',
}

const STOP_REASONS: Record<string, string> = {
  user_stopped: 'Stopped by you',
  ttl_expired: 'Auto-stopped at the time limit',
}

function eventLabel(type: string) {
  return EVENT_LABELS[type] ?? type.replace(/_/g, ' ')
}

function eventDetail(event: { type: string; reason?: string; message?: string }) {
  if (event.type === 'stream_stopped') return STOP_REASONS[event.reason ?? ''] ?? event.reason ?? ''
  return event.message ?? ''
}

function formatEventTime(at: string) {
  const date = new Date(at)
  if (Number.isNaN(date.getTime())) return at
  // Today shows the clock time; longer ranges need the date as well.
  return doorbell.historyRange === 'today'
    ? date.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' })
    : date.toLocaleString([], { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' })
}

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
  void doorbell.loadHistory()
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

    <section class="doorbell-history" aria-labelledby="doorbell-history-title">
      <header class="doorbell-history-head">
        <h2 id="doorbell-history-title">Event History</h2>
        <div class="history-range" role="group" aria-label="History range">
          <button
            v-for="option in historyRanges"
            :key="option.value"
            type="button"
            class="history-range-button"
            data-spatial-focus
            :aria-pressed="doorbell.historyRange === option.value"
            @click="doorbell.loadHistory(option.value)"
          >
            {{ option.label }}
          </button>
        </div>
      </header>

      <p v-if="!doorbell.historyLoading && doorbell.history.length === 0" class="history-empty">
        No doorbell events in this range.
      </p>
      <div v-else class="history-scroll">
        <table class="history-table">
          <caption class="history-caption">Doorbell events, newest first</caption>
          <thead>
            <tr>
              <th scope="col">Time</th>
              <th scope="col">Event</th>
              <th scope="col">Detail</th>
            </tr>
          </thead>
          <tbody>
            <tr v-for="event in doorbell.history" :key="event.id">
              <td>
                <time :datetime="event.at">{{ formatEventTime(event.at) }}</time>
              </td>
              <td>
                <span class="history-type" :data-type="event.type">{{ eventLabel(event.type) }}</span>
              </td>
              <td class="history-detail">{{ eventDetail(event) }}</td>
            </tr>
          </tbody>
        </table>
      </div>
      <p class="history-footnote">
        Showing {{ doorbell.history.length }} of {{ doorbell.historyTotal }} events.
      </p>
    </section>

    <dl class="doorbell-meta">
      <div>
        <dt>Model</dt>
        <dd>{{ doorbell.status.model }}</dd>
      </div>
      <div>
        <dt>Power</dt>
        <dd>
          {{ doorbell.status.powerMode }}
          <template v-if="doorbell.status.batteryPercent !== null">
            <span
              class="battery-meter"
              role="meter"
              aria-label="Doorbell battery"
              :aria-valuenow="doorbell.status.batteryPercent"
              aria-valuemin="0"
              aria-valuemax="100"
              :data-level="batteryLevel"
              :data-charging="doorbell.status.batteryCharging === true"
              :style="{ '--battery-fill': `${doorbell.status.batteryPercent}%` }"
            >
              <span class="battery-meter-track"><span class="battery-meter-fill" /></span>
              <span class="battery-meter-value">{{ doorbell.status.batteryPercent }}%</span>
            </span>
            <span v-if="doorbell.status.batteryCharging === true" class="battery-charging">Charging</span>
          </template>
          <span v-else class="battery-unknown">Battery unknown</span>
        </dd>
      </div>
      <div>
        <dt>Event stream</dt>
        <dd>{{ doorbell.sseConnected ? 'Connected (SSE)' : 'Reconnecting / polling' }}</dd>
      </div>
    </dl>
  </main>
</template>
