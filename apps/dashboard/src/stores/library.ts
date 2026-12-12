import { defineStore } from 'pinia'
import { ref } from 'vue'
import {
  gatewayLibrary,
  type LibraryItem,
  type LibraryRepository,
} from '../data/library'

export const useLibraryStore = defineStore('library', () => {
  const items = ref<readonly LibraryItem[]>([])
  const loadStatus = ref<'loading' | 'ready' | 'error'>('loading')
  const dataSource = ref<'live' | 'sample'>('sample')

  async function load(repository: LibraryRepository = gatewayLibrary) {
    loadStatus.value = 'loading'
    try {
      if (repository.getCatalog) {
        const catalog = await repository.getCatalog()
        items.value = catalog.items
        dataSource.value = catalog.dataMode
      } else {
        items.value = await repository.getItems()
        dataSource.value = 'sample'
      }
      loadStatus.value = 'ready'
    } catch {
      loadStatus.value = 'error'
    }
  }

  return { items, loadStatus, dataSource, load }
})
