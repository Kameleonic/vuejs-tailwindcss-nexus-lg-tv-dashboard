import { defineStore } from 'pinia'
import { ref } from 'vue'
import { sampleDashboard, type DashboardSnapshot } from '../data/dashboard'

export const useDashboardStore = defineStore('dashboard', () => {
  const snapshot = ref<DashboardSnapshot>()
  const loadStatus = ref<'loading' | 'ready' | 'error'>('loading')

  async function load() {
    loadStatus.value = 'loading'
    try {
      snapshot.value = await sampleDashboard.getSnapshot()
      loadStatus.value = 'ready'
    } catch {
      loadStatus.value = 'error'
    }
  }

  return { snapshot, loadStatus, load }
})
