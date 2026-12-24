import { defineStore } from 'pinia'
import { computed, ref } from 'vue'
import {
  createGatewayDashboardRepository,
  type DashboardRepository,
  type DashboardSnapshot,
} from '../data/dashboard'
import { useGatewayAuthStore } from './gatewayAuth'

/** Refresh cadence for live status while the dashboard is visible. */
export const STATUS_POLL_INTERVAL_MS = 30_000

export const useDashboardStore = defineStore('dashboard', () => {
  const snapshot = ref<DashboardSnapshot>()
  const loadStatus = ref<'loading' | 'ready' | 'error'>('loading')
  /** 'none' means there is nothing true to show: this TV is paired but has had no answer yet. */
  const dataSource = computed<'live' | 'sample' | 'none'>(() => snapshot.value?.dataMode
    ?? (useGatewayAuthStore().isPaired ? 'none' : 'sample'))
  /** True while `snapshot` is the last real answer rather than a current one. */
  const stale = ref(false)
  let pollTimer: ReturnType<typeof setInterval> | undefined
  let refreshing = false
  let lastHttpStatus = 0

  function gatewayRepository(): DashboardRepository {
    const auth = useGatewayAuthStore()
    return createGatewayDashboardRepository({
      endpoint: auth.apiUrl('/api/v1/status'),
      headers: auth.authHeaders(),
      onHttpStatus: (status) => {
        lastHttpStatus = status
        auth.reportHttpStatus(status)
      },
      onNetworkError: () => auth.reportNetworkError(),
    })
  }

  /**
   * The repository answers with sample data when the gateway fails. Samples are a demo for a TV
   * that was never connected; they must not stand in for this household's data in an outage.
   */
  function apply(next: DashboardSnapshot) {
    const hadLive = snapshot.value?.dataMode === 'live'
    const denied = lastHttpStatus === 401
    const { isPaired } = useGatewayAuthStore()
    if (next.dataMode === 'live' || (!isPaired && (!hadLive || denied))) {
      snapshot.value = next
      stale.value = false
      loadStatus.value = 'ready'
      return
    }
    if (!hadLive || denied) snapshot.value = undefined
    stale.value = Boolean(snapshot.value)
    loadStatus.value = snapshot.value ? 'ready' : 'error'
  }

  async function load(repository?: DashboardRepository) {
    loadStatus.value = 'loading'
    lastHttpStatus = 0
    try {
      apply(await (repository ?? gatewayRepository()).getSnapshot())
    } catch {
      loadStatus.value = 'error'
    }
  }

  /**
   * Quiet refresh for an already-live dashboard. It never shows the loading
   * state, and a failed or sample-only response keeps the last live snapshot,
   * because the repository falls back to sample data on any transient error.
   */
  async function refreshLive(repository?: DashboardRepository) {
    if (refreshing) return
    refreshing = true
    lastHttpStatus = 0
    try {
      apply(await (repository ?? gatewayRepository()).getSnapshot())
    } catch {
      // Keep the last good snapshot; the next tick retries.
      stale.value = true
    } finally {
      refreshing = false
    }
  }

  /** Polls live status while the page is visible and the gateway is live. */
  function startPolling(intervalMs = STATUS_POLL_INTERVAL_MS) {
    stopPolling()
    pollTimer = setInterval(() => {
      if (globalThis.document?.hidden) return
      if (dataSource.value !== 'live') return
      void refreshLive()
    }, intervalMs)
  }

  function stopPolling() {
    if (pollTimer !== undefined) {
      clearInterval(pollTimer)
      pollTimer = undefined
    }
  }

  return { snapshot, loadStatus, dataSource, stale, load, refreshLive, startPolling, stopPolling }
})
