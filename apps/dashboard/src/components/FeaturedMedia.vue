<script setup lang="ts">
import { ref } from 'vue'
import type { DashboardSnapshot } from '../data/dashboard'

defineProps<{ media?: DashboardSnapshot['featuredMedia'] }>()
const expanded = ref(false)
</script>

<template>
  <section aria-labelledby="now" class="feature">
    <div class="feature-art" aria-hidden="true"></div>
    <div class="feature-content">
      <h2 id="now" tabindex="-1" class="section-label">Now</h2>
      <template v-if="media">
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
