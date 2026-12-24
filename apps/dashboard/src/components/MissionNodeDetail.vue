<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import type { EcosystemSnapshot } from '../composables/useMission'
import { appearance, currentTheme } from '../data/appearance'
import type { MissionNodeId } from './MissionMap.vue'

interface MetricsSummary {
  cpu: number | null
  memory: number | null
  storage: number | null
  downMbps: number | null
  upMbps: number | null
}

const props = defineProps<{
  nodeId: MissionNodeId
  live: boolean
  pc: boolean
  browser: boolean
  internetOnline?: boolean
  status: string
  metrics: MetricsSummary
  ecosystem: EcosystemSnapshot
  activeNodeCount: number
}>()

const emit = defineEmits<{
  close: []
}>()

const closeButton = ref<HTMLButtonElement>()
const dialogEl = ref<HTMLElement>()

function fmtPercent(value: number | null) {
  return value === null || !Number.isFinite(value) ? 'Unavailable' : `${Math.round(value)}%`
}

function fmtMbps(value: number | null) {
  return value === null || !Number.isFinite(value)
    ? 'Unavailable'
    : `${new Intl.NumberFormat(undefined, { maximumFractionDigits: 1 }).format(value)} Mb/s`
}

interface DetailSpec {
  title: string
  tier: string
  state: 'available' | 'offline' | 'unknown' | 'alert'
  stateLabel: string
  summary: string
  rows: Array<{ label: string; value: string }>
  actions: Array<{ label: string; to: string }>
  events?: Array<{ id: string; label: string; tone: string }>
}

