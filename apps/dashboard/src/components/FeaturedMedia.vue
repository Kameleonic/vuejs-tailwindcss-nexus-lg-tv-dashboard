<script setup lang="ts">
import { ref } from 'vue'
import { useRouter } from 'vue-router'
import type { DashboardSnapshot } from '../data/dashboard'

defineProps<{
  media?: DashboardSnapshot['featuredMedia']
  dataMode?: 'live' | 'sample'
}>()
const router = useRouter()
const expanded = ref(false)
</script>

<template>
  <section aria-labelledby="now" class="feature">
    <div class="feature-art" aria-hidden="true"></div>
    <div class="feature-content">
      <h2 id="now" tabindex="-1" class="section-label">Now</h2>
      <template v-if="media && dataMode === 'live'">
        <p class="feature-title">{{ media.title }}</p>
        <p class="feature-description">{{ media.subtitle }}</p>
        <div class="detail-actions">
          <button
            type="button"
            class="feature-button"
            data-spatial-focus
            @click="router.push('/library')"
          >
            Open in Library
          </button>
          <button
            type="button"
            class="refresh-button detail-secondary-btn"
            data-spatial-focus
            @click="router.push({ path: '/doorbell', query: { autoplay: '1' } })"
          >
            Doorbell Live View
          </button>
        </div>
      </template>
      <template v-else-if="dataMode === 'live'">
        <p class="feature-title">Nexus Home Ready</p>
        <p class="feature-description">
          Connected to local gateway. Launch Front Door Live View or browse your Media Library.
        </p>
        <div class="detail-actions">
          <button
            type="button"
            class="feature-button"
            data-spatial-focus
            @click="router.push({ path: '/doorbell', query: { autoplay: '1' } })"
          >
            Doorbell Live View
          </button>
          <button
            type="button"
            class="refresh-button detail-secondary-btn"
            data-spatial-focus
            @click="router.push('/library')"
          >
            Media Library
          </button>
        </div>
      </template>
      <template v-else-if="media">
        <p class="feature-title">{{ media.title }}</p>
        <p class="feature-description">{{ media.subtitle }}</p>
        <button
          type="button"
          class="feature-button"
          data-spatial-focus
          :aria-expanded="expanded"
          aria-controls="preview-details"
          @click="expanded = !expanded"
        >
          {{ expanded ? 'Hide sample details' : 'Sample details' }}
        </button>
        <p v-show="expanded" id="preview-details" class="feature-note">
          Featured media preview. Playback is unavailable in the simulator.
        </p>
      </template>
      <p v-else class="feature-title">No featured media</p>
    </div>
  </section>
</template>
