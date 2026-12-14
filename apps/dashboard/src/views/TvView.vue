<script setup lang="ts">
import { onMounted, ref } from 'vue'
import HomeIcon from '../components/HomeIcon.vue'
import ScreenHeader from '../components/ScreenHeader.vue'
import TvLauncherIcon from '../components/TvLauncherIcon.vue'
import {
  isWebOsRuntime,
  launchWebOsApp,
  WEBOS_APP_IDS,
  WEBOS_APPS,
  WEBOS_INPUTS,
  type WebOsLaunchTarget,
} from '../services/webos'
import './media-screens.css'

const root = ref<HTMLElement>()
const nativeWebOs = isWebOsRuntime()
const launchMessage = ref('')
const busyId = ref<string | null>(null)

async function launch(target: WebOsLaunchTarget) {
  if (busyId.value !== null) return
  busyId.value = target.id
  launchMessage.value = `Launching ${target.label}…`
  const result = await launchWebOsApp(target.id)
  launchMessage.value = result.ok ? `Opened ${target.label}.` : result.message
  busyId.value = null
}

onMounted(() => {
  root.value?.querySelector<HTMLElement>('.guide-link')?.focus({ preventScroll: true })
})
</script>

<template>
  <main ref="root" class="dashboard nexus-screen nexus-tv" aria-labelledby="tv-title">
    <ScreenHeader title="Live TV" icon="tv" title-id="tv-title" />
    <div class="media-section-heading tv-overview">
      <h2 class="list-heading">Apps &amp; Inputs</h2>
      <RouterLink class="feature-button guide-link" to="/tv/guide" data-spatial-focus>
        <HomeIcon name="tv" /> Channel guide
      </RouterLink>
      <span class="media-mode" :data-mode="nativeWebOs ? 'live' : 'sample'">
        {{ nativeWebOs ? 'webOS native launcher' : 'Browser preview' }}
      </span>
    </div>

    <p v-if="launchMessage" class="launch-feedback" role="status">{{ launchMessage }}</p>

    <section class="launcher-section" aria-labelledby="apps-heading">
      <h3 id="apps-heading" class="list-heading tv-subheading"><HomeIcon name="tv" /> TV Apps</h3>
      <div class="launcher-grid tv-app-grid">
        <button
          v-for="app in WEBOS_APPS"
          :key="app.id"
          type="button"
          class="launcher-card"
          :class="{ 'tv-tuner-card': app.id === WEBOS_APP_IDS.liveTv }"
          data-spatial-focus
          :aria-disabled="busyId !== null"
          @click="launch(app)"
        >
          <TvLauncherIcon :app-id="app.id" class="tv-launcher-icon" />
          <span class="tv-launcher-copy">
            <span class="launcher-label">{{ app.label }}</span>
            <span class="launcher-desc">{{ app.description }}</span>
          </span>
        </button>
      </div>
    </section>

    <section class="launcher-section" aria-labelledby="inputs-heading">
      <h3 id="inputs-heading" class="list-heading tv-subheading"><HomeIcon name="desktop" /> HDMI Inputs</h3>
      <div class="launcher-grid tv-input-grid">
        <button
          v-for="input in WEBOS_INPUTS"
          :key="input.id"
          type="button"
          class="launcher-card"
          data-spatial-focus
          :aria-disabled="busyId !== null"
          @click="launch(input)"
        >
          <HomeIcon name="desktop" class="tv-launcher-icon" />
          <span class="tv-launcher-copy">
            <span class="launcher-label">{{ input.label }}</span>
            <span class="launcher-desc">{{ input.description }}</span>
          </span>
        </button>
      </div>
    </section>
  </main>
</template>

<style scoped>
.guide-link { display: inline-flex; align-items: center; gap: .65em; color: #021929; background: #65f6e7; padding: .65em 1.2em; }
.guide-link svg { width: 1.4em; }
</style>
