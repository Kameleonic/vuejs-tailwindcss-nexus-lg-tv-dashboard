import { defineStore } from 'pinia'
import { computed, ref } from 'vue'
import {
  createGatewayDashboardRepository,
  type DashboardRepository,
  type DashboardSnapshot,
} from '../data/dashboard'
import { useGatewayAuthStore } from './gatewayAuth'

export const useDashboardStore = defineStore('dashboard', () => {
  const snapshot = ref<DashboardSnapshot>()
  const loadStatus = ref<'loading' | 'ready' | 'error'>('loading')
  const dataSource = computed<'live' | 'sample'>(() => snapshot.value?.dataMode ?? 'sample')

  async function load(repository?: DashboardRepository) {
    loadStatus.value = 'loading'
    try {
      const repo =
        repository ??
        (() => {
          const auth = useGatewayAuthStore()
          return createGatewayDashboardRepository({
            endpoint: auth.apiUrl('/api/v1/status'),
            headers: auth.authHeaders(),
            onHttpStatus: (status) => auth.reportHttpStatus(status),
            onNetworkError: () => auth.reportNetworkError(),
          })
        })()
      snapshot.value = await repo.getSnapshot()
      loadStatus.value = 'ready'
    } catch {
      loadStatus.value = 'error'
    }
  }

  return { snapshot, loadStatus, dataSource, load }
})
