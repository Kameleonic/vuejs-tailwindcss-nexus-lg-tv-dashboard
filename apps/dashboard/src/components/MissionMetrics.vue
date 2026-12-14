<script setup lang="ts">
import { computed } from 'vue'

const props = defineProps<{
  cpu: number | null
  memory: number | null
  storage: number | null
  downMbps: number | null
  upMbps: number | null
  history: (number | null)[]
  stale: boolean
}>()

function percentage(value: number | null) {
  return value === null || !Number.isFinite(value) ? null : Math.round(Math.min(100, Math.max(0, value)))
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
])

const networkChart = computed(() => {
  const points = props.history.map((value) => value !== null && Number.isFinite(value) && value >= 0 ? value : null)
  const maximum = points.reduce<number>((max, value) => Math.max(max, value ?? 0), 1)
  const segments: Array<Array<[number, number]>> = []
  for (const [index, value] of points.entries()) {
    if (value === null) continue
    if (index === 0 || points[index - 1] === null) segments.push([])
    const x = points.length === 1 ? 315 : 5 + index * 310 / (points.length - 1)
    segments[segments.length - 1].push([x, 52 - value / maximum * 42])
  }
  return segments.map((segment) => {
    const line = segment.map(([x, y], index) => `${index ? 'L' : 'M'}${x},${y}`).join(' ')
    const [x, y] = segment[segment.length - 1]
    return { line, fill: segment.length > 1 ? `${line} L${x},62 H${segment[0][0]} Z` : '', x, y, single: segment.length === 1 }
  })
})
</script>

<template>
  <section class="mission-metrics" aria-label="Gateway host telemetry">
    <p v-if="stale && (gauges.some(metric => metric.value !== null) || networkChart.length)"
      class="mission-metrics-stale" role="status">Last available readings</p>
    <div v-for="metric in gauges" :key="metric.id" class="mission-metric" :data-metric="metric.id">
      <svg class="mission-metric-icon" viewBox="0 0 44 44" fill="none" stroke="currentColor" stroke-width="1.8"
        stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
        <g v-if="metric.id === 'cpu'">
          <rect x="8" y="8" width="28" height="28" rx="5" />
          <path d="M15 1v7m7-7v7m7-7v7M15 36v7m7-7v7m7-7v7M1 15h7m-7 7h7m-7 7h7m28-14h7m-7 7h7m-7 7h7" />
        </g>
        <g v-else-if="metric.id === 'memory'">
          <rect x="2" y="9" width="40" height="22" rx="3" />
          <path d="M9 31v6m7-6v6m7-6v6m7-6v6m7-6v6M11 15v10m7-10v10m8-10v10m7-10v10" />
        </g>
        <g v-else>
          <ellipse cx="22" cy="10" rx="16" ry="7" />
          <path d="M6 10v24c0 4 7 7 16 7s16-3 16-7V10M6 18c0 4 7 7 16 7s16-3 16-7M6 26c0 4 7 7 16 7s16-3 16-7" />
        </g>
      </svg>
      <div class="mission-metric-copy">
        <p>{{ metric.label }}</p>
        <strong :class="{ 'mission-metric-missing': metric.value === null }">
          {{ metric.value === null ? 'Unavailable' : `${metric.value}%` }}
        </strong>
      </div>
      <svg class="mission-gauge" viewBox="0 0 100 58" aria-hidden="true">
        <path d="M8 48a42 42 0 0 1 84 0" class="mission-gauge-track" />
        <path v-if="metric.value !== null && metric.value > 0" d="M8 48a42 42 0 0 1 84 0" pathLength="100"
          class="mission-gauge-value" :style="{ '--gauge-offset': 100 - metric.value }" />
      </svg>
    </div>
    <div class="mission-network">
      <div class="mission-network-label">
        <svg class="mission-metric-icon" viewBox="0 0 44 44" fill="none" stroke="currentColor" stroke-width="2"
          stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
          <path d="M12 35V8m-8 8 8-8 8 8m12-7v27m-8-8 8 8 8-8" />
        </svg>
        <div>
          <p>Network throughput</p>
          <dl class="mission-network-rates">
            <div><dt><span class="sr-only">Download</span><span aria-hidden="true">↓</span></dt><dd>{{ megabits(downMbps) }}</dd></div>
            <div><dt><span class="sr-only">Upload</span><span aria-hidden="true">↑</span></dt><dd>{{ megabits(upMbps) }}</dd></div>
          </dl>
        </div>
      </div>
      <svg v-if="networkChart.length" class="mission-network-chart" viewBox="0 0 320 64" preserveAspectRatio="none"
        role="img" aria-label="Download throughput history">
        <defs>
          <linearGradient id="mission-download-gradient" x2="0" y2="1" gradientUnits="objectBoundingBox">
            <stop stop-color="#00ffeb" stop-opacity=".44" /><stop offset="1" stop-color="#00ffeb" stop-opacity=".03" />
          </linearGradient>
        </defs>
        <template v-for="(segment, index) in networkChart" :key="index">
          <path v-if="segment.fill" :d="segment.fill" fill="url(#mission-download-gradient)" />
          <path v-if="!segment.single" :d="segment.line" class="mission-network-line" />
          <circle v-if="segment.single || index === networkChart.length - 1" :cx="segment.x" :cy="segment.y" r="3.1" fill="#a2fff5" />
        </template>
      </svg>
      <p v-else class="mission-network-empty">No throughput history</p>
    </div>
  </section>
