<script setup lang="ts">
import { computed } from 'vue'

const props = defineProps<{
  cpu: number | null
  memory: number | null
  storage: number | null
  downMbps: number | null
  upMbps: number | null
  history: (number | null)[]
  upHistory?: (number | null)[]
  stale: boolean
}>()

function percentage(value: number | null) {
  return value === null || !Number.isFinite(value) ? null : Math.round(Math.min(100, Math.max(0, value)))
}

function loadLevel(value: number | null) {
  if (value === null) return 'idle'
  if (value >= 90) return 'alert'
  if (value >= 78) return 'warn'
  return 'normal'
}

function megabits(value: number | null) {
  return value === null || !Number.isFinite(value) || value < 0
    ? 'Unavailable'
    : `${new Intl.NumberFormat(undefined, { maximumFractionDigits: 1 }).format(value)} Mb/s`
}

const gauges = computed(() => [
  { id: 'cpu', label: 'CPU', value: percentage(props.cpu) },
  { id: 'memory', label: 'Memory', value: percentage(props.memory) },
  { id: 'storage', label: 'Storage', value: percentage(props.storage) },
].map((g) => ({ ...g, level: loadLevel(g.value) })))

function buildSegments(values: (number | null)[], maxVal: number) {
  const points = values.map((value) => (value !== null && Number.isFinite(value) && value >= 0 ? value : null))
  const segments: Array<Array<[number, number]>> = []
  for (const [index, value] of points.entries()) {
    if (value === null) continue
    if (index === 0 || points[index - 1] === null) segments.push([])
    const x = points.length === 1 ? 100 : (index / (points.length - 1)) * 100
    const y = 50 - (value / maxVal) * 42
    segments[segments.length - 1].push([x, y])
  }
  return segments.map((segment) => {
    const line = segment.map(([x, y], index) => `${index ? 'L' : 'M'}${x.toFixed(2)},${y.toFixed(2)}`).join(' ')
    const [x, y] = segment[segment.length - 1]
    return {
      line,
      fill: segment.length > 1 ? `${line} L${x.toFixed(2)},58 H${segment[0][0].toFixed(2)} Z` : '',
      x,
      y,
      single: segment.length === 1,
    }
  })
}

const chartData = computed(() => {
  const down = props.history.map((v) => (v !== null && Number.isFinite(v) && v >= 0 ? v : null))
  const up = (props.upHistory ?? []).map((v) => (v !== null && Number.isFinite(v) && v >= 0 ? v : null))
  const maxVal = [...down, ...up].reduce<number>((max, v) => Math.max(max, v ?? 0), 1)
  const downSegments = buildSegments(down, maxVal)
  const upSegments = buildSegments(up, maxVal)
  const lastDown = downSegments[downSegments.length - 1] ?? null
  const hasAny = downSegments.length > 0 || upSegments.length > 0
  return {
    maxVal,
    downSegments,
    upSegments,
    lastDown,
    hasAny,
  }
})
</script>

