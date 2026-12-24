import { onBeforeUnmount, onMounted, ref } from 'vue'
import { useGatewayAuthStore } from '../stores/gatewayAuth'
import type { ServiceState } from '../data/dashboard'
import { doorbellSetup, doorbellSummary } from '../data/doorbellText'

const empty = { cpu: null, memory: null, storage: null, downMbps: null, upMbps: null }
type Metrics = Record<keyof typeof empty, number | null>

export interface EcosystemNodeStatus {
  state: ServiceState
  detail: string
}

export interface DevSwarmStatus extends EcosystemNodeStatus {
  emergencyStop: boolean
  stale: boolean
  counts: {
    running: number
    queued: number
    needsReview: number
    blocked: number
    doneToday: number
  } | null
}

export interface DecisionEvent {
  id: string
  label: string
  source: string
  tone: 'active' | 'review' | 'alert' | 'idle'
}

export interface EcosystemSnapshot {
  mode: 'live' | 'mock'
  nas: EcosystemNodeStatus
  sunshine: EcosystemNodeStatus
  devswarm: DevSwarmStatus
  doorbell: EcosystemNodeStatus & { ringing: boolean }
  iot: EcosystemNodeStatus
  decisions: DecisionEvent[]
  swarmText: string
}

function toServiceState(value: unknown): ServiceState {
  return value === 'available' || value === 'offline' || value === 'unknown' ? value : 'unknown'
}

function toNonNegInt(value: unknown, fallback = 0): number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0 ? value : fallback
}

function decisionTone(status: string): DecisionEvent['tone'] {
  const normalized = status.toLowerCase()
  if (normalized.includes('block') || normalized.includes('fail') || normalized.includes('error') || normalized.includes('ring')) return 'alert'
  if (normalized.includes('review') || normalized.includes('queue') || normalized.includes('wait')) return 'review'
  if (normalized.includes('run') || normalized.includes('done') || normalized.includes('ready') || normalized.includes('play')) return 'active'
  return 'idle'
}

export function defaultEcosystem(): EcosystemSnapshot {
  return {
    mode: 'mock',
    nas: { state: 'unknown', detail: 'Unavailable' },
    sunshine: { state: 'unknown', detail: 'Unavailable' },
    devswarm: { state: 'unknown', detail: 'Unavailable', emergencyStop: false, stale: false, counts: null },
    doorbell: { state: 'unknown', detail: 'Standby', ringing: false },
    iot: { state: 'unknown', detail: 'Not configured' },
    decisions: [],
    swarmText: 'Unavailable',
  }
}

export function parseEcosystemStatus(payload: unknown, now = Date.now()): EcosystemSnapshot {
  const base = defaultEcosystem()
  if (!payload || typeof payload !== 'object') return base
  const data = payload as Record<string, unknown>
  const integrations = (data.integrations && typeof data.integrations === 'object' ? data.integrations : {}) as Record<string, any>
  const services = Array.isArray(data.services) ? (data.services as Array<Record<string, unknown>>) : []
  const findService = (id: string) => services.find((s) => s?.id === id)

  const nasRaw = integrations.nas ?? findService('nas')
  const nas: EcosystemNodeStatus = {
    state: toServiceState(nasRaw?.state),
    detail: typeof nasRaw?.detail === 'string' && nasRaw.detail ? nasRaw.detail : 'Unavailable',
  }

  const sunshineRaw = integrations.sunshine ?? findService('sunshine')
  const sunshine: EcosystemNodeStatus = {
    state: toServiceState(sunshineRaw?.state),
    detail: typeof sunshineRaw?.detail === 'string' && sunshineRaw.detail ? sunshineRaw.detail : 'Unavailable',
  }

  const iotRaw = integrations.homeAssistant ?? findService('home-assistant')
  const iot: EcosystemNodeStatus = {
    state: toServiceState(iotRaw?.state),
    detail: typeof iotRaw?.detail === 'string' && iotRaw.detail ? iotRaw.detail : 'Not configured',
  }

  const doorbellRaw = integrations.doorbell
  const doorbellStateRaw = typeof doorbellRaw?.state === 'string' ? doorbellRaw.state : ''
  const doorbellSetupState = doorbellSetup(doorbellRaw ?? { mode: 'unset' }, true, true)
  const doorbellReady = ['ready', 'demo'].includes(doorbellSetupState)
  const doorbellRinging = doorbellReady && doorbellStateRaw === 'ringing'
  const doorbellNow = doorbellRinging
    ? 'Ring detected'
    : doorbellStateRaw === 'live'
      ? 'Live feed'
      : doorbellRaw?.lastEvent?.type
        ? `Last: ${String(doorbellRaw.lastEvent.type).replace(/_/g, ' ')}`
        : 'Standby'
  const doorbell: EcosystemSnapshot['doorbell'] = {
    state: doorbellRaw && doorbellReady ? (doorbellStateRaw === 'offline' ? 'offline' : 'available') : 'unknown',
    detail: doorbellRaw ? doorbellSummary(doorbellSetupState, doorbellNow) : 'Standby',
    ringing: doorbellRinging,
  }

  const worker = integrations.devswarm ?? findService('devswarm')
  const countsRaw = worker?.summary?.counts
  const checkedAt = Date.parse(worker?.summary?.checked_at)
  const age = Number.isFinite(checkedAt) ? Math.abs(now - checkedAt) : Infinity
  const validCounts = [countsRaw?.running, countsRaw?.queued].every((n) => Number.isSafeInteger(n) && n >= 0)
  const swarmStale = worker?.state === 'available' && validCounts && age > 300_000
  const counts = worker?.state === 'available' && validCounts
    ? {
        running: toNonNegInt(countsRaw.running),
        queued: toNonNegInt(countsRaw.queued),
        needsReview: toNonNegInt(countsRaw.needs_review),
        blocked: toNonNegInt(countsRaw.blocked),
        doneToday: toNonNegInt(countsRaw.done_today),
      }
    : null

  let swarmText = worker?.detail === 'Not configured' ? 'Not configured' : 'Unavailable'
  if (counts) {
    swarmText = swarmStale ? 'Stale summary' : `${counts.running} running · ${counts.queued} queued`
  }

  const devswarm: DevSwarmStatus = {
    state: toServiceState(worker?.state),
    detail: typeof worker?.detail === 'string' && worker.detail ? worker.detail : swarmText,
    emergencyStop: Boolean(worker?.summary?.emergency_stop),
    stale: swarmStale,
    counts,
  }

  const rawActivity = Array.isArray(data.recentActivity) ? data.recentActivity : []
  const decisions: DecisionEvent[] = rawActivity
    .slice(0, 4)
    .filter((item): item is Record<string, unknown> => Boolean(item && typeof item === 'object'))
    .map((item, idx) => {
      const label = typeof item.label === 'string' && item.label.trim() ? item.label.trim() : 'Ecosystem event'
      const source = typeof item.source === 'string' && item.source.trim() ? item.source.trim() : 'gateway'
      return {
        id: typeof item.id === 'string' && item.id ? item.id : `event-${idx}`,
        label,
        source,
        tone: decisionTone(label),
      }
    })

  return {
    mode: data.mode === 'live' ? 'live' : 'mock',
    nas,
    sunshine,
    devswarm,
    doorbell,
    iot,
    decisions,
    swarmText,
  }
}