const detail = computed<DetailSpec>(() => {
  const eco = props.ecosystem
  switch (props.nodeId) {
    case 'display':
      return {
        title: props.browser ? 'Browser UI' : 'LG TV Display',
        tier: 'Tier 1 · Edge Presentation',
        state: 'available',
        stateLabel: 'Active',
        summary: 'Client surface rendering the Nexus TV dashboard and spatial navigation.',
        rows: [
          { label: 'Runtime', value: props.browser ? 'Desktop / Web Browser' : 'webOS TV Runtime' },
          { label: 'Active theme', value: currentTheme.value.name },
          { label: 'Wallpaper scene', value: appearance.wallpaper },
          { label: 'Living sky & motion', value: `${appearance.living ? 'Living on' : 'Living off'} · ${appearance.motion ? 'Motion on' : 'Reduced'}` },
        ],
        actions: [{ label: 'Open Appearance Settings', to: '/settings' }],
      }

    case 'internet': {
      const online = props.internetOnline ?? true
      return {
        title: 'Internet / WAN',
        tier: 'Tier 1 · External Uplink',
        state: !online ? 'offline' : props.live ? 'available' : 'unknown',
        stateLabel: !online ? 'Offline' : props.live ? 'Online' : 'Link up',
        summary: 'External WAN uplink routed through the Local Router for IPTV feeds, weather, and remote access.',
        rows: [
          { label: 'Client network link', value: online ? 'Browser / TV online' : 'Offline (no network link)' },
          { label: 'Gateway download', value: fmtMbps(props.metrics.downMbps) },
          { label: 'Gateway upload', value: fmtMbps(props.metrics.upMbps) },
          { label: 'Verification scope', value: 'Client navigator.onLine & Gateway host throughput' },
        ],
        actions: [
          { label: 'Open Live TV', to: '/tv' },
          { label: 'Open Weather', to: '/weather' },
        ],
      }
    }

    case 'gateway':
      return {
        title: 'Nexus Gateway',
        tier: 'Tier 2 · Coordinator & Policy Gate',
        state: props.live ? 'available' : 'offline',
        stateLabel: props.live ? 'Routing' : 'Standby',
        summary: 'Central coordinator mediating read-only status probes, media relay, and policy gates.',
        rows: [
          { label: 'Connection', value: props.status },
          { label: 'Host', value: 'Main Dev PC' },
          { label: 'Host CPU / Memory', value: `${fmtPercent(props.metrics.cpu)} · ${fmtPercent(props.metrics.memory)}` },
          { label: 'Host Storage', value: fmtPercent(props.metrics.storage) },
          { label: 'Active ecosystem nodes', value: `${props.activeNodeCount} / 8 reachable` },
        ],
        actions: [{ label: 'Open Pairing & Settings', to: '/pair' }],
        events: eco.decisions.map((d) => ({ id: d.id, label: d.label, tone: d.tone })),
      }

    case 'router':
      return {
        title: 'Local Router',
        tier: 'Tier 2 · LAN & Network Bridge',
        state: props.live ? 'available' : 'unknown',
        stateLabel: props.live ? 'LAN Active' : 'Standby',
        summary: 'Local network path linking the TV display, Gateway host, and RFC1918 ecosystem devices.',
        rows: [
          { label: 'Path state', value: props.live ? 'Gateway host reachable over LAN' : 'Gateway unreachable' },
          { label: 'Host download rate', value: fmtMbps(props.metrics.downMbps) },
          { label: 'Host upload rate', value: fmtMbps(props.metrics.upMbps) },
          { label: 'Telemetry source', value: 'Gateway host network counters (no direct router API)' },
        ],
        actions: [],
      }

    case 'devswarm': {
      const counts = eco.devswarm.counts
      return {
        title: 'DevSwarm',
        tier: 'Tier 4 · Hosted on Main Dev PC',
        state: eco.devswarm.emergencyStop ? 'alert' : eco.devswarm.state,
        stateLabel: eco.devswarm.emergencyStop ? 'Emergency Stop' : eco.devswarm.detail,
        summary: 'Optional autonomous engineering orchestrator reporting bounded run counts and review gates.',
        rows: counts
          ? [
              { label: 'Running / Queued', value: `${counts.running} running · ${counts.queued} queued` },
              { label: 'Needs review', value: String(counts.needsReview) },
              { label: 'Blocked', value: String(counts.blocked) },
              { label: 'Completed today', value: String(counts.doneToday) },
            ]
          : [
              { label: 'Status', value: eco.swarmText },
              { label: 'Emergency stop', value: eco.devswarm.emergencyStop ? 'Active' : 'Clear' },
            ],
        actions: [],
        events: eco.decisions
          .filter((d) => d.source === 'devswarm')
          .map((d) => ({ id: d.id, label: d.label, tone: d.tone })),
      }
    }

    case 'nas':
      return {
        title: 'NAS / Media Library',
        tier: 'Tier 3 · Storage & Media',
        state: eco.nas.state,
        stateLabel: eco.nas.detail,
        summary: 'Alt-F NAS storage probe and local media catalog served through the Gateway.',
        rows: [
          { label: 'Probe status', value: eco.nas.detail },
          { label: 'Adapter state', value: eco.nas.state },
        ],
        actions: [{ label: 'Open Media Library', to: '/library' }],
      }

    case 'devpc': {
      const hosted = [
        props.live ? 'Nexus Gateway' : null,
        props.pc || eco.sunshine.state === 'available' ? 'Sunshine' : null,
        eco.devswarm.state === 'available' ? 'DevSwarm' : null,
      ].filter(Boolean)
      return {
        title: 'Main Dev PC',
        tier: 'Tier 3 · Host',
        state: props.live ? 'available' : 'unknown',
        stateLabel: props.live ? 'Online' : 'Standby',
        summary: 'Workstation that runs the Nexus Gateway, the Sunshine streaming host and the DevSwarm control plane. A live gateway means this PC is on.',
        rows: [
          { label: 'Services up', value: hosted.length ? `${hosted.length} / 3 · ${hosted.join(', ')}` : 'None reachable' },
          { label: 'Sunshine', value: eco.sunshine.detail },
          { label: 'DevSwarm', value: eco.devswarm.detail },
          { label: 'Host CPU / Memory', value: `${fmtPercent(props.metrics.cpu)} · ${fmtPercent(props.metrics.memory)}` },
        ],
        actions: [
          { label: 'Open Gaming', to: '/gaming' },
          { label: 'Open Desktop', to: '/desktop' },
        ],
      }
    }

    case 'sunshine':
      return {
        title: 'Sunshine',
        tier: 'Tier 4 · Hosted on Main Dev PC',
        state: props.pc ? 'available' : eco.sunshine.state,
        stateLabel: props.pc ? 'Stream available' : eco.sunshine.detail,
        summary: 'Local Sunshine host for Moonlight game streaming and remote desktop handoff.',
        rows: [
          { label: 'Stream availability', value: props.pc ? 'Ready for Moonlight handoff' : eco.sunshine.detail },
          { label: 'Adapter state', value: eco.sunshine.state },
        ],
        actions: [
          { label: 'Open Gaming', to: '/gaming' },
          { label: 'Open Desktop', to: '/desktop' },
        ],
      }

    case 'doorbell':
      return {
        title: 'Front Door',
        tier: 'Tier 3 · Entryway & Events',
        state: eco.doorbell.ringing ? 'alert' : eco.doorbell.state,
        stateLabel: eco.doorbell.detail,
        summary: 'Eufy doorbell status, ring event stream, and on-demand live feed proxy.',
        rows: [
          { label: 'Current state', value: eco.doorbell.detail },
          { label: 'Ring alert', value: eco.doorbell.ringing ? 'Active ring detected' : 'Idle' },
        ],
        actions: [{ label: 'Open Front Door', to: '/doorbell' }],
      }

    case 'iot':
      return {
        title: 'Home IoT',
        tier: 'Tier 3 · Environment & Devices',
        state: eco.iot.state,
        stateLabel: eco.iot.detail,
        summary: 'Home Assistant / smart-home integration monitored through read-only Gateway routes.',
        rows: [
          { label: 'Integration state', value: eco.iot.state },
          { label: 'Detail', value: eco.iot.detail },
        ],
        actions: [{ label: 'Open IoT Home', to: '/iot' }],
      }
  }
})

