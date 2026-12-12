<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref } from 'vue'
import { libraryNotice, liveLibraryNotice, mediaTypeLabels, type LibraryItem } from '../data/library'
import { useLibraryStore } from '../stores/library'

const library = useLibraryStore()
const root = ref<HTMLElement>()
const selectedId = ref<string>()
const detailsOpen = ref(false)
const playingItem = ref<LibraryItem | null>(null)
const closePlayerBtn = ref<HTMLButtonElement>()

const selected = computed<LibraryItem | undefined>(
  () => library.items.find((item) => item.id === selectedId.value) ?? library.items[0],
)

// Focusing an item previews it; the list keeps focus so arrow keys keep browsing.
function preview(item: LibraryItem) {
  selectedId.value = item.id
  detailsOpen.value = false
}

// Enter or click on an item opens the extra details for that item.
function openDetails(item: LibraryItem) {
  selectedId.value = item.id
  detailsOpen.value = true
}

function toggleDetails() {
  detailsOpen.value = !detailsOpen.value
}

async function startPlayback(item: LibraryItem) {
  if (!item.streamUrl) return
  playingItem.value = item
  await nextTick()
  closePlayerBtn.value?.focus()
}

function closePlayback() {
  playingItem.value = null
}

function onOverlayKey(event: KeyboardEvent) {
  if (!playingItem.value) return
  if (['Escape', 'Backspace', 'BrowserBack', 'GoBack'].includes(event.key) || event.keyCode === 461) {
    event.preventDefault()
    event.stopPropagation()
    closePlayback()
  }
}

onMounted(async () => {
  window.addEventListener('keydown', onOverlayKey, true)
  await library.load()
  await nextTick()
  root.value?.querySelector<HTMLElement>('[aria-current="true"]')?.focus()
})

onBeforeUnmount(() => {
  window.removeEventListener('keydown', onOverlayKey, true)
})
</script>

<template>
  <main ref="root" class="dashboard" aria-labelledby="library-title">
    <header class="dashboard-header">
      <h1 id="library-title">Library</h1>
      <span class="simulator-label" :data-mode="library.dataSource">
        {{ library.dataSource === 'live' ? 'LIVE · LOCAL MEDIA' : 'SAMPLE DATA · FICTIONAL' }}
      </span>
    </header>

    <p v-if="!selected" :role="library.loadStatus === 'error' ? 'alert' : 'status'">
      {{ library.loadStatus === 'error' ? 'Library is unavailable.' : 'Loading library…' }}
    </p>

    <template v-else>
      <div class="library-grid">
        <section aria-labelledby="library-list-title">
          <h2 id="library-list-title" class="list-heading">
            {{ library.dataSource === 'live' ? 'Local media' : 'Sample titles' }}
          </h2>
          <ul class="library-list">
            <li v-for="item in library.items" :key="item.id">
              <button
                type="button"
                class="library-item"
                data-spatial-focus
                :aria-current="item.id === selected.id ? 'true' : undefined"
                @focus="preview(item)"
                @click="openDetails(item)"
              >
                <span class="library-item-title">{{ item.title }}</span>
                <span class="library-item-type">{{ mediaTypeLabels[item.mediaType] }}</span>
              </button>
            </li>
          </ul>
        </section>

        <article class="library-detail" aria-labelledby="library-detail-title">
          <p class="section-label">{{ mediaTypeLabels[selected.mediaType] }}</p>
          <h2 id="library-detail-title" class="detail-title">{{ selected.title }}</h2>
          <p class="detail-description">{{ selected.description }}</p>
          <div class="detail-actions">
            <button
              v-if="selected.streamUrl"
              type="button"
              class="feature-button"
              data-spatial-focus
              @click="startPlayback(selected)"
            >
              Play
            </button>
            <button
              type="button"
              :class="selected.streamUrl ? 'refresh-button detail-secondary-btn' : 'feature-button'"
              data-spatial-focus
              :aria-expanded="detailsOpen"
              aria-controls="library-facts"
              @click="toggleDetails"
            >
              {{ detailsOpen ? 'Hide details' : 'Open details' }}
            </button>
          </div>
          <Transition name="facts">
            <dl v-if="detailsOpen" id="library-facts" class="detail-facts">
              <div>
                <dt>Type</dt>
                <dd>{{ mediaTypeLabels[selected.mediaType] }}</dd>
              </div>
              <div>
                <dt>Entry</dt>
                <dd>
                  {{ library.dataSource === 'live' ? `Opaque ID · ${selected.id}` : `Fictional sample · ${selected.id}` }}
                </dd>
              </div>
              <div>
                <dt>Playback</dt>
                <dd>{{ selected.streamUrl ? 'Available via local gateway' : 'Not available in this build' }}</dd>
              </div>
            </dl>
          </Transition>
        </article>
      </div>
      <p class="snapshot-time">
        {{ library.dataSource === 'live' ? liveLibraryNotice : libraryNotice }}
      </p>
    </template>

    <div v-if="playingItem && playingItem.streamUrl" class="player-overlay" role="dialog" aria-modal="true" :aria-label="playingItem.title">
      <div class="player-header">
        <p class="player-title">{{ playingItem.title }}</p>
        <button
          ref="closePlayerBtn"
          type="button"
          class="refresh-button"
          data-spatial-focus
          @click="closePlayback"
        >
          Close (Back / Esc)
        </button>
      </div>
      <video
        :src="playingItem.streamUrl"
        class="player-video"
        controls
        autoplay
        playsinline
      />
    </div>
  </main>
</template>