export function parseMetrics(payload: unknown, now = Date.now()) {
  const raw = payload as Metrics & { checkedAt: string }
  if (typeof raw?.checkedAt !== 'string') return null
  const timestamp = Date.parse(raw.checkedAt)
  if (!Number.isFinite(timestamp) || Math.abs(now - timestamp) > 60000) return null
  const metrics: Metrics = { ...empty }
  for (const key of Object.keys(empty) as (keyof Metrics)[]) {
    const value = raw[key]
    if (value === null) continue
    if (!Number.isFinite(value) || value < 0 || (!key.endsWith('Mbps') && value > 100)) return null
    metrics[key] = value
  }
  return { metrics, timestamp }
}

export function useMission() {
  const auth = useGatewayAuthStore()
  const metrics = ref<Metrics>({ ...empty })
  const history = ref<(number | null)[]>([])
  const upHistory = ref<(number | null)[]>([])
  const live = ref(false)
  const busy = ref(false)
  const pc = ref(false)
  const swarm = ref('Unknown')
  const ecosystem = ref<EcosystemSnapshot>(defaultEcosystem())
  const status = ref('Connecting…')
  const lastSampleAt = ref<number | null>(null)
  let timer: ReturnType<typeof setTimeout>
  let request: AbortController | null = null
  let lastSample = 0
  let lastServices = 0
  let disposed = false

  async function get(path: string, signal: AbortSignal) {
    const response = await fetch(auth.apiUrl('/api/v1/' + path), {
      signal, headers: auth.authHeaders(), cache: 'no-store',
    })
    if (response.status === 401) auth.reportHttpStatus(401)
    if (!response.ok) throw Error()
    return response.json()
  }

  async function services(signal: AbortSignal) {
    const data = await get('status', signal).catch(() => null)
    if (signal.aborted) return
    const parsed = parseEcosystemStatus(data)
    ecosystem.value = parsed
    pc.value = parsed.sunshine.state === 'available'
    swarm.value = parsed.swarmText
    lastServices = Date.now()
  }

  async function refresh() {
    if (busy.value || document.hidden || disposed) return
    clearTimeout(timer)
    busy.value = true
    const controller = new AbortController()
    request = controller
    const timeout = setTimeout(() => controller.abort(), 6500)
    try {
      const sample = parseMetrics(await get('mission', controller.signal))
      if (!sample || controller.signal.aborted) throw Error()
      metrics.value = sample.metrics
      if (lastSample !== sample.timestamp) {
        history.value = [...history.value, sample.metrics.downMbps].slice(-60)
        upHistory.value = [...upHistory.value, sample.metrics.upMbps].slice(-60)
        lastSample = sample.timestamp
        lastSampleAt.value = sample.timestamp
      }
      live.value = true
      status.value = 'Live · ' + new Date(lastSample).toLocaleTimeString('en-GB')
      if (Date.now() - lastServices >= 30000) await services(controller.signal)
      if (controller.signal.aborted) throw Error()
    } catch {
      live.value = pc.value = false
      lastServices = 0
      swarm.value = 'Unavailable'
      ecosystem.value = defaultEcosystem()
      status.value = lastSample ? 'Stale · ' + new Date(lastSample).toLocaleTimeString('en-GB') : 'Unavailable'
    } finally {
      clearTimeout(timeout)
      request = null
      busy.value = false
      if (!disposed && !document.hidden) timer = setTimeout(refresh, 5000)
    }
  }

  function visibility() {
    clearTimeout(timer)
    if (document.hidden) {
      request?.abort()
      live.value = pc.value = false
      status.value = 'Reconnecting…'
      lastServices = 0
    } else void refresh()
  }
  onMounted(() => {
    document.addEventListener('visibilitychange', visibility)
    void refresh()
  })
  onBeforeUnmount(() => {
    disposed = true
    clearTimeout(timer)
    request?.abort()
    document.removeEventListener('visibilitychange', visibility)
  })
  return { metrics, live, pc, swarm, ecosystem, history, upHistory, lastSampleAt, refresh, busy, status }
}