function getFocusable() {
  if (!dialogEl.value) return []
  return Array.from(dialogEl.value.querySelectorAll<HTMLElement>('button, a[href], [tabindex]:not([tabindex="-1"])'))
    .filter((el) => el.getClientRects().length > 0 && !el.hasAttribute('disabled'))
}

function onKeyDown(event: KeyboardEvent) {
  if (['Escape', 'Backspace', 'BrowserBack', 'GoBack'].includes(event.key) || event.keyCode === 461) {
    event.preventDefault()
    event.stopPropagation()
    emit('close')
    return
  }

  if (event.key === 'Tab' || event.key === 'ArrowRight' || event.key === 'ArrowDown' || event.key === 'ArrowLeft' || event.key === 'ArrowUp') {
    const controls = getFocusable()
    if (!controls.length) return
    const currentIndex = controls.indexOf(document.activeElement as HTMLElement)
    const forward = event.key === 'Tab' ? !event.shiftKey : event.key === 'ArrowRight' || event.key === 'ArrowDown'
    const nextIndex = currentIndex === -1
      ? 0
      : (currentIndex + (forward ? 1 : -1) + controls.length) % controls.length
    event.preventDefault()
    event.stopPropagation()
    controls[nextIndex].focus({ preventScroll: true })
  }
}

watch(() => props.nodeId, async () => {
  await nextTick()
  closeButton.value?.focus({ preventScroll: true })
})

onMounted(async () => {
  window.addEventListener('keydown', onKeyDown, true)
  await nextTick()
  closeButton.value?.focus({ preventScroll: true })
})

onBeforeUnmount(() => {
  window.removeEventListener('keydown', onKeyDown, true)
})
</script>

<template>
  <div class="mission-detail-backdrop" @click.self="emit('close')">
    <section
      ref="dialogEl"
      class="mission-detail-dialog"
      role="dialog"
      aria-modal="true"
      aria-labelledby="mission-detail-title"
    >
      <header class="mission-detail-head">
        <div>
          <p class="mission-detail-tier">{{ detail.tier }}</p>
          <h2 id="mission-detail-title">{{ detail.title }}</h2>
        </div>
        <div class="mission-detail-head-right">
          <span class="mission-badge" :data-tone="detail.state === 'available' ? 'active' : detail.state === 'alert' || detail.state === 'offline' ? 'alert' : 'idle'">
            {{ detail.stateLabel }}
          </span>
          <button
            ref="closeButton"
            type="button"
            class="mission-button"
            data-spatial-focus
            aria-label="Close node details"
            @click="emit('close')"
          >
            Close
          </button>
        </div>
      </header>

      <p class="mission-detail-summary">{{ detail.summary }}</p>

      <dl class="mission-detail-grid">
        <div v-for="row in detail.rows" :key="row.label" class="mission-detail-row">
          <dt>{{ row.label }}</dt>
          <dd>{{ row.value }}</dd>
        </div>
      </dl>

      <div v-if="detail.events && detail.events.length" class="mission-detail-events">
        <h3>Recent activity</h3>
        <ul class="mission-decision-list">
          <li
            v-for="event in detail.events"
            :key="event.id"
            class="mission-decision-item"
            :data-tone="event.tone"
          >
            <span class="mission-decision-label">
              <span class="mission-decision-pip" aria-hidden="true"></span>
              <span>{{ event.label }}</span>
            </span>
          </li>
        </ul>
      </div>

      <footer v-if="detail.actions.length" class="mission-detail-actions">
        <RouterLink
          v-for="action in detail.actions"
          :key="action.to"
          :to="action.to"
          class="mission-button mission-detail-cta"
          data-spatial-focus
        >
          {{ action.label }}
        </RouterLink>
      </footer>
    </section>
  </div>
</template>
