<script setup lang="ts">
import { nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import type { Channel } from '../composables/useIptv'
import { useIptvPlayback } from '../composables/useIptvPlayback'
import { useBackLayer } from '../composables/useBackLayer'
import './iptv-player.css'

const props = defineProps<{ channel: Channel }>()
const emit = defineEmits<{ close: []; started: [id: string] }>()
const panel = ref<HTMLElement>()
const video = ref<HTMLVideoElement>()
const expand = ref<HTMLButtonElement>()
const full = ref(false)
const visible = ref(true)
const { start, muted, failed, message, waiting, playing } = useIptvPlayback(video, () => props.channel.id)
let timer: ReturnType<typeof setTimeout>
let startedId: string | undefined

// Report a channel once, when its video first plays, so failed tunes are not remembered.
function onPlaying() {
  playing()
  if (startedId === props.channel.id) return
  startedId = props.channel.id
  emit('started', props.channel.id)
}

function reveal() {
  visible.value = true
  clearTimeout(timer)
  if (full.value) timer = setTimeout(() => { visible.value = false }, 3600)
}

function shrink() {
  full.value = false
  reveal()
  if (document.fullscreenElement === document.documentElement) void document.exitFullscreen().catch(() => {})
  void nextTick(() => expand.value?.focus({ preventScroll: true }))
}

function toggle() {
  if (full.value) return shrink()
  full.value = true
  reveal()
  expand.value?.focus({ preventScroll: true })
  // In-app fullscreen remains available when the platform declines the browser API.
  // The whole page goes fullscreen, not just this panel, so a doorbell ring can still appear on top.
  if (!document.fullscreenElement) void document.documentElement.requestFullscreen?.().catch(() => {})
}

function fullscreenChanged() {
  if (!document.fullscreenElement && full.value) shrink()
}

function close() {
  if (full.value) shrink()
  emit('close')
}

function keys(event: KeyboardEvent) {
  if (!full.value) return
  if (!visible.value && !failed.value) {
    reveal()
    expand.value?.focus()
  } else if (['ArrowRight', 'ArrowLeft', 'ArrowDown', 'ArrowUp', 'Tab'].includes(event.key)) {
    reveal()
    const buttons = Array.from(panel.value!.querySelectorAll('button'))
    const index = buttons.indexOf(document.activeElement as HTMLButtonElement)
    const step = event.shiftKey || ['ArrowLeft', 'ArrowUp'].includes(event.key) ? -1 : 1
    buttons[(index + step + buttons.length) % buttons.length].focus()
  } else {
    reveal()
    return
  }
  event.stopPropagation()
  event.preventDefault()
}

// Back leaves fullscreen first, then closes the player.
useBackLayer(() => true, close)
useBackLayer(() => full.value, shrink)

watch(failed, () => {
  if (full.value || document.activeElement === document.body) expand.value?.focus()
}, { flush: 'post' })
onMounted(() => {
  expand.value?.focus({ preventScroll: true })
  document.addEventListener('fullscreenchange', fullscreenChanged)
})
onBeforeUnmount(() => {
  clearTimeout(timer)
  document.removeEventListener('fullscreenchange', fullscreenChanged)
  if (full.value && document.fullscreenElement === document.documentElement) void document.exitFullscreen().catch(() => {})
})
</script>

<template>
  <section ref="panel" class="iptv-player" :class="{ 'is-full': full, 'hide-tools': !visible && !message }"
    aria-label="Live channel player" @keydown="keys" @mousemove="reveal">
    <video ref="video" :muted="muted" playsinline @playing="onPlaying" @waiting="waiting"
      @click="full ? reveal() : toggle()" />
    <div class="iptv-tools">
      <div class="iptv-title">
        <span class="iptv-signal" :class="{ streaming: !message }">{{ failed ? 'Offline' : message ? 'Tuning' : 'Live' }}</span>
        <h2>{{ channel.name }}</h2>
      </div>
      <p role="status">{{ message || channel.now?.title || channel.group.split(';').join(' · ') }}</p>
      <div class="iptv-actions">
        <button ref="expand" data-spatial-focus @click="toggle">
          <svg viewBox="0 0 24 24" aria-hidden="true"><path :d="full ? 'M9 3v6H3m12-6v6h6M3 15h6v6m6 0v-6h6' : 'M3 9V3h6m6 0h6v6M3 15v6h6m6 0h6v-6'" /></svg>
          {{ full ? 'Exit fullscreen' : 'Fullscreen' }}
        </button>
        <button data-spatial-focus @click="muted = !muted">
          <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 9h4l6-5v16l-6-5H3Z" />
            <path :d="muted ? 'm17 9 6 6m0-6-6 6' : 'M16 8q4 4 0 8m3-11q7 7 0 14'" /></svg>
          {{ muted ? 'Unmute' : 'Mute' }}
        </button>
        <button v-if="failed" data-spatial-focus @click="start">Retry</button>
        <button data-spatial-focus @click="close">Close</button>
      </div>
    </div>
  </section>
</template>
