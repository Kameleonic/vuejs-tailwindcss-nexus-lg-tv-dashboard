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
  /** True while `items` is the last real list rather than a current one. */
  const stale = ref(false)

  async function load(repository?: LibraryRepository) {
    const auth = useGatewayAuthStore()
    let denied = false
    loadStatus.value = 'loading'
    try {
      const repo =
        repository ??
        (() => {
          return createGatewayLibraryRepository({
            endpoint: auth.apiUrl('/api/v1/library'),
            headers: auth.authHeaders(),
            resolveStreamUrl: (url) => auth.withAuthToken(url),
            onHttpStatus: (status) => {
              denied = status === 401
              auth.reportHttpStatus(status)
            },
            onNetworkError: () => auth.reportNetworkError(),
          })
        })()
      if (repo.getCatalog) {
        const catalog = await repo.getCatalog()
        const hadLive = dataSource.value === 'live'
        // Sample titles are a demo for a TV that was never connected, never a stand-in for a real library.
        if (catalog.dataMode === 'sample' && (auth.isPaired || (hadLive && !denied))) {
          if (!hadLive || denied || catalog.empty) items.value = []
          dataSource.value = 'live'
          stale.value = !catalog.empty && items.value.length > 0
          loadStatus.value = catalog.empty || stale.value ? 'ready' : 'error'
          return
        }
        stale.value = false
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

  return { items, loadStatus, dataSource, stale, load }
})
