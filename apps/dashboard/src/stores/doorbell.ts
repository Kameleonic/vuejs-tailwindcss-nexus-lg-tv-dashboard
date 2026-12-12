import { defineStore } from 'pinia'
import { computed, ref } from 'vue'
import { useGatewayAuthStore } from './gatewayAuth'

export type DoorbellState = 'sleeping' | 'waking' | 'live' | 'ringing' | 'offline'

export interface DoorbellSession {
  sessionId: string
  state?: DoorbellState
  streamUrl: string
  protocol: string
  startedAt?: string
  expiresAt: string
  remainingSeconds: number
}

export interface DoorbellStatus {
  model: string
  mode: 'mock' | 'eufy'
  state: DoorbellState
  powerMode: string
  batteryPercent: number | null
  lastEvent: { type: string; reason?: string; at: string } | null
  session: DoorbellSession | null
}

export interface RingBannerState {
  visible: boolean
  message: string
  at: string | null
}

const DEFAULT_MODEL = 'Eufy Video Doorbell C31 (T8223)'
const REQUEST_TIMEOUT_MS = 5000
const RING_BANNER_TTL_MS = 20000

function offlineStatus(): DoorbellStatus {
  return {
    model: DEFAULT_MODEL,
    mode: 'mock',
    state: 'offline',
    powerMode: 'wired_or_battery',
    batteryPercent: null,
    lastEvent: null,
    session: null,
  }
}

async function fetchJsonWithTimeout<T>(
  url: string,
  method: 'GET' | 'POST',
  fetchImpl: typeof fetch,
  headers: Record<string, string> = {},
  timeoutMs = REQUEST_TIMEOUT_MS,
  hooks?: { onHttpStatus?: (status: number) => void; onNetworkError?: () => void },
): Promise<T | null> {
  if (typeof fetchImpl !== 'function') return null
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), timeoutMs)
  try {
    const res = await fetchImpl(url, {
      method,
      headers: { Accept: 'application/json', ...headers },
      signal: controller.signal,
    })
    hooks?.onHttpStatus?.(res.status)
    if (!res.ok) return null
    return (await res.json()) as T
  } catch {
    hooks?.onNetworkError?.()
    return null
  } finally {
    clearTimeout(timer)
  }
}

