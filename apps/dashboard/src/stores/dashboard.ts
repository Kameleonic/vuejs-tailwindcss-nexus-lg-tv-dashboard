import { defineStore } from 'pinia'
import { computed, ref } from 'vue'
import {
  gatewayDashboard,
  type DashboardRepository,
  type DashboardSnapshot,
} from '../data/dashboard'

export const useDashboardStore = defineStore('dashboard', () => {
  const snapshot = ref<DashboardSnapshot>()
  const loadStatus = ref<'loading' | 'ready' | 'error'>('loading')
  const dataSource = computed<'live' | 'sample'>(() => snapshot.value?.dataMode ?? 'sample')

  async function load(repository: DashboardRepository = gatewayDashboard) {
    loadStatus.value = 'loading'
    try {
      snapshot.value = await repository.getSnapshot()
      loadStatus.value = 'ready'
    } catch {
      loadStatus.value = 'error'
    }
  }

  return { snapshot, loadStatus, dataSource, load }
})
