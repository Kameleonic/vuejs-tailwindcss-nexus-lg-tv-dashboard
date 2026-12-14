<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref } from 'vue'
import HomeIcon from '../components/HomeIcon.vue'
import HomeSupportIcon from '../components/HomeSupportIcon.vue'
import MissionMap from '../components/MissionMap.vue'
import MissionMetrics from '../components/MissionMetrics.vue'
import { useMission } from '../composables/useMission'
import { isWebOsRuntime } from '../services/webos'
import './mission.css'

const { metrics, live, pc, swarm, history, refresh, busy, status } = useMission()
const browser = !isWebOsRuntime()
const clock = ref(new Date())
const back = ref<HTMLElement>()
const timestamp = computed(() => clock.value.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', hour12: false }))
let clockTimer: ReturnType<typeof setInterval> | undefined

onMounted(() => {
  clockTimer = setInterval(() => { clock.value = new Date() }, 1000)
  back.value?.querySelector<HTMLElement>('a')?.focus({ preventScroll: true })
})

onBeforeUnmount(() => clearInterval(clockTimer))
</script>

<template>
  <main class="mission-control" aria-labelledby="mission-title">
    <header class="mission-header">
      <div class="mission-heading">
        <div class="mission-brand"><HomeIcon name="brand" /> <span>NEXUS</span></div>
        <h1 id="mission-title">Mission Control</h1>
        <span class="mission-status" :data-live="live" role="status">{{ status }}</span>
      </div>
      <div class="mission-clock">
        <HomeSupportIcon name="clock" />
        <time :datetime="clock.toISOString()">{{ timestamp }}</time>
      </div>
    </header>

    <div class="mission-command-bar">
      <button type="button" class="mission-button" data-spatial-focus :aria-disabled="busy" @click="!busy && refresh()">
        <HomeSupportIcon name="refresh" /> {{ busy ? 'Refreshing…' : 'Refresh' }}
      </button>
      <div ref="back">
        <RouterLink to="/" class="mission-button" data-ambient-back data-nav-focus data-spatial-focus>
          <HomeIcon name="home" /> Home
        </RouterLink>
      </div>
    </div>

    <div class="mission-layout">
      <div class="mission-map-wrap">
        <MissionMap :gateway="live" :pc="pc" :browser="browser" :stale="!live" />
      </div>
      <div class="mission-card-stack">
        <section class="mission-info-card" aria-labelledby="mission-swarm">
          <svg viewBox="0 0 50 50" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linejoin="round" aria-hidden="true">
            <path d="m5 18 18-10a4 4 0 0 1 4 0l18 10a2 2 0 0 1 0 3L27 31a4 4 0 0 1-4 0L5 21a2 2 0 0 1 0-3Z" stroke="#ff7be5" />
            <path d="m7 24-2 1a2 2 0 0 0 0 3l18 10a4 4 0 0 0 4 0l18-10a2 2 0 0 0 0-3l-2-1m-36 7-2 1a2 2 0 0 0 0 3l18 10a4 4 0 0 0 4 0l18-10a2 2 0 0 0 0-3l-2-1" />
          </svg>
          <div>
            <h2 id="mission-swarm">DevSwarm Worker</h2>
            <p>{{ swarm || 'Unavailable' }}</p>
          </div>
        </section>
        <section class="mission-info-card" aria-labelledby="mission-backup">
          <svg viewBox="0 0 50 50" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
            <path d="M16 38H13a9 9 0 1 1 1-18 12 12 0 0 1 24 0 9 9 0 1 1 0 18h-3" />
            <path d="M25 38V23m-6 6 6-6 6 6" stroke="#ff7be5" />
          </svg>
          <div>
            <h2 id="mission-backup">Backup</h2>
            <p>Unavailable</p>
          </div>
        </section>
      </div>
    </div>

    <div class="mission-readings">
      <p class="mission-host-label">Gateway host</p>
      <MissionMetrics :cpu="metrics.cpu" :memory="metrics.memory" :storage="metrics.storage"
        :down-mbps="metrics.downMbps" :up-mbps="metrics.upMbps" :history="history" :stale="!live" />
    </div>
  </main>
</template>
