<script setup lang="ts">
import { nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { useRouter } from 'vue-router'
import { ignoreOk } from '../composables/okGuard'
import { useBackLayer } from '../composables/useBackLayer'
import { useDoorbellStore } from '../stores/doorbell'

// The banner never takes focus by itself, so an OK press meant for a film or channel cannot open
// the camera. Up moves into it on purpose; a press already under way when it appears is ignored.
const IGNORE_UP_MS = 1000

const doorbell = useDoorbellStore()
const router = useRouter()
const view = ref<HTMLButtonElement>()
const dismiss = ref<HTMLButtonElement>()
let shownAt = 0
let cameFrom: HTMLElement | null = null

const inBanner = () => document.activeElement === view.value || document.activeElement === dismiss.value

function leave() {
  const target = cameFrom
  cameFrom = null
  if (target?.isConnected) target.focus({ preventScroll: true })
}

function open() {
  cameFrom = null
  doorbell.dismissRingBanner()
  const front = { path: '/doorbell', query: { autoplay: '1' } }
  // Already there: a second history entry would make the next Back press appear to do nothing.
  void (router.currentRoute.value.path === '/doorbell' ? router.replace(front) : router.push(front))
}

function keys(event: KeyboardEvent) {
  if (!doorbell.ringBanner.visible) return
  if (inBanner()) {
    if (event.key === 'ArrowDown') leave()
    else if (event.key === 'ArrowLeft') view.value?.focus()
    else if (event.key === 'ArrowRight') dismiss.value?.focus()
    else if (event.key !== 'ArrowUp') return
  } else {
    if (event.key !== 'ArrowUp' || event.repeat || Date.now() - shownAt < IGNORE_UP_MS) return
    cameFrom = document.activeElement as HTMLElement | null
    ;(view.value ?? dismiss.value)?.focus({ preventScroll: true })
  }
  event.preventDefault()
  event.stopImmediatePropagation()
}

useBackLayer(() => doorbell.ringBanner.visible, () => doorbell.dismissRingBanner())
watch(() => doorbell.ringBanner.visible, (visible) => {
  if (visible) shownAt = Date.now()
  else if (inBanner()) {
    // However it went away, an OK meant for it must not press what was behind it.
    ignoreOk()
    void nextTick(leave)
  }
}, { immediate: true, flush: 'pre' })
onMounted(() => window.addEventListener('keydown', keys, true))
onBeforeUnmount(() => window.removeEventListener('keydown', keys, true))
</script>

<template>
  <div v-if="doorbell.ringBanner.visible" class="ring-banner" role="alert" aria-live="assertive">
    <button v-if="!doorbell.ringsOnly" ref="view" type="button" class="ring-banner-action" @click="open">
      <span class="ring-banner-dot" aria-hidden="true">◉</span>
      <span>{{ doorbell.ringBanner.message }} <span class="ring-banner-hint">Press Up, then OK.</span></span>
    </button>
    <p v-else class="ring-banner-action">
      <span class="ring-banner-dot" aria-hidden="true">◉</span>
      <span>{{ doorbell.ringBanner.message }} <span class="ring-banner-hint">Press Back to dismiss.</span></span>
    </p>
    <button ref="dismiss" type="button" class="ring-banner-dismiss" @click="doorbell.dismissRingBanner()">Dismiss</button>
  </div>
</template>
