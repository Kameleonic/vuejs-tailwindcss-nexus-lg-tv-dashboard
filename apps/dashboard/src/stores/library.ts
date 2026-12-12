import { defineStore } from 'pinia'
import { ref } from 'vue'
import {
  createGatewayLibraryRepository,
  type LibraryItem,
  type LibraryRepository,
} from '../data/library'
import { useGatewayAuthStore } from './gatewayAuth'

export const useLibraryStore = defineStore('library', () => {
  const items = ref<readonly LibraryItem[]>([])
  const loadStatus = ref<'loading' | 'ready' | 'error'>('loading')
  const dataSource = ref<'live' | 'sample'>('sample')

  async function load(repository?: LibraryRepository) {
    loadStatus.value = 'loading'
    try {
      const repo =
        repository ??
        (() => {
          const auth = useGatewayAuthStore()
          return createGatewayLibraryRepository({
            endpoint: auth.apiUrl('/api/v1/library'),
            headers: auth.authHeaders(),
            resolveStreamUrl: (url) => auth.withAuthToken(url),
            onHttpStatus: (status) => auth.reportHttpStatus(status),
            onNetworkError: () => auth.reportNetworkError(),
          })
        })()
      if (repo.getCatalog) {
        const catalog = await repo.getCatalog()
        items.value = catalog.items
        dataSource.value = catalog.dataMode
      } else {
        items.value = await repo.getItems()
        dataSource.value = 'sample'
      }
      loadStatus.value = 'ready'
    } catch {
      loadStatus.value = 'error'
    }
  }

  return { items, loadStatus, dataSource, load }
})
