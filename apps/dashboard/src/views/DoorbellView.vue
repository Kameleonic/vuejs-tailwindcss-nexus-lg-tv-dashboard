<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { useDoorbellStore } from '../stores/doorbell'
import { ignoreOk } from '../composables/okGuard'
import { useBackLayer } from '../composables/useBackLayer'
import { doorbellProblemText, isDoorbellProblem } from '../data/doorbellText'
import { playFmp4Feed } from '../media/fmp4-mse'
import { createPictureWatch, type PictureState } from '../media/picture-watch'
import { useGatewayAuthStore } from '../stores/gatewayAuth'
import ScreenHeader from '../components/ScreenHeader.vue'
import HomeIcon from '../components/HomeIcon.vue'
import './utility-screens.css'

const doorbell = useDoorbellStore()
const auth = useGatewayAuthStore()
const route = useRoute()
const router = useRouter()
const startButton = ref<HTMLButtonElement>()
const stopButton = ref<HTMLButtonElement>()
const firstRange = ref<HTMLButtonElement>()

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
  if (event.type === 'stream_stopped') {
    return STOP_REASONS[event.reason ?? ''] ?? (isDoorbellProblem(event.reason) ? doorbellProblemText(event.reason) : '')
  }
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
  if (doorbell.setup === 'checking') return 'CHECKING'
  if (doorbell.setup === 'unpaired') return 'NOT PAIRED'
  if (doorbell.setup === 'unreachable') return "CAN'T REACH NEXUS"
  if (doorbell.setup === 'unset') return 'NOT SET UP'
  if (doorbell.setup === 'invalid') return 'SETTING NOT VALID'
  if (doorbell.setup === 'incomplete') return 'SETUP NOT FINISHED'
  if (doorbell.isLive) return liveLabel.value
  switch (doorbell.status.state) {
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

// Resolve the gateway-relative opaque feed path against the paired gateway base URL,
// and append the paired token because a <video src> cannot send an Authorization header.
const videoEl = ref<HTMLVideoElement | null>(null)
let feedAbort: AbortController | null = null

function stopFeed() {
  clearInterval(pictureTimer)
  feedAbort?.abort()
  feedAbort = null
}

const streamSrc = computed(() => {
  const session = doorbell.status.session
  if (!session?.streamUrl || !auth.isPaired || !/^https?:\/\//i.test(auth.gatewayBaseUrl)) return ''
  return auth.withAuthToken(`${session.streamUrl}?viewer=${doorbell.viewer}`)
})

const isRealVideoStream = computed(() => {
  const session = doorbell.status.session
  return Boolean(session?.streamUrl && streamSrc.value && session.protocol === 'mse-mp4')
})

// "Live" follows the picture on this screen, not the session: a session can outlast its picture.
const picture = ref<PictureState>('connecting')
const pictureSeen = ref(false)
let pictureTimer: ReturnType<typeof setInterval> | undefined
let check = createPictureWatch(0)
// The picture may rest while Nexus is hidden, so it is judged afresh on coming back.
function judgeAfresh() { check = createPictureWatch(Date.now()) }

const liveLabel = computed(() => {
  if (!isRealVideoStream.value) return doorbell.status.mode === 'mock' ? 'DEMO' : 'CONNECTING'
  if (picture.value === 'moving') return 'LIVE'
  return picture.value === 'paused' ? 'PAUSED' : picture.value === 'waiting' ? 'WAITING FOR PICTURE' : 'CONNECTING'
})

const idleText = computed(() => {
  switch (doorbell.setup) {
    case 'checking': return { title: 'Checking the doorbell…', note: '' }
    case 'unpaired': return { title: 'Not paired', note: 'This TV is not paired with Nexus. Pair it from Settings.' }
    case 'unreachable': return { title: "Can't reach Nexus", note: 'Check that the Nexus PC is on. This screen reconnects by itself.' }
    case 'unset': return { title: 'Not set up', note: 'No doorbell has been connected to Nexus yet. It is set up on the Nexus PC.' }
    case 'invalid': return { title: 'Setting not valid', note: 'The doorbell mode on the Nexus PC is not one Nexus knows. Correct it there, then restart the gateway.' }
    case 'incomplete': return { title: 'Setup not finished', note: 'Check the doorbell settings on the Nexus PC, then restart the gateway.' }
    default: return doorbell.ringsOnly ? {
      title: 'Ring alerts only',
      note: "Live video isn't available with this doorbell connection yet.",
    } : {
      title: doorbell.status.state === 'offline' ? 'Doorbell offline' : 'Camera sleeping',
      note: 'The camera wakes only when you ask, to save its battery. Live view stops by itself after a set time.',
    }
  }
})
// An old failure must not hide what is wrong now.
const showProblem = computed(() => Boolean(doorbell.problem) && doorbell.canView)
const canStart = computed(() => !doorbell.ringsOnly && !['unset', 'invalid', 'incomplete', 'unpaired'].includes(doorbell.setup))

function failFeed(reason: string) {
  stopFeed()
  void doorbell.failLive(reason)
}

// Feed the stream through MSE on every new session (and when the video element appears).
watch([streamSrc, videoEl], ([url, el]) => {
  stopFeed()
  picture.value = 'connecting'
  pictureSeen.value = false
  if (!url || !el) return
  const controller = new AbortController()
  feedAbort = controller
  judgeAfresh()
  pictureTimer = setInterval(() => {
    if (document.hidden) return
    picture.value = check({ currentTime: el.currentTime, paused: el.paused, seen: pictureSeen.value }, Date.now())
    if (picture.value === 'no_video') failFeed('feed_no_video')
    else if (picture.value === 'stalled') failFeed('feed_stalled')
  }, 1000)
  void playFmp4Feed(el, url, {
    signal: controller.signal,
    onError: (reason) => {
      // The feed also closes when the gateway ends the session, for example at the time limit. Its
      // own reason follows within moments and clears the session, which aborts this controller.
      clearInterval(pictureTimer)
      picture.value = 'waiting'
      setTimeout(() => { if (!controller.signal.aborted) failFeed(reason) }, 1500)
    },
  })
})

function onBeforeUnload() {
  if (!doorbell.isLive && !doorbell.isWaking) return
  try {
    void fetch(auth.apiUrl('/api/v1/doorbell/stream/stop'), {
      method: 'POST',
      headers: auth.authHeaders(),
      keepalive: true,
    })
  } catch {
    // Best-effort only; the gateway TTL is the backstop.
  }
}

// Back stops the camera first, then leaves the screen.
useBackLayer(() => doorbell.isLive || doorbell.isWaking, () => void doorbell.stopLive())

// The ring banner and Home ask for a live view with ?autoplay=1. The request is removed from the
// address first, so coming back to this screen later never wakes the camera again.
async function startIfAsked() {
  if (route.path !== '/doorbell' || route.query.autoplay !== '1') return
  await router.replace({ path: '/doorbell' })
  if (canStart.value && !doorbell.isLive) await doorbell.startLive()
}
watch(() => route.query.autoplay, () => void startIfAsked())

// The button just pressed becomes disabled, which would leave the remote pointing at nothing.
function takeLostFocus(button?: HTMLButtonElement) {
  const active = document.activeElement
  if (active && active !== document.body && !active.matches(':disabled')) return
  ignoreOk()
  button?.focus({ preventScroll: true })
}
watch([() => doorbell.isLive, () => doorbell.busy || doorbell.isWaking], ([live, starting]) => {
  if (!starting) takeLostFocus(live ? stopButton.value : startButton.value)
}, { flush: 'post' })

let closed = false
onMounted(async () => {
  const openedOn = document.activeElement
  window.addEventListener('beforeunload', onBeforeUnload)
  document.addEventListener('visibilitychange', judgeAfresh)
  doorbell.clearProblem()
  await doorbell.fetchStatus()
  await startIfAsked()
  // The answer can take seconds. By then the user may have left, or moved to something else.
  if (closed) return
  if ([openedOn, document.body, null].includes(document.activeElement)) {
    // A second press of the OK that opened this screen must not wake the camera.
    ignoreOk()
    ;(canStart.value ? startButton.value : firstRange.value)?.focus({ preventScroll: true })
  }
  void doorbell.loadHistory()
})

onBeforeUnmount(() => {
  closed = true
  stopFeed()
  window.removeEventListener('beforeunload', onBeforeUnload)
  document.removeEventListener('visibilitychange', judgeAfresh)
  if (doorbell.isLive || doorbell.isWaking) {
    void doorbell.stopLive()
  }
})
</script>

<template>
  <main class="dashboard nexus-screen nexus-front-door" aria-labelledby="doorbell-title">
    <ScreenHeader title="Front Door" icon="doorbell" title-id="doorbell-title" />
    <div class="front-door-status">
        <HomeIcon name="doorbell" />
        <span class="simulator-label" :data-mode="doorbell.isLive && picture === 'moving' ? 'live' : 'sample'">
          <template v-if="doorbell.setup === 'ready'">{{ doorbell.status.model }} · </template>
          <template v-else-if="doorbell.setup === 'demo' && stateLabel !== 'DEMO'">DEMO · </template>{{ stateLabel }}
        </span>
    </div>
    <p v-if="doorbell.ringNotice" class="doorbell-ring-notice" role="status">{{ doorbell.ringNotice }}</p>

    <section class="doorbell-stage" aria-label="Doorbell camera view">
      <div v-if="doorbell.isWaking" class="doorbell-stage-inner" role="status">
        <p class="section-label">Connecting</p>
        <p class="doorbell-stage-title">Waking the camera…</p>
        <p class="doorbell-stage-note">This can take up to a minute.</p>
      </div>

      <div
        v-else-if="doorbell.isLive && doorbell.status.session"
        class="doorbell-stage-inner doorbell-live-feed"
        :class="{ 'has-video': isRealVideoStream }"
      >
        <div class="doorbell-live-bar">
          <span :class="{ 'live-dot': liveLabel === 'LIVE' }">{{ liveLabel }}</span>
          <span class="countdown-pill">Auto-stop in {{ formattedCountdown }}</span>
        </div>
        <div v-if="isRealVideoStream" class="doorbell-camera">
          <video
            ref="videoEl"
            autoplay
            playsinline
            controls
            controlslist="nodownload noplaybackrate"
            disablepictureinpicture
            aria-label="Front Door live video"
            @playing="pictureSeen = true"
          />
          <div v-if="!pictureSeen || picture === 'waiting'" class="doorbell-camera-layer" role="status">
            <span class="doorbell-spinner" aria-hidden="true" />
            <span>{{ pictureSeen ? 'Waiting for the picture…' : 'Connecting to Front Door…' }}</span>
          </div>
        </div>
        <template v-else>
          <p class="doorbell-stage-title">{{ doorbell.setup === 'demo' ? 'Demo doorbell' : 'No picture on this device' }}</p>
          <p class="doorbell-stage-note">
            {{ doorbell.setup === 'demo' ? 'This is a stand-in with no real camera.' : 'Pair this device with Nexus to see the camera.' }}
          </p>
          <p class="doorbell-stage-note">
            Press Stop or Back/Esc at any time to immediately end the stream and preserve battery.
          </p>
        </template>
      </div>

      <div v-else class="doorbell-stage-inner doorbell-thumb">
        <HomeIcon v-if="!showProblem" name="doorbell" class="doorbell-idle-icon" />
        <template v-if="showProblem">
          <p class="doorbell-stage-title" role="alert">{{ doorbellProblemText(doorbell.problem) }}</p>
          <p v-if="canStart" class="doorbell-stage-note">Press Try again to wake the camera.</p>
        </template>
        <template v-else>
          <p v-if="doorbell.setup === 'demo'" class="section-label">Demo</p>
          <p class="doorbell-stage-title">{{ idleText.title }}</p>
          <p v-if="idleText.note" class="doorbell-stage-note">{{ idleText.note }}</p>
        </template>
      </div>
    </section>

    <div class="doorbell-controls">
      <button
        ref="startButton"
        type="button"
        class="feature-button doorbell-action"
        data-spatial-focus
        :disabled="doorbell.busy || doorbell.isLive || !canStart"
        @click="doorbell.startLive()"
      >
        {{ doorbell.isWaking ? 'Waking…' : (showProblem || doorbell.setup === 'unreachable') && !doorbell.isLive ? 'Try again' : 'Start Live View' }}
      </button>

      <button
        ref="stopButton"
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
        Simulate Ring (Demo)
      </button>
    </div>

    <section class="doorbell-history" aria-labelledby="doorbell-history-title">
      <header class="doorbell-history-head">
        <h2 id="doorbell-history-title"><HomeIcon name="activity" /> Event History</h2>
        <div class="history-range" role="group" aria-label="History range">
          <button
            v-for="option in historyRanges"
            :key="option.value"
            :ref="(el) => { if (option.value === 'today') firstRange = el as HTMLButtonElement }"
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
