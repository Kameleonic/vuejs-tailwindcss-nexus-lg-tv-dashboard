import { defineStore } from 'pinia'
import { ref } from 'vue'
import { sampleLibrary, type LibraryItem } from '../data/library'

export const useLibraryStore = defineStore('library', () => {
  const items = ref<readonly LibraryItem[]>([])
  const loadStatus = ref<'loading' | 'ready' | 'error'>('loading')

  async function load() {
    loadStatus.value = 'loading'
    try {
      items.value = await sampleLibrary.getItems()
      loadStatus.value = 'ready'
    } catch {
      loadStatus.value = 'error'
    }
  }

  return { items, loadStatus, load }
})