export const useDoorbellStore = defineStore('doorbell', () => {
  const status = ref<DoorbellStatus>(offlineStatus())
  const busy = ref(false)
  const gatewayReachable = ref(false)
  const remainingSeconds = ref(0)
  const sseConnected = ref(false)
  const ringBanner = ref<RingBannerState>({
    visible: false,
    message: 'Front Door Ringing — Press OK to View Live',
    at: null,
  })

  let countdownTimer: ReturnType<typeof setInterval> | null = null
  let ringBannerTimer: ReturnType<typeof setTimeout> | null = null
  let eventSource: EventSource | null = null

  const isLive = computed(() => status.value.state === 'live')
  const isWaking = computed(() => status.value.state === 'waking')

  function stopCountdown() {
    if (countdownTimer) {
      clearInterval(countdownTimer)
      countdownTimer = null
    }
  }

  function syncCountdown(session: DoorbellSession | null) {
    stopCountdown()
    if (!session || !session.expiresAt) {
      remainingSeconds.value = 0
      return
    }
    const updateRemaining = () => {
      const expiresMs = Date.parse(session.expiresAt)
      if (Number.isNaN(expiresMs)) {
        remainingSeconds.value = Math.max(0, session.remainingSeconds ?? 0)
        return
      }
      const next = Math.max(0, Math.ceil((expiresMs - Date.now()) / 1000))
      remainingSeconds.value = next
      if (next <= 0) {
        stopCountdown()
      }
    }
    updateRemaining()
    countdownTimer = setInterval(updateRemaining, 1000)
  }

  function dismissRingBanner() {
    if (ringBannerTimer) {
      clearTimeout(ringBannerTimer)
      ringBannerTimer = null
    }
    ringBanner.value = { ...ringBanner.value, visible: false }
  }

  function handleRingEvent(payload?: { message?: string; at?: string }) {
    if (ringBannerTimer) clearTimeout(ringBannerTimer)
    ringBanner.value = {
      visible: true,
      message: payload?.message || 'Front Door Ringing — Press OK to View Live',
      at: payload?.at ?? new Date().toISOString(),
    }
    if (status.value.state !== 'live' && status.value.state !== 'waking') {
      status.value = { ...status.value, state: 'ringing' }
    }
    ringBannerTimer = setTimeout(() => {
      ringBanner.value = { ...ringBanner.value, visible: false }
      ringBannerTimer = null
    }, RING_BANNER_TTL_MS)
  }

  async function fetchStatus(fetchImpl: typeof fetch = globalThis.fetch) {
    const auth = useGatewayAuthStore()
    const data = await fetchJsonWithTimeout<DoorbellStatus>(
      auth.apiUrl('/api/v1/doorbell/status'),
      'GET',
      fetchImpl,
      auth.authHeaders(),
      REQUEST_TIMEOUT_MS,
      {
        onHttpStatus: (code) => auth.reportHttpStatus(code),
        onNetworkError: () => auth.reportNetworkError(),
      },
    )
    if (!data) {
      gatewayReachable.value = false
      status.value = offlineStatus()
      syncCountdown(null)
      return status.value
    }
    gatewayReachable.value = true
    status.value = data
    syncCountdown(data.session)
    return data
  }

  async function startLive(fetchImpl: typeof fetch = globalThis.fetch) {
    if (busy.value) return status.value.session
    busy.value = true
    dismissRingBanner()
    const auth = useGatewayAuthStore()
    const previousState = status.value.state
    status.value = { ...status.value, state: 'waking' }
    try {
      const session = await fetchJsonWithTimeout<DoorbellSession>(
        auth.apiUrl('/api/v1/doorbell/stream/start'),
        'POST',
        fetchImpl,
        auth.authHeaders(),
        5000,
      )
      if (!session || !session.sessionId) {
        gatewayReachable.value = false
        status.value = { ...status.value, state: previousState === 'offline' ? 'offline' : 'sleeping', session: null }
        syncCountdown(null)
        return null
      }
      gatewayReachable.value = true
      status.value = {
        ...status.value,
        state: 'live',
        session,
      }
      syncCountdown(session)
      return session
    } finally {
      busy.value = false
    }
  }

  async function stopLive(fetchImpl: typeof fetch = globalThis.fetch) {
    stopCountdown()
    remainingSeconds.value = 0
    const auth = useGatewayAuthStore()
    const res = await fetchJsonWithTimeout<{ stopped: boolean; state: DoorbellState }>(
      auth.apiUrl('/api/v1/doorbell/stream/stop'),
      'POST',
      fetchImpl,
      auth.authHeaders(),
    )
    status.value = {
      ...status.value,
      state: res?.state ?? (gatewayReachable.value ? 'sleeping' : 'offline'),
      session: null,
    }
    return Boolean(res?.stopped)
  }

  async function triggerMockRing(fetchImpl: typeof fetch = globalThis.fetch) {
    const auth = useGatewayAuthStore()
    const res = await fetchJsonWithTimeout<{ message?: string; at?: string }>(
      auth.apiUrl('/api/v1/doorbell/mock/ring'),
      'POST',
      fetchImpl,
      auth.authHeaders(),
    )
    if (!res) return false
    gatewayReachable.value = true
    // If SSE is not attached (e.g. unit test or reconnect), surface the ring immediately.
    if (!sseConnected.value) {
      handleRingEvent(res)
    }
    return true
  }

  function connectEvents() {
    if (eventSource || typeof globalThis.EventSource !== 'function') return
    try {
      const auth = useGatewayAuthStore()
      const source = new globalThis.EventSource(auth.withAuthToken('/api/v1/doorbell/events'))
      eventSource = source
      source.onopen = () => {
        sseConnected.value = true
        gatewayReachable.value = true
        auth.reportHttpStatus(200)
      }
      source.onerror = () => {
        sseConnected.value = false
      }
      source.addEventListener('status', (ev) => {
        try {
          const parsed = JSON.parse((ev as MessageEvent).data) as DoorbellStatus
          status.value = parsed
          gatewayReachable.value = true
          syncCountdown(parsed.session)
        } catch {
          // Ignore malformed event payloads.
        }
      })
      source.addEventListener('ring', (ev) => {
        try {
          handleRingEvent(JSON.parse((ev as MessageEvent).data))
        } catch {
          handleRingEvent()
        }
      })
      source.addEventListener('stream_waking', () => {
        status.value = { ...status.value, state: 'waking' }
      })
      source.addEventListener('stream_live', (ev) => {
        try {
          const session = JSON.parse((ev as MessageEvent).data) as DoorbellSession
          status.value = { ...status.value, state: 'live', session }
          syncCountdown(session)
        } catch {
          // Ignore malformed event payloads.
        }
      })
      source.addEventListener('stream_stopped', () => {
        stopCountdown()
        remainingSeconds.value = 0
        status.value = { ...status.value, state: 'sleeping', session: null }
      })
    } catch {
      sseConnected.value = false
    }
  }

  function disconnectEvents() {
    stopCountdown()
    dismissRingBanner()
    if (eventSource) {
      eventSource.close()
      eventSource = null
    }
    sseConnected.value = false
  }

  return {
    status,
    busy,
    gatewayReachable,
    remainingSeconds,
    sseConnected,
    ringBanner,
    isLive,
    isWaking,
    fetchStatus,
    startLive,
    stopLive,
    triggerMockRing,
    dismissRingBanner,
    handleRingEvent,
    connectEvents,
    disconnectEvents,
  }
})
