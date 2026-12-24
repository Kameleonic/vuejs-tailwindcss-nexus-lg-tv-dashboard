<script setup lang="ts">
import { computed, nextTick, onMounted, ref } from 'vue'
import HomeIcon from '../components/HomeIcon.vue'
import ScreenHeader from '../components/ScreenHeader.vue'
import { libraryNotice, liveLibraryNotice, mediaTypeLabels, type LibraryItem } from '../data/library'
import { useBackLayer } from '../composables/useBackLayer'
import { useGatewayAuthStore } from '../stores/gatewayAuth'
import { useLibraryStore } from '../stores/library'
import './media-screens.css'

const sampleArt: Readonly<Record<string, string>> = {
  'harbour-lights': new URL('../assets/deep.png', import.meta.url).href,
  'paper-meridian': new URL('../assets/afterlight.png', import.meta.url).href,
  'glasswing-notes': new URL('../assets/aurora.png', import.meta.url).href,
  'velvet-orbit': new URL('../assets/library.png', import.meta.url).href,
  'cartographers-winter': new URL('../assets/ambient.png', import.meta.url).href,
}

const auth = useGatewayAuthStore()
const library = useLibraryStore()
const root = ref<HTMLElement>()
const selectedId = ref<string>()
const detailsOpen = ref(false)
const playingItem = ref<LibraryItem | null>(null)
const closePlayerBtn = ref<HTMLButtonElement>()
const playBtn = ref<HTMLButtonElement>()

const selected = computed<LibraryItem | undefined>(
  () => library.items.find((item) => item.id === selectedId.value) ?? library.items[0],
)

function artFor(item: LibraryItem) {
  return library.dataSource === 'sample' ? sampleArt[item.id] : undefined
}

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

async function closePlayback() {
  playingItem.value = null
  await nextTick()
  playBtn.value?.focus()
}

useBackLayer(() => Boolean(playingItem.value), () => void closePlayback())

onMounted(async () => {
  await library.load()
  await nextTick()
  root.value?.querySelector<HTMLElement>('[aria-current="true"], .media-empty')?.focus({ preventScroll: true })
})
</script>

<template>
  <main ref="root" class="dashboard nexus-screen nexus-library" aria-labelledby="library-title">
    <ScreenHeader title="Library" icon="library" title-id="library-title" />

    <div v-if="!selected" class="media-empty" tabindex="-1" :role="library.loadStatus === 'error' ? 'alert' : 'status'">
      <HomeIcon name="library" />
      <p v-if="library.loadStatus === 'error'">{{ auth.authState === 'revoked' ? 'This TV is no longer paired with Nexus.' : "Can't reach Nexus, so the library is unavailable." }}</p>
      <p v-else-if="library.loadStatus === 'loading'">Loading library…</p>
      <p v-else>No media in this catalogue.</p>
    </div>

    <template v-else>
      <p v-if="library.stale" class="connection-hint" role="status">Can't reach Nexus. This list may be out of date.</p>
      <div class="library-grid">
        <section aria-labelledby="library-list-title" class="media-catalogue">
          <div class="media-section-heading">
            <h2 id="library-list-title" class="list-heading">
              {{ library.dataSource === 'live' ? 'Local media' : 'Sample titles' }}
            </h2>
            <span class="media-mode" :data-mode="library.dataSource">
              {{ library.stale ? 'Last known list' : library.dataSource === 'live' ? 'Live gateway' : 'Fictional sample' }}
            </span>
          </div>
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
                <span class="media-thumbnail">
                  <img v-if="artFor(item)" :src="artFor(item)" alt="" />
                  <HomeIcon v-else :name="item.mediaType === 'music' ? 'music' : 'library'" />
                </span>
                <span class="media-item-copy">
                  <span class="library-item-title">{{ item.title }}</span>
                  <span class="library-item-type">{{ mediaTypeLabels[item.mediaType] }}</span>
                </span>
              </button>
            </li>
          </ul>
        </section>

        <article class="library-detail" aria-labelledby="library-detail-title">
          <img v-if="artFor(selected)" class="media-feature-art" :src="artFor(selected)" alt="" />
          <HomeIcon v-else name="library" class="media-feature-watermark" />
          <p class="section-label">{{ mediaTypeLabels[selected.mediaType] }}</p>
          <h2 id="library-detail-title" class="detail-title">{{ selected.title }}</h2>
          <p class="detail-description">{{ selected.description }}</p>
          <div class="detail-actions">
            <button
              v-if="selected.streamUrl"
              ref="playBtn"
              type="button"
              class="feature-button"
              data-spatial-focus
              @click="startPlayback(selected)"
            >
              <HomeIcon name="play" /> Play
            </button>
            <button
              type="button"
              :class="selected.streamUrl ? 'refresh-button detail-secondary-btn' : 'feature-button'"
              data-spatial-focus
              :aria-expanded="detailsOpen"
              aria-controls="library-facts"
              @click="toggleDetails"
            >
              <HomeIcon name="info" /> {{ detailsOpen ? 'Hide details' : 'Open details' }}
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
        controlslist="nofullscreen"
        autoplay
        playsinline
      />
    </div>
  </main>
</template>
