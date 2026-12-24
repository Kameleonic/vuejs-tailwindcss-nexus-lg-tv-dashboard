import { defineStore } from 'pinia'
import { computed, ref } from 'vue'
import { doorbellSetup, isDoorbellProblem, ringAlertText } from '../data/doorbellText'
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
  /** 'unknown' is this app's own value for when the gateway has not answered. */
  mode: 'mock' | 'eufy' | 'bridge' | 'unset' | 'invalid' | 'unknown'
  /** false when the chosen mode is missing a setting on the PC. */
  configured?: boolean
  /** Whether rings reach Nexus; null or absent when this mode does not report rings. */
  ringAlerts?: 'ready' | 'connecting' | 'not_receiving' | 'not_signed_in' | 'device_missing' | null
  state: DoorbellState
  powerMode: string
  batteryPercent: number | null
  batteryCharging?: boolean | null
  batteryUpdatedAt?: string | null
  lastEvent: { type: string; reason?: string; at: string } | null
  session: DoorbellSession | null
}

export type HistoryRange = 'today' | '7d' | '30d'

export interface DoorbellHistoryEvent {
  id: string
  type: string
  at: string
  reason?: string
  sessionId?: string
  message?: string
}

export interface DoorbellHistory {
  range: HistoryRange
  since: string
  total: number
  events: DoorbellHistoryEvent[]
}

export interface RingBannerState {
  visible: boolean
  message: string
  at: string | null
}

const DEFAULT_MODEL = 'Eufy Video Doorbell C31 (T8223)'
const REQUEST_TIMEOUT_MS = 5000
// The gateway allows 3 s to reach the Eufy service and 15 s for the doorbell to answer.
const START_TIMEOUT_MS = 20000
const RING_MESSAGE = "Someone's at the front door."
const RING_BANNER_TTL_MS = 20000

