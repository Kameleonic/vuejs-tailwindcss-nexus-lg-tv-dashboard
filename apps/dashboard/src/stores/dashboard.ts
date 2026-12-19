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
  const dataSource = computed<'live' | 'sample'>(() => snapshot.value?.dataMode ?? 'sample')
  let pollTimer: ReturnType<typeof setInterval> | undefined
  let refreshing = false

  function gatewayRepository(): DashboardRepository {
    const auth = useGatewayAuthStore()
    return createGatewayDashboardRepository({
      endpoint: auth.apiUrl('/api/v1/status'),
      headers: auth.authHeaders(),
      onHttpStatus: (status) => auth.reportHttpStatus(status),
      onNetworkError: () => auth.reportNetworkError(),
    })
  }

  async function load(repository?: DashboardRepository) {
    loadStatus.value = 'loading'
    try {
      snapshot.value = await (repository ?? gatewayRepository()).getSnapshot()
      loadStatus.value = 'ready'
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
    try {
      const next = await (repository ?? gatewayRepository()).getSnapshot()
      if (next.dataMode === 'live') {
        snapshot.value = next
        loadStatus.value = 'ready'
      }
    } catch {
      // Keep the last good snapshot; the next tick retries.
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

  return { snapshot, loadStatus, dataSource, load, refreshLive, startPolling, stopPolling }
})
