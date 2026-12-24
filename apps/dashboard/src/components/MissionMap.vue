<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref } from 'vue'
import type { EcosystemSnapshot } from '../composables/useMission'
import { wallpaperUrl } from '../data/appearance'
import type { ServiceState } from '../data/dashboard'

export type MissionNodeId =
  | 'display'
  | 'internet'
  | 'gateway'
  | 'router'
  | 'nas'
  | 'devpc'
  | 'sunshine'
  | 'devswarm'
  | 'doorbell'
  | 'iot'

const props = defineProps<{
  gateway: boolean
  pc: boolean
  browser: boolean
  stale: boolean
  internetOnline?: boolean
  ecosystem?: EcosystemSnapshot
  downMbps?: number | null
  upMbps?: number | null
  selectedNode?: MissionNodeId | null
}>()

const emit = defineEmits<{
  select: [nodeId: MissionNodeId]
}>()

const hidden = ref(document.hidden)
const gatewayLive = computed(() => props.gateway && !props.stale)
const pcLive = computed(() => props.gateway && props.pc && !props.stale)
const wanOnline = computed(() => props.internetOnline ?? true)

const wanState = computed<ServiceState>(() => {
  if (!wanOnline.value) return 'offline'
  return gatewayLive.value ? 'available' : 'unknown'
})

const wanSubtitle = computed(() => {
  if (!wanOnline.value) return 'Offline'
  if (gatewayLive.value && props.downMbps !== null && props.downMbps !== undefined && Number.isFinite(props.downMbps)) {
    const down = new Intl.NumberFormat(undefined, { maximumFractionDigits: 1 }).format(props.downMbps)
    return `Online · ↓ ${down} Mb/s`
  }
  return gatewayLive.value ? 'Online' : 'Link up'
})

const routerSubtitle = computed(() => {
  if (!gatewayLive.value) return 'LAN · Standby'
  if (props.upMbps !== null && props.upMbps !== undefined && Number.isFinite(props.upMbps)) {
    const up = new Intl.NumberFormat(undefined, { maximumFractionDigits: 1 }).format(props.upMbps)
    return `LAN · ↑ ${up} Mb/s`
  }
  return 'LAN · Active'
})

interface TierNode {
  id: Exclude<MissionNodeId, 'display' | 'internet' | 'gateway' | 'router'>
  label: string
  x: number
  /** Node centre: 474 on the ecosystem bus, 646 for services hosted on the Main Dev PC. */
  y: number
  /** Junction pip on the line feeding this node. */
  pipY: number
  state: ServiceState
  sub: string
  path: string
  gate: 'active' | 'review' | 'alert' | 'idle'
}

const BUS_Y = 474
const HOSTED_Y = 646
const DEVPC_X = 530
const HOSTED_BUS_Y = 572

const ecosystemNodes = computed<TierNode[]>(() => {
  const eco = props.ecosystem
  const nasState: ServiceState = gatewayLive.value ? (eco?.nas.state ?? 'unknown') : 'unknown'
  const pcState: ServiceState = pcLive.value ? 'available' : (gatewayLive.value ? (eco?.sunshine.state ?? 'unknown') : 'unknown')
  const swarmState: ServiceState = gatewayLive.value ? (eco?.devswarm.state ?? 'unknown') : 'unknown'
  const doorState: ServiceState = gatewayLive.value ? (eco?.doorbell.state ?? 'unknown') : 'unknown'
  const iotState: ServiceState = gatewayLive.value ? (eco?.iot.state ?? 'unknown') : 'unknown'

  const swarmCounts = eco?.devswarm.counts
  const swarmGate: TierNode['gate'] = eco?.devswarm.emergencyStop
    ? 'alert'
    : (swarmCounts && (swarmCounts.needsReview > 0 || swarmCounts.blocked > 0))
        ? 'review'
        : swarmState === 'available'
          ? 'active'
          : 'idle'

  const stateLabel = (state: ServiceState, fallback: string) => {
    if (state === 'available') return fallback
    if (state === 'offline') return 'Offline'
    return 'Standby'
  }

  // The gateway runs on the Main Dev PC, so a live gateway means the PC is up.
  const devPcState: ServiceState = gatewayLive.value ? 'available' : 'unknown'
  const hostedCount = [pcState, swarmState].filter((state) => state === 'available').length
  const hostedBranch = (x: number) => {
    const turn = x < DEVPC_X ? -8 : 8
    return `M${DEVPC_X} 560 V${HOSTED_BUS_Y - 8} Q${DEVPC_X} ${HOSTED_BUS_Y} ${DEVPC_X + turn} ${HOSTED_BUS_Y} `
      + `H${x - turn} Q${x} ${HOSTED_BUS_Y} ${x} ${HOSTED_BUS_Y + 8} V${HOSTED_Y - 62}`
  }

  return [
    {
      id: 'nas',
      label: 'NAS / Media',
      x: 268,
      y: BUS_Y,
      pipY: 358,
      state: nasState,
      sub: stateLabel(nasState, 'Reachable'),
      path: 'M660 278 V344 Q660 358 646 358 H282 Q268 358 268 372 V412',
      gate: nasState === 'available' ? 'active' : nasState === 'offline' ? 'alert' : 'idle',
    },
    {
      id: 'devpc',
      label: 'Main Dev PC',
      x: DEVPC_X,
      y: BUS_Y,
      pipY: 358,
      state: devPcState,
      sub: devPcState === 'available' ? `Host · ${hostedCount + 1}/3 services up` : 'Standby',
      path: `M660 278 V344 Q660 358 646 358 H${DEVPC_X + 14} Q${DEVPC_X} 358 ${DEVPC_X} 372 V412`,
      gate: devPcState === 'available' ? 'active' : 'idle',
    },
    {
      id: 'doorbell',
      label: 'Front Door',
      x: 791,
      y: BUS_Y,
      pipY: 358,
      state: doorState,
      sub: eco?.doorbell.ringing ? 'Ringing' : doorState === 'offline' ? 'Offline' : gatewayLive.value ? eco?.doorbell.detail ?? 'Standby' : 'Standby',
      path: 'M660 278 V344 Q660 358 674 358 H777 Q791 358 791 372 V412',
      gate: eco?.doorbell.ringing ? 'alert' : doorState === 'available' ? 'active' : 'idle',
    },
    {
      id: 'iot',
      label: 'Home IoT',
      x: 1052,
      y: BUS_Y,
      pipY: 358,
      state: iotState,
      sub: stateLabel(iotState, 'Connected'),
      path: 'M660 278 V344 Q660 358 674 358 H1038 Q1052 358 1052 372 V412',
      gate: iotState === 'available' ? 'active' : iotState === 'offline' ? 'alert' : 'idle',
    },
    {
      id: 'sunshine',
      label: 'Sunshine',
      x: DEVPC_X - 100,
      y: HOSTED_Y,
      pipY: HOSTED_BUS_Y,
      state: pcState,
      sub: pcState === 'available' ? 'Stream ready' : stateLabel(pcState, 'Ready'),
      path: hostedBranch(DEVPC_X - 100),
      gate: pcState === 'available' ? 'active' : pcState === 'offline' ? 'alert' : 'idle',
    },
    {
      id: 'devswarm',
      label: 'DevSwarm',
      x: DEVPC_X + 100,
      y: HOSTED_Y,
      pipY: HOSTED_BUS_Y,
      state: swarmState,
      sub: eco?.devswarm.emergencyStop
        ? 'E-Stop'
        : swarmCounts
          ? `${swarmCounts.running} run · ${swarmCounts.needsReview} rev`
          : stateLabel(swarmState, 'Connected'),
      path: hostedBranch(DEVPC_X + 100),
      gate: swarmGate,
    },
  ]
})

