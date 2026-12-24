<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref } from 'vue'
import HomeIcon from '../components/HomeIcon.vue'
import HomeSupportIcon from '../components/HomeSupportIcon.vue'
import LivingSky from '../components/LivingSky.vue'
import MissionMap, { type MissionNodeId } from '../components/MissionMap.vue'
import MissionMetrics from '../components/MissionMetrics.vue'
import MissionNodeDetail from '../components/MissionNodeDetail.vue'
import ThemeAmbience from '../components/ThemeAmbience.vue'
import { useMission } from '../composables/useMission'
import { appearance, currentTheme } from '../data/appearance'
import { isWebOsRuntime } from '../services/webos'
import './mission.css'

const { metrics, live, pc, swarm, ecosystem, history, upHistory, refresh, busy, status } = useMission()
const browser = !isWebOsRuntime()
const clock = ref(new Date())
const back = ref<HTMLElement>()
const selectedNode = ref<MissionNodeId | null>(null)
const lastTrigger = ref<HTMLElement | null>(null)
const internetOnline = ref(typeof navigator !== 'undefined' ? navigator.onLine : true)
const timestamp = computed(() => clock.value.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', hour12: false }))
const seconds = computed(() => String(clock.value.getSeconds()).padStart(2, '0'))
let clockTimer: ReturnType<typeof setInterval> | undefined

function syncNetworkState() {
  internetOnline.value = navigator.onLine
}

function openNodeDetail(nodeId: MissionNodeId) {
  lastTrigger.value = document.activeElement instanceof HTMLElement ? document.activeElement : null
  selectedNode.value = nodeId
}

function closeNodeDetail() {
  selectedNode.value = null
  lastTrigger.value?.focus({ preventScroll: true })
  lastTrigger.value = null
}

const ecosystemLinks = computed(() => [
  {
    id: 'internet' as const,
    label: 'Internet / WAN',
    node: {
      state: !internetOnline.value ? 'offline' as const : live.value ? 'available' as const : 'unknown' as const,
      detail: !internetOnline.value ? 'Offline' : live.value ? 'Online' : 'Link up',
    },
  },
  {
    id: 'router' as const,
    label: 'Local Router',
    node: {
      state: live.value ? 'available' as const : 'unknown' as const,
      detail: live.value ? 'LAN · Active' : 'Standby',
    },
  },
  { id: 'nas' as const, label: 'NAS / Media', node: ecosystem.value.nas },
  { id: 'sunshine' as const, label: 'Sunshine PC', node: ecosystem.value.sunshine },
  { id: 'doorbell' as const, label: 'Front Door', node: ecosystem.value.doorbell },
  { id: 'iot' as const, label: 'Home IoT', node: ecosystem.value.iot },
])

const activeNodeCount = computed(() => {
  const nodes = [
    internetOnline.value && live.value ? 'available' : internetOnline.value ? 'unknown' : 'offline',
    live.value ? 'available' : 'offline',
    live.value ? 'available' : 'unknown',
    ecosystem.value.nas.state,
    ecosystem.value.sunshine.state,
    ecosystem.value.devswarm.state,
    ecosystem.value.doorbell.state,
    ecosystem.value.iot.state,
  ]
  return nodes.filter((state) => state === 'available').length
})

const healthPct = computed(() => Math.round((activeNodeCount.value / 8) * 100))

onMounted(() => {
  clockTimer = setInterval(() => { clock.value = new Date() }, 1000)
  window.addEventListener('online', syncNetworkState)
  window.addEventListener('offline', syncNetworkState)
  back.value?.querySelector<HTMLElement>('a')?.focus({ preventScroll: true })
})

onBeforeUnmount(() => {
  clearInterval(clockTimer)
  window.removeEventListener('online', syncNetworkState)
  window.removeEventListener('offline', syncNetworkState)
})
</script>

<template>
  <main class="mission-control" aria-labelledby="mission-title">
    <div class="mission-backdrop" aria-hidden="true">
      <ThemeAmbience
        :scene="appearance.wallpaper"
        :position-x="appearance.wallpaper === 'neon-horizon' ? 1 : 0.5"
        :position-y="0.53"
      />
      <LivingSky />
    </div>

    <header class="mission-header">
      <div class="mission-heading">
        <div class="mission-brand">
          <HomeIcon name="brand" />
          <span>NEXUS</span>
        </div>
        <div class="mission-title-group">
          <span class="mission-eyebrow">System Command</span>
          <h1 id="mission-title">Mission Control</h1>
        </div>
        <div class="mission-header-pills">
          <span class="mission-status-pill" :data-live="live" role="status">
            <span class="mission-live-dot" aria-hidden="true"></span>
            {{ status }}
          </span>
          <span class="mission-theme-chip">{{ currentTheme.name }}</span>
        </div>
      </div>

      <div class="mission-header-actions">
        <div class="mission-clock" aria-label="Current time">
          <HomeSupportIcon name="clock" />
          <time :datetime="clock.toISOString()">{{ timestamp }}<span class="mission-clock-sec">:{{ seconds }}</span></time>
        </div>
        <button
          type="button"
          class="mission-button mission-refresh-btn"
          :class="{ 'is-busy': busy }"
          data-spatial-focus
          :aria-disabled="busy"
          @click="!busy && refresh()"
        >
          <HomeSupportIcon name="refresh" />
          <span>{{ busy ? 'Syncing…' : 'Refresh' }}</span>
        </button>
        <div ref="back">
          <RouterLink to="/" class="mission-button mission-home-btn" data-ambient-back data-nav-focus data-spatial-focus>
            <HomeIcon name="home" />
            <span>Home</span>
          </RouterLink>
        </div>
      </div>
    </header>

    <div class="mission-stage">
      <section class="mission-panel mission-topology-panel" aria-label="Ecosystem hierarchy and routing">
        <span class="mission-reticle mission-reticle-tl" aria-hidden="true"></span>
        <span class="mission-reticle mission-reticle-tr" aria-hidden="true"></span>
        <span class="mission-reticle mission-reticle-bl" aria-hidden="true"></span>
        <span class="mission-reticle mission-reticle-br" aria-hidden="true"></span>

        <div class="mission-panel-head">
          <div class="mission-panel-title-wrap">
            <span class="mission-panel-kicker">Ecosystem Topology</span>
            <div class="mission-health-inline" :title="`${activeNodeCount} of 8 linked services reachable`">
              <strong>{{ activeNodeCount }} / 8</strong>
              <span>linked online</span>
              <span class="mission-health-bar" aria-hidden="true">
                <span class="mission-health-fill" :style="{ width: `${healthPct}%` }"></span>
              </span>
            </div>
          </div>

          <div class="mission-legend" aria-label="Status legend">
            <span class="mission-legend-item" data-tone="active"><i aria-hidden="true"></i>Active</span>
            <span class="mission-legend-item" data-tone="review"><i aria-hidden="true"></i>Review</span>
            <span class="mission-legend-item" data-tone="alert"><i aria-hidden="true"></i>Alert</span>
            <span class="mission-legend-item" data-tone="idle"><i aria-hidden="true"></i>Standby</span>
          </div>
        </div>

        <div class="mission-map-wrap">
          <MissionMap
            :gateway="live"
            :pc="pc"
            :browser="browser"
            :stale="!live"
            :internet-online="internetOnline"
            :ecosystem="ecosystem"
            :down-mbps="metrics.downMbps"
            :up-mbps="metrics.upMbps"
            :selected-node="selectedNode"
            @select="openNodeDetail"
          />
        </div>
      </section>

      <aside class="mission-rail" aria-label="Ecosystem status and decisions">
        <button
          type="button"
          class="mission-panel mission-card mission-card-interactive"
          data-tier="orchestrator"
          data-spatial-focus
          aria-labelledby="mission-swarm"
          @click="openNodeDetail('devswarm')"
        >
          <div class="mission-card-head">
            <h2 id="mission-swarm" class="mission-card-title">
              <span class="mission-card-icon" aria-hidden="true">
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linejoin="round">
                  <path d="m3 9 9-5 9 5-9 5-9-5Z" />
                  <path d="m3 14 9 5 9-5" />
                </svg>
              </span>
              DevSwarm
            </h2>
            <span
              class="mission-badge"
              :data-tone="ecosystem.devswarm.emergencyStop ? 'alert' : ecosystem.devswarm.state === 'available' ? 'active' : 'idle'"
            >
              {{ ecosystem.devswarm.emergencyStop ? 'E-Stop' : ecosystem.devswarm.state === 'available' ? 'Connected' : swarm }}
            </span>
          </div>
          <div v-if="ecosystem.devswarm.counts" class="mission-swarm-pills">
            <div class="mission-swarm-stat" data-stat="running">
              <strong>{{ ecosystem.devswarm.counts.running }}</strong>
              <span>Running</span>
            </div>
            <div class="mission-swarm-stat" data-stat="queued">
              <strong>{{ ecosystem.devswarm.counts.queued }}</strong>
              <span>Queued</span>
            </div>
            <div class="mission-swarm-stat" data-stat="review">
              <strong>{{ ecosystem.devswarm.counts.needsReview }}</strong>
              <span>Review</span>
            </div>
            <div class="mission-swarm-stat" data-stat="blocked">
              <strong>{{ ecosystem.devswarm.counts.blocked }}</strong>
              <span>Blocked</span>
            </div>
          </div>
          <div v-else class="mission-swarm-empty">
            <p class="mission-swarm-fallback">{{ swarm || 'Unavailable' }}</p>
            <span class="mission-card-cta-hint">Inspect ›</span>
          </div>
        </button>

        <section class="mission-panel mission-card" data-tier="nodes" aria-labelledby="mission-nodes-title">
          <div class="mission-card-head">
            <h2 id="mission-nodes-title" class="mission-card-title">
              <span class="mission-card-icon" aria-hidden="true">
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round">
                  <circle cx="12" cy="5" r="2.5" />
                  <circle cx="5" cy="19" r="2.5" />
                  <circle cx="19" cy="19" r="2.5" />
                  <path d="M12 7.5V12m0 0-5.5 4.8M12 12l5.5 4.8" />
                </svg>
              </span>
              Services
            </h2>
            <span class="mission-badge" :data-tone="ecosystem.mode === 'live' ? 'active' : 'idle'">
              {{ ecosystem.mode === 'live' ? 'Live' : 'Standby' }}
            </span>
          </div>
          <div class="mission-node-list">
            <button
              v-for="item in ecosystemLinks"
              :key="item.id"
              type="button"
              class="mission-node-link"
              :data-state="item.node.state"
              data-spatial-focus
              @click="openNodeDetail(item.id)"
            >
              <span class="mission-node-dot" aria-hidden="true"></span>
              <span class="mission-node-copy">
                <strong>{{ item.label }}</strong>
                <span>{{ item.node.detail }}</span>
              </span>
              <span class="mission-node-chevron" aria-hidden="true">›</span>
            </button>
          </div>
        </section>

        <section class="mission-panel mission-card" data-tier="decisions" aria-labelledby="mission-decisions-title">
          <div class="mission-card-head">
            <h2 id="mission-decisions-title" class="mission-card-title">
              <span class="mission-card-icon" aria-hidden="true">
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round">
                  <path d="M6 4v16M6 12h7l4-4M13 12l4 4" />
                </svg>
              </span>
              Routing &amp; Decisions
            </h2>
            <span v-if="ecosystem.decisions.length" class="mission-count-chip">{{ ecosystem.decisions.length }}</span>
          </div>
          <ul v-if="ecosystem.decisions.length" class="mission-decision-list">
            <li
              v-for="event in ecosystem.decisions"
              :key="event.id"
              class="mission-decision-item"
              :data-tone="event.tone"
            >
              <span class="mission-decision-label">
                <span class="mission-decision-pip" aria-hidden="true"></span>
                <span>{{ event.label }}</span>
              </span>
              <span class="mission-decision-source">{{ event.source }}</span>
            </li>
          </ul>
          <p v-else class="mission-swarm-fallback">Policy gate idle — awaiting ecosystem activity.</p>
        </section>
      </aside>
    </div>

    <div class="mission-readings">
      <div class="mission-readings-head">
        <p class="mission-host-label">Gateway Host Telemetry</p>
        <span class="mission-host-sub">Polls every 5 s · host counters</span>
      </div>
      <MissionMetrics
        :cpu="metrics.cpu"
        :memory="metrics.memory"
        :storage="metrics.storage"
        :down-mbps="metrics.downMbps"
        :up-mbps="metrics.upMbps"
        :history="history"
        :up-history="upHistory"
        :stale="!live"
      />
    </div>

    <MissionNodeDetail
      v-if="selectedNode"
      :node-id="selectedNode"
      :live="live"
      :pc="pc"
      :browser="browser"
      :internet-online="internetOnline"
      :status="status"
      :metrics="metrics"
      :ecosystem="ecosystem"
      :active-node-count="activeNodeCount"
      @close="closeNodeDetail"
    />
  </main>
</template>