<template>
  <section class="mission-metrics" aria-label="Gateway host telemetry">
    <p
      v-if="stale && (gauges.some(metric => metric.value !== null) || chartData.hasAny)"
      class="mission-metrics-stale"
      role="status"
    >
      Last available readings
    </p>

    <div
      v-for="metric in gauges"
      :key="metric.id"
      class="mission-metric"
      :data-metric="metric.id"
      :data-level="metric.level"
    >
      <div class="mission-metric-icon-wrap" aria-hidden="true">
        <svg
          class="mission-metric-icon"
          viewBox="0 0 44 44"
          fill="none"
          stroke="currentColor"
          stroke-width="1.9"
          stroke-linecap="round"
          stroke-linejoin="round"
        >
          <g v-if="metric.id === 'cpu'">
            <rect x="8" y="8" width="28" height="28" rx="5" />
            <path d="M15 2v6m7-6v6m7-6v6M15 36v6m7-6v6m7-6v6M2 15h6m-6 7h6m-6 7h6m28-14h6m-6 7h6m-6 7h6" />
          </g>
          <g v-else-if="metric.id === 'memory'">
            <rect x="3" y="10" width="38" height="21" rx="3" />
            <path d="M10 31v6m7-6v6m7-6v6m7-6v6M11 16v9m7-9v9m8-9v9m7-9v9" />
          </g>
          <g v-else>
            <ellipse cx="22" cy="10" rx="15" ry="6.5" />
            <path d="M7 10v24c0 3.6 6.7 6.5 15 6.5s15-2.9 15-6.5V10M7 18c0 3.6 6.7 6.5 15 6.5s15-2.9 15-6.5M7 26c0 3.6 6.7 6.5 15 6.5s15-2.9 15-6.5" />
          </g>
        </svg>
      </div>

      <div class="mission-metric-copy">
        <p>{{ metric.label }}</p>
        <strong :class="{ 'mission-metric-missing': metric.value === null }">
          {{ metric.value === null ? 'Unavailable' : `${metric.value}%` }}
        </strong>
      </div>

      <svg class="mission-gauge" viewBox="0 0 100 58" aria-hidden="true">
        <path d="M10 48a40 40 0 0 1 80 0" class="mission-gauge-track" />
        <path d="M10 48a40 40 0 0 1 80 0" class="mission-gauge-ticks" />
        <path
          v-if="metric.value !== null && metric.value > 0"
          d="M10 48a40 40 0 0 1 80 0"
          pathLength="100"
          class="mission-gauge-value"
          :style="{ '--gauge-offset': 100 - metric.value }"
        />
      </svg>
    </div>

    <div class="mission-network">
      <div class="mission-network-top">
        <div class="mission-network-label">
          <div class="mission-metric-icon-wrap mission-net-icon-wrap" aria-hidden="true">
            <svg
              class="mission-metric-icon"
              viewBox="0 0 44 44"
              fill="none"
              stroke="currentColor"
              stroke-width="2.1"
              stroke-linecap="round"
              stroke-linejoin="round"
            >
              <path d="M13 35V9m-7 7 7-7 7 7m11-7v26m-7-7 7 7 7-7" />
            </svg>
          </div>
          <div>
            <p class="mission-net-title">Network Throughput</p>
            <dl class="mission-network-rates">
              <div class="mission-rate-down">
                <dt><span class="sr-only">Download</span><span aria-hidden="true">↓</span></dt>
                <dd>{{ megabits(downMbps) }}</dd>
              </div>
              <div class="mission-rate-up">
                <dt><span class="sr-only">Upload</span><span aria-hidden="true">↑</span></dt>
                <dd>{{ megabits(upMbps) }}</dd>
              </div>
            </dl>
          </div>
        </div>
        <span v-if="chartData.hasAny" class="mission-peak-chip">
          Peak {{ new Intl.NumberFormat(undefined, { maximumFractionDigits: 1 }).format(chartData.maxVal) }}
        </span>
      </div>

      <div v-if="chartData.hasAny" class="mission-chart-shell">
        <svg
          class="mission-network-chart"
          viewBox="0 0 100 58"
          preserveAspectRatio="none"
          role="img"
          aria-label="Network download and upload throughput history"
        >
          <defs>
            <linearGradient id="mission-download-gradient" x2="0" y2="1" gradientUnits="objectBoundingBox">
              <stop stop-color="var(--mission-accent, #00f1dc)" stop-opacity="0.38" />
              <stop offset="1" stop-color="var(--mission-accent, #00f1dc)" stop-opacity="0.01" />
            </linearGradient>
          </defs>
          <line x1="0" y1="29" x2="100" y2="29" class="mission-chart-midline" />
          <template v-for="(segment, index) in chartData.upSegments" :key="`up-${index}`">
            <path v-if="!segment.single" :d="segment.line" class="mission-network-line-up" />
          </template>
          <template v-for="(segment, index) in chartData.downSegments" :key="`down-${index}`">
            <path v-if="segment.fill" :d="segment.fill" fill="url(#mission-download-gradient)" />
            <path v-if="!segment.single" :d="segment.line" class="mission-network-line" />
          </template>
        </svg>
        <span
          v-if="chartData.lastDown"
          class="mission-chart-dot"
          aria-hidden="true"
          :style="{ left: `${chartData.lastDown.x}%`, top: `${(chartData.lastDown.y / 58) * 100}%` }"
        ></span>
      </div>
      <p v-else class="mission-network-empty">Waiting for throughput samples…</p>
    </div>
  </section>
</template>

