import { onBeforeUnmount, onMounted, ref } from 'vue'
import { useGatewayAuthStore } from '../stores/gatewayAuth'

const empty = { cpu: null, memory: null, storage: null, downMbps: null, upMbps: null }
type Metrics = Record<keyof typeof empty, number | null>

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
  const live = ref(false)
  const busy = ref(false)
  const pc = ref(false)
  const swarm = ref('Unknown')
  const status = ref('Connecting…')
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
    const integrations = data?.integrations
    pc.value = integrations?.sunshine?.state === 'available'
    const worker = integrations?.devswarm
    const age = Date.now() - Date.parse(worker?.summary?.checked_at)
    const counts = worker?.summary?.counts
    const valid = [counts?.running, counts?.queued].every(n => Number.isSafeInteger(n) && n >= 0)
    if (worker?.state === 'available' && valid) {
      swarm.value = Math.abs(age) <= 300000
        ? counts.running + ' running · ' + counts.queued + ' queued'
        : 'Stale summary'
    } else {
      swarm.value = worker?.detail === 'Not configured' ? 'Not configured' : 'Unavailable'
    }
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
        lastSample = sample.timestamp
      }
      live.value = true
      status.value = 'Live · ' + new Date(lastSample).toLocaleTimeString('en-GB')
      if (Date.now() - lastServices >= 30000) await services(controller.signal)
      if (controller.signal.aborted) throw Error()
    } catch {
      live.value = pc.value = false
      lastServices = 0
      swarm.value = 'Unavailable'
      history.value = []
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
  return { metrics, live, pc, swarm, history, refresh, busy, status }
}