</template>

<style scoped>
.mission-metrics {
  --metric-cyan: #00f5ef;
  position: relative;
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr)) minmax(0, 1.28fr);
  align-items: stretch;
  gap: 0;
  width: 100%;
  min-height: clamp(124px, 18vh, 200px);
  padding: clamp(14px, 1.45vw, 30px) clamp(13px, 1.3vw, 26px);
  border: 1px solid #62c1ee;
  border-radius: clamp(14px, 1.45vw, 28px);
  background: linear-gradient(165deg, #0c263bf4, #041624f5 60%, #0a2540eb);
  box-shadow: inset 0 0 26px #46b9f023, 0 7px 29px #0713269e;
  color: #f4f8ff;
}
.mission-metrics-stale {
  position: absolute;
  z-index: 1;
  top: -.7em;
  right: 1.7em;
  padding: .2em .75em;
  border: 1px solid #967449;
  border-radius: 20px;
  background: #28212a;
  color: #ffdaaa;
  font-size: .74rem;
}
.mission-metric, .mission-network { padding-inline: clamp(8px, 1.35vw, 27px); }
.mission-metric + .mission-metric, .mission-network { border-left: 1px solid #587397; }
.mission-metric { display: flex; align-items: center; gap: clamp(6px, .8vw, 16px); color: var(--metric-cyan); }
.mission-metric[data-metric='memory'] { color: #ff55cf; }
.mission-metric-icon { width: clamp(23px, 3.4vw, 66px); flex: none; color: inherit; filter: drop-shadow(0 0 7px currentColor); }
.mission-metric-copy { display: grid; flex: 1 1 auto; color: #f5f8ff; white-space: nowrap; }
.mission-metric-copy p, .mission-network-label p { font-size: clamp(14px, 1.43vw, 27px); font-weight: 650; line-height: 1.15; }
.mission-metric-copy strong { font-size: clamp(22px, 2.42vw, 46px); line-height: 1.1; font-variant-numeric: tabular-nums; }
.mission-metric-copy .mission-metric-missing { color: #afc0d5; font-size: clamp(11px, .91vw, 17px); line-height: 1.4; }
.mission-gauge { width: 33%; min-width: 26px; max-width: 120px; flex: 1 1 30%; overflow: visible; }
.mission-gauge path { fill: none; stroke-width: 11; stroke-linecap: round; }
.mission-gauge-track { stroke: #3a4f6a; }
.mission-gauge-value {
  stroke: currentColor;
  stroke-dasharray: 100;
  stroke-dashoffset: var(--gauge-offset);
  filter: drop-shadow(0 0 5px currentColor);
  animation: mission-gauge-intro 460ms ease-out both;
  transition: stroke-dashoffset 450ms ease;
}
@keyframes mission-gauge-intro { from { stroke-dashoffset: 100; } }

.mission-network { display: grid; align-content: center; gap: .35em; padding-right: 0; }
.mission-network-label { display: flex; align-items: flex-start; gap: clamp(7px, .8vw, 16px); }
.mission-network-label .mission-metric-icon { width: clamp(20px, 2.5vw, 48px); color: var(--metric-cyan); }
.mission-network-rates { display: flex; flex-wrap: wrap; gap: 0 .72em; font-size: clamp(11px, 1.2vw, 24px); font-variant-numeric: tabular-nums; }
.mission-network-rates div { display: flex; align-items: baseline; gap: .25em; white-space: nowrap; }
.mission-network-rates dt { color: var(--metric-cyan); font-weight: 700; }
.mission-network-chart { display: block; width: 100%; height: clamp(28px, 4vw, 75px); overflow: visible; }
.mission-network-line { fill: none; stroke: #3dfaf5; stroke-width: 2; stroke-linejoin: round; vector-effect: non-scaling-stroke; }
.mission-network-empty { color: #afc0d5; font-size: clamp(11px, .91vw, 17px); }

@media (max-width: 900px) {
  .mission-metrics { grid-template-columns: repeat(3, minmax(0, 1fr)); gap: .75em 0; }
  .mission-network { grid-column: 1 / -1; grid-template-columns: minmax(0, 1fr) minmax(0, 1fr); align-items: center; padding: .7em .6em 0; border-top: 1px solid #587397; border-left: 0; }
}
@media (max-width: 480px) {
  .mission-metrics { grid-template-columns: minmax(0, 1fr); gap: .65em; }
  .mission-metric + .mission-metric { padding-top: .65em; border-top: 1px solid #587397; border-left: 0; }
  .mission-gauge { width: 29%; flex: 0 0 29%; max-width: 80px; }
  .mission-network { grid-template-columns: minmax(0, 1fr); }
}
@media (prefers-reduced-motion: reduce) {
  .mission-gauge-value { animation: none; transition: none; }
}
</style>