const tierBands = [
  { id: 't1', index: '01', label: 'Edge & WAN', y: 18, height: 128, midY: 82, tone: 'accent' },
  { id: 't2', index: '02', label: 'Core & LAN', y: 198, height: 132, midY: 266, tone: 'secondary' },
  { id: 't3', index: '03', label: 'Ecosystem', y: 396, height: 168, midY: 480, tone: 'tertiary' },
  { id: 't4', index: '04', label: 'On Dev PC', y: 586, height: 146, midY: 654, tone: 'secondary' },
] as const

const anyEcoActive = computed(() => ecosystemNodes.value.some((n) => n.state === 'available'))

function selectNode(id: MissionNodeId) {
  emit('select', id)
}

function syncVisibility() { hidden.value = document.hidden }
onMounted(() => document.addEventListener('visibilitychange', syncVisibility))
onBeforeUnmount(() => document.removeEventListener('visibilitychange', syncVisibility))
</script>

<template>
  <svg
    class="mission-map"
    viewBox="0 0 1180 744"
    role="region"
    aria-labelledby="mission-map-title"
    :data-hidden="hidden"
  >
    <title id="mission-map-title">
      Interactive Nexus ecosystem infographic. {{ browser ? 'Browser' : 'LG TV' }} display and
      Internet ({{ wanSubtitle }}) connected through Local Router and Nexus Gateway ({{ gatewayLive ? 'live' : 'standby' }})
      to NAS, the Main Dev PC, Front Door, and Home IoT. The Main Dev PC hosts the gateway, Sunshine
      ({{ pcLive ? 'available' : 'standby' }}) and DevSwarm.
    </title>

    <defs>
      <radialGradient id="mm-hub-glow" cx="50%" cy="50%" r="50%">
        <stop offset="0%" stop-color="var(--mission-accent)" stop-opacity="0.32" />
        <stop offset="100%" stop-color="var(--mission-accent)" stop-opacity="0" />
      </radialGradient>
      <radialGradient id="mm-pad-glow" cx="50%" cy="50%" r="50%">
        <stop offset="0%" stop-color="var(--mission-accent)" stop-opacity="0.22" />
        <stop offset="100%" stop-color="var(--mission-accent)" stop-opacity="0" />
      </radialGradient>
      <linearGradient id="mm-tier-band" x1="0" y1="0" x2="1" y2="0">
        <stop offset="0%" stop-color="rgba(255, 255, 255, 0.045)" />
        <stop offset="50%" stop-color="rgba(255, 255, 255, 0.02)" />
        <stop offset="100%" stop-color="rgba(255, 255, 255, 0.035)" />
      </linearGradient>
      <clipPath id="mm-display-clip">
        <rect x="-52" y="-31" width="104" height="58" rx="4" />
      </clipPath>
    </defs>

    <!-- Dedicated Tier Lanes & Left Gutter Badges (never overlap node titles) -->
    <g class="mm-tiers" aria-hidden="true">
      <template v-for="tier in tierBands" :key="tier.id">
        <rect
          x="162"
          :y="tier.y"
          width="1002"
          :height="tier.height"
          rx="16"
          class="mm-tier-band"
        />
        <!-- Left gutter pill badge -->
        <g :transform="`translate(14 ${tier.midY - 26})`" class="mm-tier-badge" :data-tier-tone="tier.tone">
          <rect x="0" y="0" width="134" height="52" rx="12" class="mm-tier-badge-bg" />
          <rect x="0" y="10" width="4" height="32" rx="2" class="mm-tier-badge-bar" />
          <text x="16" y="21" class="mm-tier-index">TIER {{ tier.index }}</text>
          <text x="16" y="39" class="mm-tier-name">{{ tier.label }}</text>
          <!-- Subtle connector notch to lane -->
          <line x1="134" y1="26" x2="148" y2="26" class="mm-tier-notch" />
        </g>
      </template>
    </g>

    <!-- Tier 1 <-> Tier 2 Dual-Lane Flow Traces -->
    <g fill="none" aria-hidden="true">
      <!-- Display <-> Gateway (left x=450 UP, right x=470 DOWN) -->
      <path v-if="gatewayLive" class="mm-trace-glow mm-glow-secondary" d="M450 210 V140" />
      <path class="mm-trace" :class="{ 'mm-live mm-live-secondary': gatewayLive }" d="M450 210 V140" />
      <path v-if="gatewayLive" class="mm-flow mm-flow-up" d="M450 210 V140" />
      <polygon points="450,131 443,145 457,145" class="mm-arrow" :class="{ 'mm-arrow-secondary': gatewayLive }" />
      <path v-if="gatewayLive" class="mm-pulse-chev mm-chev-delay-1" d="M444 176 L450 166 L456 176" stroke="var(--mission-secondary)" />

      <path v-if="gatewayLive" class="mm-trace-glow" d="M470 138 V208" />
      <path class="mm-trace" :class="{ 'mm-live': gatewayLive }" d="M470 138 V208" />
      <path v-if="gatewayLive" class="mm-flow mm-flow-down-short" d="M470 138 V208" />
      <polygon points="470,217 463,203 477,203" class="mm-arrow" :class="{ 'mm-arrow-active': gatewayLive }" />
      <path v-if="gatewayLive" class="mm-pulse-chev mm-chev-delay-2" d="M464 166 L470 176 L476 166" stroke="var(--mission-accent)" />

      <!-- Internet <-> Router (left x=850 DOWN, right x=870 UP) -->
      <path v-if="wanState === 'available'" class="mm-trace-glow" d="M850 134 V208" />
      <path
        class="mm-trace"
        :class="{ 'mm-live': wanState === 'available', 'mm-trace-alert': wanState === 'offline' }"
        d="M850 134 V208"
      />
      <path v-if="wanState === 'available'" class="mm-flow mm-flow-down-short" d="M850 134 V208" />
      <polygon
        points="850,217 843,203 857,203"
        class="mm-arrow"
        :class="{ 'mm-arrow-active': wanState === 'available', 'mm-arrow-alert': wanState === 'offline' }"
      />
      <path v-if="wanState === 'available'" class="mm-pulse-chev mm-chev-delay-1" d="M844 166 L850 176 L856 166" stroke="var(--mission-accent)" />

      <path v-if="wanState === 'available'" class="mm-trace-glow mm-glow-secondary" d="M870 210 V136" />
      <path
        class="mm-trace"
        :class="{ 'mm-live mm-live-secondary': wanState === 'available', 'mm-trace-alert': wanState === 'offline' }"
        d="M870 210 V136"
      />
      <path v-if="wanState === 'available'" class="mm-flow mm-flow-up" d="M870 210 V136" />
      <polygon
        points="870,127 863,141 877,141"
        class="mm-arrow"
        :class="{ 'mm-arrow-secondary': wanState === 'available', 'mm-arrow-alert': wanState === 'offline' }"
      />
      <path v-if="wanState === 'available'" class="mm-pulse-chev mm-chev-delay-2" d="M864 176 L870 166 L876 176" stroke="var(--mission-secondary)" />

      <!-- Horizontal Twin LAN Bridge: Gateway <-> Local Router -->
      <!-- Upper lane: Router -> Gateway (LEFT) -->
      <path v-if="gatewayLive" class="mm-trace-glow" d="M794 257 H526" />
      <path class="mm-trace" :class="{ 'mm-live': gatewayLive }" d="M794 257 H526" />
      <path v-if="gatewayLive" class="mm-flow mm-flow-lan" d="M794 257 H526" />
      <polygon points="516,257 531,250 531,264" class="mm-arrow" :class="{ 'mm-arrow-active': gatewayLive }" />
      <path v-if="gatewayLive" class="mm-pulse-chev mm-chev-delay-1" d="M598 251 L588 257 L598 263" stroke="var(--mission-accent)" />
      <path v-if="gatewayLive" class="mm-pulse-chev mm-chev-delay-2" d="M736 251 L726 257 L736 263" stroke="var(--mission-accent)" />

      <!-- Lower lane: Gateway -> Router (RIGHT) -->
      <path v-if="gatewayLive" class="mm-trace-glow mm-glow-secondary" d="M526 275 H794" />
      <path class="mm-trace" :class="{ 'mm-live mm-live-secondary': gatewayLive }" d="M526 275 H794" />
      <path v-if="gatewayLive" class="mm-flow mm-flow-lan-alt" d="M526 275 H794" />
      <polygon points="804,275 789,268 789,282" class="mm-arrow" :class="{ 'mm-arrow-secondary': gatewayLive }" />
      <path v-if="gatewayLive" class="mm-pulse-chev mm-chev-delay-2" d="M588 269 L598 275 L588 281" stroke="var(--mission-secondary)" />
      <path v-if="gatewayLive" class="mm-pulse-chev mm-chev-delay-1" d="M726 269 L736 275 L726 281" stroke="var(--mission-secondary)" />

      <!-- Center Distribution Tee Badge on LAN Bridge -->
      <g transform="translate(660 266)">
        <rect x="-26" y="-14" width="52" height="28" rx="14" class="mm-bridge-pill" :class="{ 'mm-live': gatewayLive }" />
        <text x="0" y="4" text-anchor="middle" class="mm-bridge-text" :class="{ 'mm-ok': gatewayLive }">LAN</text>
      </g>
    </g>

    <!-- Tier 2 -> Tier 3 Orthogonal Distribution Manifold -->
    <g fill="none" aria-hidden="true">
      <template v-for="(node, idx) in ecosystemNodes" :key="`branch-${node.id}`">
        <path v-if="node.state === 'available'" class="mm-trace-glow" :d="node.path" />
        <path
          class="mm-trace"
          :class="{ 'mm-live': node.state === 'available', 'mm-trace-alert': node.gate === 'alert' }"
          :d="node.path"
        />
        <path
          v-if="node.state === 'available'"
          class="mm-flow"
          :d="node.path"
        />
        <!-- Junction pip along the distribution bus -->
        <circle
          :cx="node.x"
          :cy="node.pipY"
          r="5"
          class="mm-gate-pip"
          :data-gate="node.gate"
        />
        <!-- Prominent directional chevron mid-drop -->
        <path
          v-if="node.state === 'available' && node.y === BUS_Y"
          :d="`M${node.x - 6.5} 381 L${node.x} 391 L${node.x + 6.5} 381`"
          :class="['mm-pulse-chev', `mm-chev-delay-${(idx % 3) + 1}`]"
          stroke="var(--mission-accent)"
        />
        <!-- Bold terminal arrow tip into device -->
        <polygon
          :points="`${node.x},${node.y - 53} ${node.x - 7.5},${node.y - 68} ${node.x + 7.5},${node.y - 68}`"
          class="mm-arrow"
          :class="{
            'mm-arrow-active': node.state === 'available',
            'mm-arrow-review': node.gate === 'review',
            'mm-arrow-alert': node.gate === 'alert',
          }"
        />
      </template>
      <!-- Main Dev PC host junction feeding its hosted services -->
      <circle :cx="DEVPC_X" :cy="HOSTED_BUS_Y" r="6" class="mm-gate-pip" :data-gate="gatewayLive ? 'active' : 'idle'" />
      <!-- Main trunk highlight pip -->
      <circle cx="660" cy="358" r="6" class="mm-gate-pip" :data-gate="anyEcoActive ? 'active' : gatewayLive ? 'active' : 'idle'" />
      <!-- Vertical trunk center arrow (LAN bridge -> bus) -->
      <path v-if="anyEcoActive" d="M652.5 313 L660 324 L667.5 313" class="mm-pulse-chev mm-chev-delay-1" stroke="var(--mission-accent)" />
      <polygon points="660,334 652,320 668,320" class="mm-arrow" :class="{ 'mm-arrow-active': anyEcoActive || gatewayLive }" />
    </g>

    <!-- TIER 1 LEFT: LG TV Display / Browser UI -->
    <g
      transform="translate(460 82)"
      class="mm-interactive-node"
      :class="{ 'mm-selected': selectedNode === 'display' }"
      role="button"
      tabindex="0"
      data-spatial-focus
      :aria-pressed="selectedNode === 'display'"
      :aria-label="`${browser ? 'Browser UI' : 'LG TV Display'}, Tier 1 presentation node. Click for details.`"
      @click="selectNode('display')"
      @keydown.enter.prevent="selectNode('display')"
      @keydown.space.prevent="selectNode('display')"
    >
      <ellipse cx="0" cy="44" rx="54" ry="9" fill="url(#mm-pad-glow)" />
      <!-- Pedestal stand -->
      <path d="M-8 31 L-12 43 H12 L8 31 Z" class="mm-device-fill mm-device-stroke" />
      <path d="M-24 43 H24" class="mm-accent-stroke" stroke-width="2.4" stroke-linecap="round" />
      <!-- Widescreen bezel -->
      <rect x="-56" y="-35" width="112" height="66" rx="7" class="mm-device-fill mm-live-stroke" />
      <image
        :href="wallpaperUrl"
        x="-52"
        y="-31"
        width="104"
        height="58"
        clip-path="url(#mm-display-clip)"
        preserveAspectRatio="xMidYMid slice"
        opacity="0.86"
      />
      <path d="M-52 -31 L10 -31 L-24 27 L-52 27 Z" fill="rgba(255,255,255,0.08)" />
      <circle cx="0" cy="29" r="1.6" fill="var(--mission-accent)" />

      <text x="-76" y="-5" text-anchor="end" class="mm-node-title">
        {{ browser ? 'Browser UI' : 'LG TV Display' }}
      </text>
      <text x="-76" y="15" text-anchor="end" class="mm-node-sub mm-ok">Presentation</text>
      <rect x="-66" y="-44" width="132" height="96" rx="14" class="mm-focus-ring" aria-hidden="true" />
    </g>

    <!-- TIER 1 RIGHT: Internet / WAN Globe -->
    <g
      transform="translate(860 82)"
      class="mm-interactive-node"
      :class="{ 'mm-selected': selectedNode === 'internet' }"
      role="button"
      tabindex="0"
      data-spatial-focus
      :aria-pressed="selectedNode === 'internet'"
      :aria-label="`Internet WAN, ${wanSubtitle}. Click for details.`"
      @click="selectNode('internet')"
      @keydown.enter.prevent="selectNode('internet')"
      @keydown.space.prevent="selectNode('internet')"
    >
      <ellipse cx="0" cy="40" rx="46" ry="8" fill="url(#mm-pad-glow)" />
      <ellipse
        cx="0"
        cy="0"
        rx="44"
        ry="15"
        transform="rotate(-20)"
        fill="none"
        class="mm-orbit-ring"
        :class="{ 'mm-live': wanState === 'available', 'mm-alert': wanState === 'offline' }"
      />
      <circle
        cx="0"
        cy="0"
        r="29"
        class="mm-device-fill"
        :class="{ 'mm-live-stroke': wanState === 'available', 'mm-alert-stroke': wanState === 'offline', 'mm-device-stroke': wanState === 'unknown' }"
      />
      <ellipse cx="0" cy="0" rx="13" ry="29" fill="none" class="mm-globe-grid" />
      <path d="M-28 0 H28 M-24 -12 H24 M-24 12 H24" fill="none" class="mm-globe-grid" />
      <circle cx="21" cy="-21" r="4.2" class="mm-status-dot" :data-gate="wanState === 'available' ? 'active' : wanState === 'offline' ? 'alert' : 'idle'" />

      <text x="64" y="-5" text-anchor="start" class="mm-node-title">Internet / WAN</text>
      <text
        x="64"
        y="15"
        text-anchor="start"
        class="mm-node-sub"
        :class="{ 'mm-ok': wanState === 'available', 'mm-alert-text': wanState === 'offline' }"
      >
        {{ wanSubtitle }}
      </text>
      <rect x="-52" y="-42" width="104" height="94" rx="14" class="mm-focus-ring" aria-hidden="true" />
    </g>

    <!-- TIER 2 LEFT: Nexus Gateway Coordinator & Decision Core -->
    <g
      transform="translate(460 266)"
      class="mm-interactive-node"
      :class="{ 'mm-selected': selectedNode === 'gateway' }"
      role="button"
      tabindex="0"
      data-spatial-focus
      :aria-pressed="selectedNode === 'gateway'"
      :aria-label="`Nexus Gateway, ${gatewayLive ? 'routing active' : 'standby'}. Click for details.`"
      @click="selectNode('gateway')"
      @keydown.enter.prevent="selectNode('gateway')"
      @keydown.space.prevent="selectNode('gateway')"
    >
      <circle v-if="gatewayLive" cx="0" cy="0" r="66" fill="url(#mm-hub-glow)" />
      <circle
        cx="0"
        cy="0"
        r="45"
        class="mm-decision-ring"
        :class="{ 'mm-live': gatewayLive }"
      />
      <polygon
        points="-15,-34 15,-34 34,-15 34,15 15,34 -15,34 -34,15 -34,-15"
        class="mm-hub-core"
        :class="{ 'mm-live': gatewayLive }"
      />
      <polygon
        points="-11,-24 11,-24 24,-11 24,11 11,24 -11,24 -24,11 -24,-11"
        fill="none"
        class="mm-inner-wire"
      />
      <path
        d="M-11 -4 L0 -13 L11 -4 M-11 6 L0 15 L11 6 M-13 1 H13"
        fill="none"
        stroke="currentColor"
        stroke-width="2.2"
        stroke-linecap="round"
        stroke-linejoin="round"
        class="mm-hub-glyph"
      />
      <text x="-66" y="-6" text-anchor="end" class="mm-node-title">Nexus Gateway</text>
      <text x="-66" y="14" text-anchor="end" class="mm-node-sub" :class="{ 'mm-ok': gatewayLive }">
        {{ gatewayLive ? 'Policy gate · Routing' : 'Policy gate · Standby' }}
      </text>
      <rect x="-54" y="-54" width="108" height="108" rx="18" class="mm-focus-ring" aria-hidden="true" />
    </g>

    <!-- TIER 2 RIGHT: Local Router Hardware Infographic -->
    <g
      transform="translate(860 266)"
      class="mm-interactive-node"
      :class="{ 'mm-selected': selectedNode === 'router' }"
      role="button"
      tabindex="0"
      data-spatial-focus
      :aria-pressed="selectedNode === 'router'"
      :aria-label="`Local Router, ${routerSubtitle}. Click for details.`"
      @click="selectNode('router')"
      @keydown.enter.prevent="selectNode('router')"
      @keydown.space.prevent="selectNode('router')"
    >
      <ellipse cx="0" cy="34" rx="58" ry="10" fill="url(#mm-pad-glow)" />
      <path d="M-26 2 V-28 M0 0 V-33 M26 2 V-28" class="mm-antenna" :class="{ 'mm-live': gatewayLive }" />
      <circle cx="-26" cy="-29" r="2.2" class="mm-status-dot" :data-gate="gatewayLive ? 'active' : 'idle'" />
      <circle cx="0" cy="-34" r="2.4" class="mm-status-dot" :data-gate="gatewayLive ? 'active' : 'idle'" />
      <circle cx="26" cy="-29" r="2.2" class="mm-status-dot" :data-gate="gatewayLive ? 'active' : 'idle'" />
      <path d="M-12 -39 q12 -9 24 0 M-18 -44 q18 -13 36 0" fill="none" class="mm-wifi-arc" :class="{ 'mm-live': gatewayLive }" />
      <path d="M-48 4 L-36 -8 H36 L48 4 Z" class="mm-device-top" :class="{ 'mm-live-stroke': gatewayLive, 'mm-device-stroke': !gatewayLive }" />
      <rect x="-48" y="4" width="96" height="22" rx="4" class="mm-device-fill" :class="{ 'mm-live-stroke': gatewayLive, 'mm-device-stroke': !gatewayLive }" />
      <circle cx="-30" cy="15" r="2.5" class="mm-status-dot" :data-gate="gatewayLive ? 'active' : 'idle'" />
      <circle cx="-18" cy="15" r="2.5" class="mm-status-dot" :data-gate="wanState === 'available' ? 'active' : 'idle'" />
      <circle cx="-6" cy="15" r="2.5" class="mm-status-dot" :data-gate="gatewayLive ? 'active' : 'idle'" />
      <path d="M12 15 H36" class="mm-inner-wire" stroke-width="2" stroke-linecap="round" />

      <text x="68" y="-6" text-anchor="start" class="mm-node-title">Local Router</text>
      <text x="68" y="14" text-anchor="start" class="mm-node-sub" :class="{ 'mm-ok': gatewayLive }">
        {{ routerSubtitle }}
      </text>
      <rect x="-58" y="-50" width="116" height="94" rx="14" class="mm-focus-ring" aria-hidden="true" />
    </g>

    <!-- TIER 3: Ecosystem Infographic Nodes -->
    <g
      v-for="node in ecosystemNodes"
      :key="node.id"
      :transform="`translate(${node.x} ${node.y})`"
      class="mm-interactive-node"
      :class="{ 'mm-selected': selectedNode === node.id }"
      role="button"
      tabindex="0"
      data-spatial-focus
      :aria-pressed="selectedNode === node.id"
      :aria-label="`${node.label}, ${node.sub}. Click for details.`"
      @click="selectNode(node.id)"
      @keydown.enter.prevent="selectNode(node.id)"
      @keydown.space.prevent="selectNode(node.id)"
    >
      <ellipse cx="0" cy="24" rx="56" ry="12" fill="url(#mm-pad-glow)" />
      <ellipse
        cx="0"
        cy="22"
        rx="44"
        ry="9"
        class="mm-plinth"
        :class="{ 'mm-live': node.state === 'available', 'mm-alert': node.gate === 'alert' }"
      />

      <!-- 1. NAS / Media: 4-bay storage tower -->
      <g v-if="node.id === 'nas'">
        <path d="M-28 -30 L-16 -38 H28 L18 -30 Z" class="mm-device-top" :class="{ 'mm-live-stroke': node.state === 'available', 'mm-device-stroke': node.state !== 'available' }" />
        <path d="M18 -30 L28 -38 V16 L18 24 Z" class="mm-device-side" :class="{ 'mm-live-stroke': node.state === 'available', 'mm-device-stroke': node.state !== 'available' }" />
        <rect x="-28" y="-30" width="46" height="54" rx="3" class="mm-device-fill" :class="{ 'mm-live-stroke': node.state === 'available', 'mm-device-stroke': node.state !== 'available' }" />
        <g v-for="bay in 4" :key="bay" :transform="`translate(${-23 + (bay - 1) * 10} -23)`">
          <rect x="0" y="0" width="7" height="36" rx="1.5" class="mm-bay" />
          <circle cx="3.5" cy="5" r="1.4" class="mm-status-dot" :data-gate="node.gate" />
        </g>
        <polygon points="21,-8 26,-4 21,0" fill="var(--mission-accent)" opacity="0.78" />
      </g>

      <!-- Main Dev PC: monitor and tower hosting the gateway, Sunshine and DevSwarm -->
      <g v-else-if="node.id === 'devpc'">
        <rect x="-40" y="-36" width="50" height="34" rx="4" class="mm-device-fill" :class="{ 'mm-live-stroke': node.state === 'available', 'mm-device-stroke': node.state !== 'available' }" />
        <rect x="-35" y="-31" width="40" height="24" rx="2" class="mm-bay" />
        <path d="M-29 -21 L-21 -14 L-29 -7 M-17 -9 H-6" fill="none" class="mm-globe-grid" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" />
        <path d="M-19 -2 L-21 12 H-5 L-7 -2 Z" class="mm-device-fill mm-device-stroke" />
        <path d="M-27 13 H1" class="mm-accent-stroke" stroke-width="2.2" stroke-linecap="round" />
        <path d="M16 -34 L22 -40 H40 L34 -34 Z" class="mm-device-top" :class="{ 'mm-live-stroke': node.state === 'available', 'mm-device-stroke': node.state !== 'available' }" />
        <rect x="16" y="-34" width="18" height="50" rx="3" class="mm-device-fill" :class="{ 'mm-live-stroke': node.state === 'available', 'mm-device-stroke': node.state !== 'available' }" />
        <circle cx="25" cy="-24" r="2.6" class="mm-status-dot" :data-gate="node.gate" />
        <path d="M20 -12 H30 M20 -6 H30 M20 0 H30" class="mm-inner-wire" stroke-width="1.4" />
        <circle cx="25" cy="9" r="3.4" fill="none" class="mm-gpu-ring" :class="{ 'mm-live': node.state === 'available' }" />
      </g>

      <!-- 2. Sunshine PC: Workstation GPU tower -->
      <g v-else-if="node.id === 'sunshine'">
        <path d="M-26 -32 L-12 -40 H30 L18 -32 Z" class="mm-device-top" :class="{ 'mm-live-stroke': node.state === 'available', 'mm-device-stroke': node.state !== 'available' }" />
        <path d="M18 -32 L30 -40 V16 L18 24 Z" class="mm-device-side" :class="{ 'mm-live-stroke': node.state === 'available', 'mm-device-stroke': node.state !== 'available' }" />
        <rect x="-26" y="-32" width="44" height="56" rx="4" class="mm-device-fill" :class="{ 'mm-live-stroke': node.state === 'available', 'mm-device-stroke': node.state !== 'available' }" />
        <rect x="-20" y="-24" width="32" height="34" rx="3" class="mm-bay" />
        <circle cx="-4" cy="-7" r="10" fill="none" class="mm-gpu-ring" :class="{ 'mm-live': node.state === 'available' }" />
        <circle cx="-4" cy="-7" r="3" class="mm-status-dot" :data-gate="node.gate" />
        <path d="M22 -22 L27 -25 M22 -14 L27 -17 M22 -6 L27 -9 M22 2 L27 -1" class="mm-inner-wire" stroke-width="1.5" />
      </g>

      <!-- 3. DevSwarm: Honeycomb agent cluster -->
      <g v-else-if="node.id === 'devswarm'">
        <polygon points="-20,-34 -7,-41 6,-34 6,-19 -7,-12 -20,-19" class="mm-hex-cell" :class="{ 'mm-live': node.state === 'available' }" />
        <polygon points="7,-34 20,-41 33,-34 33,-19 20,-12 7,-19" class="mm-hex-cell" :class="{ 'mm-live': node.state === 'available' }" />
        <polygon points="-6,-10 7,-17 20,-10 20,5 7,12 -6,5" class="mm-hex-cell mm-hex-core" :class="{ 'mm-live': node.state === 'available', 'mm-alert': node.gate === 'alert' }" />
        <polygon points="-33,-10 -20,-17 -7,-10 -7,5 -20,12 -33,5" class="mm-hex-cell" :class="{ 'mm-live': node.state === 'available' }" />
        <circle cx="-7" cy="-26" r="2.6" class="mm-status-dot" :data-gate="node.gate" />
        <circle cx="20" cy="-26" r="2.6" class="mm-status-dot" :data-gate="node.gate" />
        <circle cx="7" cy="-2" r="3.4" class="mm-status-dot" :data-gate="node.gate" />
        <circle cx="-20" cy="-2" r="2.6" class="mm-status-dot" :data-gate="node.gate" />
      </g>

      <!-- 4. Front Door: Video doorbell unit -->
      <g v-else-if="node.id === 'doorbell'">
        <circle v-if="ecosystem?.doorbell.ringing" cx="0" cy="-4" r="34" class="mm-ring-pulse" />
        <rect
          x="-18"
          y="-36"
          width="36"
          height="58"
          rx="14"
          class="mm-device-fill"
          :class="{ 'mm-live-stroke': node.state === 'available', 'mm-alert-stroke': node.gate === 'alert', 'mm-device-stroke': node.state !== 'available' && node.gate !== 'alert' }"
        />
        <circle cx="0" cy="-18" r="9" class="mm-bay" />
        <circle cx="0" cy="-18" r="4" class="mm-globe-grid" />
        <circle cx="2" cy="-20" r="1.3" fill="#ffffff" opacity="0.7" />
        <circle cx="0" cy="7" r="7.5" fill="none" class="mm-halo-ring" :data-gate="node.gate" />
        <circle cx="0" cy="7" r="3.2" class="mm-status-dot" :data-gate="node.gate" />
        <path d="M24 -12 q6 8 0 16 M29 -16 q9 12 0 24" fill="none" class="mm-wifi-arc" :class="{ 'mm-live': node.state === 'available' || ecosystem?.doorbell.ringing }" />
      </g>

      <!-- 5. Home IoT: Architectural smart home + sensor mesh -->
      <g v-else>
        <path
          d="M-32 -8 L0 -36 L32 -8 V20 H-32 Z"
          class="mm-device-fill"
          :class="{ 'mm-live-stroke': node.state === 'available', 'mm-device-stroke': node.state !== 'available' }"
        />
        <path d="M0 -14 L-14 6 H14 Z" fill="none" class="mm-inner-wire" stroke-width="1.5" />
        <circle cx="0" cy="-14" r="3" class="mm-status-dot" :data-gate="node.gate" />
        <circle cx="-14" cy="6" r="2.6" class="mm-status-dot" :data-gate="node.gate" />
        <circle cx="14" cy="6" r="2.6" class="mm-status-dot" :data-gate="node.gate" />
      </g>

      <!-- Label pill backing for legibility -->
      <rect x="-76" y="32" width="152" height="46" rx="11" class="mm-label-pill" />
      <text x="0" y="50" text-anchor="middle" class="mm-node-title">{{ node.label }}</text>
      <text
        x="0"
        y="68"
        text-anchor="middle"
        class="mm-node-sub"
        :class="{ 'mm-ok': node.state === 'available', 'mm-warn-text': node.gate === 'review', 'mm-alert-text': node.gate === 'alert' }"
      >
        {{ node.sub }}
      </text>
      <rect x="-82" y="-46" width="164" height="130" rx="16" class="mm-focus-ring" aria-hidden="true" />
    </g>
  </svg>