<style scoped>
.mission-metrics {
  --metric-color: var(--mission-accent, #00f5ef);
  position: relative;
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr)) minmax(0, 1.38fr);
  align-items: stretch;
  gap: 0;
  width: 100%;
  min-height: clamp(104px, 13.5vh, 158px);
  padding: clamp(12px, 1.1vw, 20px) clamp(12px, 1.2vw, 24px);
  border: 1px solid var(--mission-hairline, rgba(255, 255, 255, 0.1));
  border-radius: clamp(14px, 1.25vw, 22px);
  background: var(--mission-surface, rgba(7, 16, 32, 0.58));
  box-shadow: var(--mission-panel-shadow, inset 0 1px 0 rgba(255, 255, 255, 0.08), 0 14px 36px rgba(2, 8, 20, 0.45));
  backdrop-filter: blur(18px) saturate(135%);
  -webkit-backdrop-filter: blur(18px) saturate(135%);
  color: var(--mission-ink, #f4f8ff);
}

.mission-metrics-stale {
  position: absolute;
  z-index: 2;
  top: -0.78em;
  right: 1.5em;
  margin: 0;
  padding: 0.2em 0.8em;
  border: 1px solid rgba(255, 213, 138, 0.5);
  border-radius: 999px;
  background: var(--mission-surface-elevated, #1d1a24);
  color: var(--mission-warn, #ffd58a);
  font-size: 0.72rem;
  font-weight: 650;
  letter-spacing: 0.03em;
}

.mission-metric,
.mission-network {
  padding-inline: clamp(10px, 1.25vw, 24px);
}

.mission-metric + .mission-metric,
.mission-network {
  border-left: 1px solid var(--mission-hairline, rgba(255, 255, 255, 0.09));
}

.mission-metric {
  display: flex;
  align-items: center;
  gap: clamp(8px, 0.85vw, 16px);
  color: var(--metric-color);
  min-width: 0;
}

.mission-metric[data-metric='memory'] {
  --metric-color: var(--mission-secondary, #ff55cf);
}

.mission-metric[data-metric='storage'] {
  --metric-color: var(--mission-tertiary, #7540e5);
}

.mission-metric[data-level='warn'] {
  --metric-color: var(--mission-warn, #ffd58a);
}

.mission-metric[data-level='alert'] {
  --metric-color: var(--mission-alert, #ff7e9d);
}

.mission-metric-icon-wrap {
  display: grid;
  place-items: center;
  width: clamp(32px, 2.7vw, 50px);
  height: clamp(32px, 2.7vw, 50px);
  flex: none;
  border-radius: 12px;
  border: 1px solid rgba(255, 255, 255, 0.08);
  background: rgba(255, 255, 255, 0.04);
  color: var(--metric-color);
}

.mission-net-icon-wrap {
  color: var(--mission-accent, #00f1dc);
}

.mission-metric-icon {
  width: 62%;
  height: 62%;
  color: inherit;
  filter: drop-shadow(0 0 6px currentColor);
}

.mission-metric-copy {
  display: grid;
  flex: 1 1 auto;
  color: var(--mission-ink, #f5f8ff);
  white-space: nowrap;
  min-width: 0;
}

.mission-metric-copy p {
  margin: 0;
  font-size: clamp(11px, 0.85vw, 15px);
  font-weight: 650;
  letter-spacing: 0.06em;
  text-transform: uppercase;
  color: var(--mission-muted, #9eb5d0);
  line-height: 1.2;
}

.mission-metric-copy strong {
  font-size: clamp(20px, 2vw, 36px);
  font-weight: 760;
  line-height: 1.08;
  font-variant-numeric: tabular-nums;
}

.mission-metric-copy .mission-metric-missing {
  color: var(--mission-muted, #9eb5d0);
  font-size: clamp(11px, 0.82vw, 14px);
  font-weight: 560;
  line-height: 1.5;
}

.mission-gauge {
  width: 34%;
  min-width: 44px;
  max-width: 112px;
  flex: 0 0 auto;
  overflow: visible;
}

.mission-gauge path {
  fill: none;
  stroke-linecap: round;
}

.mission-gauge-track {
  stroke: rgba(255, 255, 255, 0.12);
  stroke-width: 9.5;
}

.mission-gauge-ticks {
  stroke: rgba(255, 255, 255, 0.18);
  stroke-width: 1.5;
  stroke-dasharray: 1 7;
}

.mission-gauge-value {
  stroke: currentColor;
  stroke-width: 9.5;
  stroke-dasharray: 100;
  stroke-dashoffset: var(--gauge-offset);
  filter: drop-shadow(0 0 6px currentColor);
  animation: mission-gauge-intro 460ms ease-out both;
  transition: stroke-dashoffset 450ms ease, stroke 240ms ease;
}

@keyframes mission-gauge-intro {
  from { stroke-dashoffset: 100; }
}

.mission-network {
  display: flex;
  flex-direction: column;
  justify-content: center;
  gap: 0.45em;
  padding-right: 0;
  min-width: 0;
}

.mission-network-top {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 10px;
}

.mission-network-label {
  display: flex;
  align-items: center;
  gap: clamp(8px, 0.8vw, 14px);
  min-width: 0;
}

.mission-net-title {
  margin: 0;
  font-size: clamp(11px, 0.82vw, 14px);
  font-weight: 650;
  letter-spacing: 0.06em;
  text-transform: uppercase;
  color: var(--mission-muted, #9eb5d0);
  line-height: 1.2;
}

.mission-network-rates {
  display: flex;
  flex-wrap: wrap;
  gap: 0 0.85em;
  margin: 2px 0 0;
  font-size: clamp(12px, 0.98vw, 18px);
  font-weight: 680;
  font-variant-numeric: tabular-nums;
}

.mission-network-rates div {
  display: flex;
  align-items: baseline;
  gap: 0.25em;
  white-space: nowrap;
}

.mission-network-rates dd {
  margin: 0;
}

.mission-rate-down dt {
  color: var(--mission-accent, #00f1dc);
  font-weight: 760;
}

.mission-rate-up dt {
  color: var(--mission-secondary, #ff32ad);
  font-weight: 760;
}

.mission-peak-chip {
  padding: 0.16em 0.56em;
  border-radius: 999px;
  border: 1px solid var(--mission-hairline, rgba(255, 255, 255, 0.09));
  background: rgba(255, 255, 255, 0.04);
  font-size: clamp(9.5px, 0.66vw, 11.5px);
  font-weight: 600;
  font-variant-numeric: tabular-nums;
  color: var(--mission-muted, #9eb5d0);
  white-space: nowrap;
}

.mission-chart-shell {
  position: relative;
  width: 100%;
  height: clamp(32px, 3.6vw, 62px);
}

.mission-network-chart {
  display: block;
  width: 100%;
  height: 100%;
  overflow: visible;
}

.mission-chart-midline {
  stroke: rgba(255, 255, 255, 0.08);
  stroke-width: 1;
  stroke-dasharray: 2 3;
  vector-effect: non-scaling-stroke;
}

.mission-network-line {
  fill: none;
  stroke: var(--mission-accent, #00f1dc);
  stroke-width: 2;
  stroke-linejoin: round;
  vector-effect: non-scaling-stroke;
}

.mission-network-line-up {
  fill: none;
  stroke: var(--mission-secondary, #ff32ad);
  stroke-opacity: 0.72;
  stroke-width: 1.5;
  stroke-dasharray: 3 3;
  stroke-linejoin: round;
  vector-effect: non-scaling-stroke;
}

.mission-chart-dot {
  position: absolute;
  width: 7px;
  height: 7px;
  border-radius: 50%;
  background: var(--mission-ok, #7ff5e6);
  box-shadow: 0 0 0 3px var(--mission-glow, rgba(0, 241, 220, 0.28)), 0 0 10px var(--mission-accent, #00f1dc);
  transform: translate(-50%, -50%);
  pointer-events: none;
}

.mission-network-empty {
  margin: 0;
  color: var(--mission-muted, #9eb5d0);
  font-size: clamp(11px, 0.82vw, 14px);
}

@media (max-width: 1020px) {
  .mission-metrics {
    grid-template-columns: repeat(3, minmax(0, 1fr));
    gap: 0.85em 0;
  }
  .mission-network {
    grid-column: 1 / -1;
    flex-direction: row;
    align-items: center;
    gap: 18px;
    padding: 0.75em 0.6em 0;
    border-top: 1px solid var(--mission-hairline, rgba(255, 255, 255, 0.09));
    border-left: 0;
  }
  .mission-chart-shell {
    flex: 1;
    max-width: 48%;
  }
}

@media (max-width: 620px) {
  .mission-metrics {
    grid-template-columns: minmax(0, 1fr);
    gap: 0.7em;
  }
  .mission-metric + .mission-metric {
    padding-top: 0.7em;
    border-top: 1px solid var(--mission-hairline, rgba(255, 255, 255, 0.09));
    border-left: 0;
  }
  .mission-gauge {
    width: 28%;
    max-width: 84px;
  }
  .mission-network {
    flex-direction: column;
    align-items: stretch;
  }
  .mission-chart-shell {
    max-width: none;
  }
}

@media (prefers-reduced-motion: reduce) {
  .mission-gauge-value {
    animation: none;
    transition: none;
  }
}
</style>