function offlineStatus(): DoorbellStatus {
  return {
    model: DEFAULT_MODEL,
    mode: 'unknown',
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
  hooks?: {
    onHttpStatus?: (status: number) => void
    onNetworkError?: () => void
    onErrorCode?: (code: string) => void
  },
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
    if (!res.ok) {
      if (hooks?.onErrorCode) {
        const body = (await res.json().catch(() => null)) as { error?: { code?: unknown } } | null
        hooks.onErrorCode(typeof body?.error?.code === 'string' ? body.error.code : `http_${res.status}`)
      }
      return null
    }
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
  const statusChecked = ref(false)
  /** Why the last live view failed, or '' when it did not. */
  const problem = ref('')
  /** The gateway answered, but does not know this TV. */
  const refused = ref(false)
  // Names this screen's own video feed, so the gateway can tell it from another screen's.
  const viewer = Math.random().toString(36).slice(2, 12)
  // A session this screen could not show. It may go on elsewhere, but must not reopen here by itself.
  let givenUpSession = ''
  const remainingSeconds = ref(0)
  const sseConnected = ref(false)
  const historyRange = ref<HistoryRange>('today')
  const history = ref<DoorbellHistoryEvent[]>([])
  const historyTotal = ref(0)
  const historyLoading = ref(false)
  let historyTimer: ReturnType<typeof setTimeout> | null = null

  async function loadHistory(range: HistoryRange = historyRange.value, fetchImpl: typeof fetch = globalThis.fetch) {
    historyRange.value = range
    const auth = useGatewayAuthStore()
    historyLoading.value = true
    try {
      const data = await fetchJsonWithTimeout<DoorbellHistory>(
        auth.apiUrl(`/api/v1/doorbell/history?range=${range}&limit=200`),
        'GET',
        fetchImpl,
        auth.authHeaders(),
      )
      // Ignore a response that arrives after the user has picked a different range.
      if (data && historyRange.value === range) {
        history.value = data.events
        historyTotal.value = data.total
      }
    } finally {
      historyLoading.value = false
    }
  }

  // Live events arrive in bursts (a ring can stream several stages at once); refresh once.
  function scheduleHistoryRefresh() {
    if (historyTimer) clearTimeout(historyTimer)
    historyTimer = setTimeout(() => {
      historyTimer = null
      void loadHistory()
    }, 300)
  }
  const ringBanner = ref<RingBannerState>({
    visible: false,
    message: RING_MESSAGE,
    at: null,
  })

  let countdownTimer: ReturnType<typeof setInterval> | null = null
  let ringBannerTimer: ReturnType<typeof setTimeout> | null = null
  let eventSource: EventSource | null = null

  const isLive = computed(() => status.value.state === 'live')
  /** In eufy mode rings arrive, but live video cannot start yet, so offering it would be a dead end. */
  const ringsOnly = computed(() => status.value.mode === 'eufy')
  const canView = computed(() => ['ready', 'demo'].includes(setup.value) && !ringsOnly.value)
  const ringNotice = computed(() => gatewayReachable.value ? ringAlertText(status.value.ringAlerts) : '')
  const isWaking = computed(() => status.value.state === 'waking')
  const setup = computed(() => refused.value || useGatewayAuthStore().authState === 'revoked' ? 'unpaired' as const : doorbellSetup(status.value, gatewayReachable.value, statusChecked.value))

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

  function acceptStatus(next: DoorbellStatus) {
    status.value = next.session && next.session.sessionId === givenUpSession
      ? { ...next, state: 'sleeping', session: null }
      : next
    statusChecked.value = true
    gatewayReachable.value = true
    refused.value = false
    if (problem.value === 'gateway_unreachable') problem.value = ''
    syncCountdown(status.value.session)
  }

  function clearProblem() {
    problem.value = ''
  }

  // The gateway stops ringing by itself after 20 s; do the same here in case that news is missed.
  function hideRingBanner() {
    ringBanner.value = { ...ringBanner.value, visible: false }
    if (status.value.state === 'ringing') status.value = { ...status.value, state: 'sleeping' }
  }

  function dismissRingBanner() {
    if (ringBannerTimer) {
      clearTimeout(ringBannerTimer)
      ringBannerTimer = null
    }
    hideRingBanner()
  }

  function handleRingEvent(payload?: { at?: string }) {
    if (ringBannerTimer) clearTimeout(ringBannerTimer)
    ringBanner.value = {
      visible: true,
      message: RING_MESSAGE,
      at: payload?.at ?? new Date().toISOString(),
    }
    if (status.value.state !== 'live' && status.value.state !== 'waking') {
      status.value = { ...status.value, state: 'ringing' }
    }
    ringBannerTimer = setTimeout(() => {
      hideRingBanner()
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
        onHttpStatus: (code) => { auth.reportHttpStatus(code); refused.value = code === 401 },
        onNetworkError: () => { auth.reportNetworkError(); refused.value = false },
      },
    )
    statusChecked.value = true
    if (!data) {
      gatewayReachable.value = false
      status.value = offlineStatus()
      syncCountdown(null)
      return status.value
    }
    acceptStatus(data)
    return status.value
  }

  // A SSE error has no HTTP status; probe a token-gated route so a real 401 marks
  // the pairing revoked while an ordinary network drop only marks it offline.
  function classifyAuthStatus(fetchImpl: typeof fetch = globalThis.fetch) {
    const auth = useGatewayAuthStore()
    void fetchJsonWithTimeout<Record<string, unknown>>(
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
  }

  async function startLive(fetchImpl: typeof fetch = globalThis.fetch) {
    if (busy.value) return status.value.session
    busy.value = true
    dismissRingBanner()
    const auth = useGatewayAuthStore()
    const previousState = status.value.state
    let failure = 'gateway_unreachable'
    problem.value = ''
    givenUpSession = ''
    status.value = { ...status.value, state: 'waking' }
    try {
      const session = await fetchJsonWithTimeout<DoorbellSession>(
        auth.apiUrl('/api/v1/doorbell/stream/start'),
        'POST',
        fetchImpl,
        auth.authHeaders(),
        START_TIMEOUT_MS,
        {
          onHttpStatus: (code) => auth.reportHttpStatus(code),
          onNetworkError: () => auth.reportNetworkError(),
          onErrorCode: (code) => { failure = code },
        },
      )
      if (!session || !session.sessionId) {
        // An answer without a session means the start was cancelled, which is not a failure.
        if (!session) problem.value = failure
        gatewayReachable.value = Boolean(session) || failure !== 'gateway_unreachable'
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
      REQUEST_TIMEOUT_MS,
      {
        onHttpStatus: (code) => auth.reportHttpStatus(code),
        onNetworkError: () => auth.reportNetworkError(),
      },
    )
    status.value = {
      ...status.value,
      state: res?.state ?? (gatewayReachable.value ? 'sleeping' : 'offline'),
      session: null,
    }
    return Boolean(res?.stopped)
  }

  /** Ends a live view that this TV can see has failed, and says why. */
  async function failLive(reason: string, fetchImpl: typeof fetch = globalThis.fetch) {
    const session = status.value.session
    // The gateway has already refused this feed, and ends the session itself if nobody is watching.
    const settledByGateway = reason === 'feed_unreachable' || reason === 'unauthorized' || reason.startsWith('feed_http_')
    problem.value = reason === 'feed_unreachable' ? 'camera_busy' : reason
    givenUpSession = session?.sessionId ?? ''
    syncCountdown(null)
    status.value = { ...status.value, state: 'sleeping', session: null }
    if (settledByGateway || !session) return
    // Never a plain stop: another screen may be showing the same session perfectly well.
    const auth = useGatewayAuthStore()
    await fetchJsonWithTimeout(auth.apiUrl(`/api/v1/doorbell/stream/stop?failedViewer=${viewer}&session=${session.sessionId}`), 'POST', fetchImpl, auth.authHeaders())
  }

  async function triggerMockRing(fetchImpl: typeof fetch = globalThis.fetch) {
    const auth = useGatewayAuthStore()
    const res = await fetchJsonWithTimeout<{ at?: string }>(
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
        refused.value = false
        auth.reportHttpStatus(200)
      }
      source.onerror = () => {
        sseConnected.value = false
        classifyAuthStatus()
      }
      source.addEventListener('status', (ev) => {
        try {
          acceptStatus(JSON.parse((ev as MessageEvent).data) as DoorbellStatus)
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
          if (session.sessionId === givenUpSession) return
          problem.value = ''
          status.value = { ...status.value, state: 'live', session }
          syncCountdown(session)
        } catch {
          // Ignore malformed event payloads.
        }
      })
      source.addEventListener('stream_stopped', (ev) => {
        let stopped: { reason?: unknown; state?: DoorbellState } = {}
        try {
          stopped = JSON.parse((ev as MessageEvent).data) ?? {}
        } catch {
          // Still stopped, just without a reason.
        }
        // This screen's own reason says more than the gateway's note that a screen failed.
        if (isDoorbellProblem(stopped.reason) && !(stopped.reason === 'viewer_failed' && problem.value)) problem.value = stopped.reason
        stopCountdown()
        remainingSeconds.value = 0
        status.value = { ...status.value, state: stopped.state ?? 'sleeping', session: null }
      })
      for (const name of ['ring', 'motion', 'stream_waking', 'stream_live', 'stream_stopped']) {
        source.addEventListener(name, scheduleHistoryRefresh)
      }
    } catch {
      sseConnected.value = false
    }
  }

  function disconnectEvents() {
    stopCountdown()
    if (historyTimer) {
      clearTimeout(historyTimer)
      historyTimer = null
    }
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
    setup,
    problem,
    viewer,
    ringsOnly,
    canView,
    ringNotice,
    clearProblem,
    remainingSeconds,
    sseConnected,
    ringBanner,
    isLive,
    isWaking,
    history,
    historyRange,
    historyTotal,
    historyLoading,
    loadHistory,
    fetchStatus,
    startLive,
    stopLive,
    failLive,
    triggerMockRing,
    dismissRingBanner,
    handleRingEvent,
    connectEvents,
    disconnectEvents,
    classifyAuthStatus,
  }
})