</template>

<style scoped>
.mission-map {
  display: block;
  width: 100%;
  height: auto;
  overflow: visible;
}

/* ---------- Tier Bands & Gutter Badges ---------- */
.mm-tier-band {
  fill: url(#mm-tier-band);
  stroke: rgba(255, 255, 255, 0.06);
  stroke-width: 1;
}

.mm-tier-badge-bg {
  fill: rgba(8, 20, 40, 0.68);
  stroke: rgba(255, 255, 255, 0.11);
  stroke-width: 1;
}

.mm-tier-badge-bar {
  fill: var(--mission-accent);
  opacity: 0.85;
}

.mm-tier-badge[data-tier-tone='secondary'] .mm-tier-badge-bar {
  fill: var(--mission-secondary);
}

.mm-tier-badge[data-tier-tone='tertiary'] .mm-tier-badge-bar {
  fill: var(--mission-tertiary);
}

.mm-tier-index {
  fill: var(--mission-accent);
  font-size: 9.5px;
  font-weight: 760;
  letter-spacing: 0.18em;
}

.mm-tier-badge[data-tier-tone='secondary'] .mm-tier-index {
  fill: var(--mission-secondary);
}

.mm-tier-badge[data-tier-tone='tertiary'] .mm-tier-index {
  fill: #a580ff;
}

.mm-tier-name {
  fill: var(--mission-ink);
  font-size: 13px;
  font-weight: 680;
  letter-spacing: -0.01em;
}

.mm-tier-notch {
  stroke: rgba(255, 255, 255, 0.16);
  stroke-width: 1.5;
  stroke-dasharray: 2 3;
}

/* ---------- Bold Flow Lines & Prominent Arrows ---------- */
.mm-trace-glow {
  stroke: var(--mission-accent);
  stroke-opacity: 0.15;
  stroke-width: 9;
  stroke-linecap: round;
  stroke-linejoin: round;
}

.mm-trace-glow.mm-glow-secondary {
  stroke: var(--mission-secondary);
}

.mm-trace {
  stroke: var(--mission-muted);
  stroke-opacity: 0.3;
  stroke-width: 2.6;
  stroke-linecap: round;
  stroke-linejoin: round;
  stroke-dasharray: 5 8;
  transition: stroke 320ms ease, stroke-opacity 320ms ease;
}

.mm-trace.mm-live {
  stroke: var(--mission-accent);
  stroke-opacity: 0.62;
  stroke-width: 3.4;
  stroke-dasharray: none;
}

.mm-trace.mm-live-secondary {
  stroke: var(--mission-secondary);
  stroke-opacity: 0.6;
}

.mm-trace.mm-trace-alert {
  stroke: var(--mission-alert);
  stroke-opacity: 0.62;
  stroke-width: 3;
  stroke-dasharray: 6 6;
}

.mm-flow {
  stroke: var(--mission-ok);
  stroke-opacity: 0.94;
  stroke-width: 4.4;
  stroke-linecap: round;
  stroke-linejoin: round;
  stroke-dasharray: 26 98;
  animation: mm-flow-down 4.4s linear infinite;
}

.mm-flow-down-short {
  stroke-dasharray: 18 46;
  animation: mm-flow-short 2.4s linear infinite;
}

.mm-flow-up {
  stroke: var(--mission-secondary);
  stroke-dasharray: 18 46;
  animation: mm-flow-short 2.4s linear infinite;
}

.mm-flow-lan {
  stroke: var(--mission-ok);
  stroke-dasharray: 24 68;
  animation: mm-flow-lan 3s linear infinite;
}

.mm-flow-lan-alt {
  stroke: var(--mission-secondary);
  stroke-dasharray: 24 68;
  animation: mm-flow-lan 3s linear infinite;
}

/* Prominent static directional arrowheads */
.mm-arrow {
  fill: var(--mission-muted);
  opacity: 0.42;
  transition: fill 260ms ease, opacity 260ms ease;
}

.mm-arrow.mm-arrow-active {
  fill: var(--mission-accent);
  opacity: 0.98;
  filter: drop-shadow(0 0 5px var(--mission-glow));
}

.mm-arrow.mm-arrow-secondary {
  fill: var(--mission-secondary);
  opacity: 0.98;
  filter: drop-shadow(0 0 5px var(--mission-secondary-glow));
}

.mm-arrow.mm-arrow-review {
  fill: var(--mission-warn);
  opacity: 0.98;
}

.mm-arrow.mm-arrow-alert {
  fill: var(--mission-alert);
  opacity: 0.98;
}

/* Animated sequential directional chevrons */
.mm-pulse-chev {
  fill: none;
  stroke-width: 2.6;
  stroke-linecap: round;
  stroke-linejoin: round;
  opacity: 0.25;
  animation: mm-chev-pulse 1.8s ease-in-out infinite;
}

.mm-chev-delay-1 { animation-delay: 0s; }
.mm-chev-delay-2 { animation-delay: 0.45s; }
.mm-chev-delay-3 { animation-delay: 0.9s; }

/* Center LAN Bridge Pill */
.mm-bridge-pill {
  fill: rgba(7, 16, 32, 0.88);
  stroke: var(--mission-border);
  stroke-width: 1.5;
}

.mm-bridge-pill.mm-live {
  stroke: var(--mission-accent);
  filter: drop-shadow(0 0 8px var(--mission-glow));
}

.mm-bridge-text {
  fill: var(--mission-muted);
  font-size: 10.5px;
  font-weight: 760;
  letter-spacing: 0.14em;
}

.mm-bridge-text.mm-ok {
  fill: var(--mission-ok);
}

/* ---------- Nodes & Devices ---------- */
.mm-decision-ring {
  fill: none;
  stroke: var(--mission-muted);
  stroke-opacity: 0.28;
  stroke-width: 1.8;
  stroke-dasharray: 14 10 4 10;
}

.mm-decision-ring.mm-live {
  stroke: var(--mission-accent);
  stroke-opacity: 0.58;
  animation: mm-ring-rotate 22s linear infinite;
  transform-origin: 0 0;
}

.mm-hub-core {
  fill: var(--mission-surface-elevated);
  stroke: var(--mission-border);
  stroke-width: 2;
}

.mm-hub-core.mm-live {
  stroke: var(--mission-accent);
  filter: drop-shadow(0 0 12px var(--mission-glow));
}

.mm-hub-glyph {
  color: var(--mission-accent);
}

.mm-device-fill { fill: var(--mission-surface-elevated); }
.mm-device-top { fill: rgba(255, 255, 255, 0.09); }
.mm-device-side { fill: rgba(0, 0, 0, 0.28); }
.mm-device-stroke { stroke: var(--mission-border); stroke-width: 1.5; }
.mm-live-stroke { stroke: var(--mission-border-strong); stroke-width: 1.7; }
.mm-alert-stroke { stroke: var(--mission-alert); stroke-width: 1.9; }
.mm-accent-stroke { stroke: var(--mission-accent); opacity: 0.78; }
.mm-inner-wire { stroke: var(--mission-muted); stroke-opacity: 0.45; }
.mm-bay { fill: rgba(4, 10, 22, 0.62); stroke: var(--mission-border); stroke-width: 1; }
.mm-globe-grid { stroke: var(--mission-accent); stroke-opacity: 0.4; stroke-width: 1.1; }
.mm-orbit-ring { stroke: var(--mission-muted); stroke-opacity: 0.36; stroke-width: 1.4; stroke-dasharray: 4 4; }
.mm-orbit-ring.mm-live { stroke: var(--mission-accent); stroke-opacity: 0.76; stroke-dasharray: none; }
.mm-orbit-ring.mm-alert { stroke: var(--mission-alert); stroke-opacity: 0.8; }
.mm-antenna { stroke: var(--mission-muted); stroke-width: 2.3; stroke-linecap: round; }
.mm-antenna.mm-live { stroke: var(--mission-ink); }
.mm-wifi-arc { stroke: var(--mission-muted); stroke-opacity: 0.28; stroke-width: 1.6; stroke-linecap: round; }
.mm-wifi-arc.mm-live { stroke: var(--mission-accent); stroke-opacity: 0.72; }
.mm-gpu-ring { stroke: var(--mission-muted); stroke-opacity: 0.4; stroke-width: 1.7; stroke-dasharray: 5 3; }
.mm-gpu-ring.mm-live { stroke: var(--mission-accent); stroke-opacity: 0.88; }
.mm-hex-cell { fill: var(--mission-surface-elevated); stroke: var(--mission-border); stroke-width: 1.5; }
.mm-hex-cell.mm-live { stroke: var(--mission-border-strong); }
.mm-hex-core.mm-live { stroke: var(--mission-secondary); }
.mm-hex-core.mm-alert { stroke: var(--mission-alert); }
.mm-halo-ring { stroke: var(--mission-muted); stroke-width: 1.7; opacity: 0.5; }
.mm-halo-ring[data-gate='active'] { stroke: var(--mission-accent); opacity: 0.9; }
.mm-halo-ring[data-gate='alert'] { stroke: var(--mission-alert); opacity: 0.96; }
.mm-plinth { fill: rgba(255, 255, 255, 0.035); stroke: var(--mission-border); stroke-width: 1.1; }
.mm-plinth.mm-live { stroke: var(--mission-border-strong); }
.mm-plinth.mm-alert { stroke: var(--mission-alert); }

.mm-interactive-node {
  cursor: pointer;
  outline: none;
  transition: filter 200ms ease;
}

.mm-label-pill {
  fill: rgba(4, 10, 22, 0.62);
  stroke: rgba(255, 255, 255, 0.09);
  stroke-width: 1;
  transition: stroke 200ms ease, fill 200ms ease;
}

.mm-focus-ring {
  fill: none;
  stroke: var(--mission-accent);
  stroke-width: 2;
  stroke-dasharray: 8 6;
  opacity: 0;
  pointer-events: none;
  transition: opacity 180ms ease;
}

.mm-interactive-node:hover .mm-label-pill,
.mm-interactive-node:focus-visible .mm-label-pill,
.mm-interactive-node.mm-selected .mm-label-pill {
  fill: rgba(8, 22, 42, 0.84);
  stroke: var(--mission-border-strong);
}

.mm-interactive-node:focus-visible .mm-focus-ring,
.mm-interactive-node.mm-selected .mm-focus-ring {
  opacity: 0.92;
}

.mm-interactive-node:hover,
.mm-interactive-node:focus-visible,
.mm-interactive-node.mm-selected {
  filter: drop-shadow(0 0 13px var(--mission-glow));
}

.mm-interactive-node.mm-selected .mm-plinth {
  stroke: var(--mission-accent);
  stroke-width: 1.9;
}

.mm-gate-pip,
.mm-status-dot {
  fill: var(--mission-muted);
  opacity: 0.5;
  transition: fill 260ms ease, opacity 260ms ease;
}

.mm-gate-pip[data-gate='active'],
.mm-status-dot[data-gate='active'] {
  fill: var(--mission-accent);
  opacity: 1;
  filter: drop-shadow(0 0 5px var(--mission-glow));
}

.mm-gate-pip[data-gate='review'],
.mm-status-dot[data-gate='review'] {
  fill: var(--mission-warn);
  opacity: 1;
}

.mm-gate-pip[data-gate='alert'],
.mm-status-dot[data-gate='alert'] {
  fill: var(--mission-alert);
  opacity: 1;
}

.mm-ring-pulse {
  fill: none;
  stroke: var(--mission-alert);
  stroke-width: 1.8;
  opacity: 0.58;
  animation: mm-pulse-out 2.4s ease-out infinite;
}

.mm-node-title {
  fill: var(--mission-ink);
  font-size: 16px;
  font-weight: 720;
  letter-spacing: -0.01em;
}

.mm-node-sub {
  fill: var(--mission-muted);
  font-size: 12.2px;
  font-weight: 560;
}

.mm-node-sub.mm-ok { fill: var(--mission-ok); }
.mm-node-sub.mm-warn-text { fill: var(--mission-warn); }
.mm-node-sub.mm-alert-text { fill: var(--mission-alert); }

/* ---------- Animations ---------- */
@keyframes mm-flow-down {
  to { stroke-dashoffset: -248; }
}

@keyframes mm-flow-short {
  to { stroke-dashoffset: -128; }
}

@keyframes mm-flow-lan {
  to { stroke-dashoffset: -184; }
}

@keyframes mm-chev-pulse {
  0%, 100% { opacity: 0.22; }
  50% { opacity: 1; }
}

@keyframes mm-ring-rotate {
  to { transform: rotate(360deg); }
}

@keyframes mm-pulse-out {
  0% { transform: scale(0.92); opacity: 0.68; }
  100% { transform: scale(1.24); opacity: 0; }
}

.mission-map[data-hidden='true'] .mm-flow,
.mission-map[data-hidden='true'] .mm-pulse-chev,
.mission-map[data-hidden='true'] .mm-decision-ring,
.mission-map[data-hidden='true'] .mm-ring-pulse {
  animation-play-state: paused;
}

:global([data-appearance-motion='off'] .mm-flow),
:global([data-appearance-motion='off'] .mm-pulse-chev),
:global([data-appearance-motion='off'] .mm-decision-ring),
:global([data-appearance-motion='off'] .mm-ring-pulse) {
  animation: none;
}

:global([data-appearance-motion='off'] .mm-flow) {
  opacity: 0;
}

:global([data-appearance-motion='off'] .mm-pulse-chev) {
  opacity: 0.72;
}

@media (prefers-reduced-motion: reduce) {
  .mm-flow,
  .mm-pulse-chev,
  .mm-decision-ring,
  .mm-ring-pulse {
    animation: none;
  }
  .mm-flow {
    opacity: 0;
  }
  .mm-pulse-chev {
    opacity: 0.72;
  }
}
</style>
