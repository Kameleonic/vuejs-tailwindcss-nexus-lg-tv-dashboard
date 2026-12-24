<script setup lang="ts">
import { ref } from 'vue'
import type { DashboardSnapshot } from '../data/dashboard'
import { useDoorbellStore } from '../stores/doorbell'
import HomeIcon from './HomeIcon.vue'

defineProps<{
  media?: DashboardSnapshot['featuredMedia']
  /** Only a TV that was never paired shows made-up films. */
  sample?: boolean
}>()
const doorbell = useDoorbellStore()
const expanded = ref(false)
</script>

<template>
  <section aria-labelledby="now" class="home-feature">
    <div class="home-media-heading">
      <h2 id="now" tabindex="-1" class="home-feature-label">Now featured</h2>
      <span v-if="sample && !media" class="home-sample-label">Sample media</span>
    </div>
    <template v-if="media">
      <p class="home-feature-title">{{ media.title }}</p>
      <p class="home-feature-description">{{ media.subtitle }}</p>
    </template>
    <template v-else-if="sample">
      <p class="home-feature-title">Neon Horizon</p>
      <p class="home-feature-description"><span>Sci-Fi</span><span>2026</span><span>1h 48m</span></p>
    </template>
    <template v-else>
      <p class="home-feature-title">No films added yet</p>
      <p class="home-feature-description">Films are added on the Nexus PC.</p>
    </template>
    <div class="home-feature-actions">
      <RouterLink to="/library" class="home-feature-primary" data-spatial-focus>
        <HomeIcon name="play" /> {{ media ? 'Open in Library' : 'Open Library' }}
      </RouterLink>
      <button
        v-if="sample && !media"
        type="button"
        class="home-feature-secondary"
        data-spatial-focus
        :aria-expanded="expanded"
        aria-controls="preview-details"
        @click="expanded = !expanded"
      >
        <HomeIcon name="info" /> {{ expanded ? 'Hide details' : 'Details' }}
      </button>
      <RouterLink v-else-if="doorbell.canView" :to="{ path: '/doorbell', query: { autoplay: '1' } }" class="home-feature-secondary" data-spatial-focus>
        <HomeIcon name="doorbell" /> Doorbell Live View
      </RouterLink>
    </div>
    <p v-if="sample && !media" v-show="expanded" id="preview-details" class="home-feature-note">
      This preview is for display only. Open Library to browse playable titles.
    </p>
  </section>
</template>
