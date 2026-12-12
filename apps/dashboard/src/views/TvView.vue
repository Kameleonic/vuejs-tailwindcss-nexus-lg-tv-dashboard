<script setup lang="ts">
import { onMounted, ref } from 'vue'
import {
  isWebOsRuntime,
  launchWebOsApp,
  WEBOS_APPS,
  WEBOS_INPUTS,
  type WebOsLaunchTarget,
} from '../services/webos'

const root = ref<HTMLElement>()
const nativeWebOs = isWebOsRuntime()
const launchMessage = ref('')
const busyId = ref<string | null>(null)

async function launch(target: WebOsLaunchTarget) {
  busyId.value = target.id
  launchMessage.value = `Launching ${target.label}…`
  const result = await launchWebOsApp(target.id)
  launchMessage.value = result.ok ? `Opened ${target.label}.` : result.message
  busyId.value = null
}

onMounted(() => {
  root.value?.querySelector<HTMLElement>('[data-spatial-focus]')?.focus()
})
</script>

<template>
  <main ref="root" class="dashboard" aria-labelledby="tv-title">
    <header class="dashboard-header">
      <h1 id="tv-title" tabindex="-1">Apps &amp; Inputs</h1>
      <span class="simulator-label" :data-mode="nativeWebOs ? 'live' : 'sample'">
        {{ nativeWebOs ? 'WEBOS TV 24 · NATIVE' : 'BROWSER PREVIEW' }}
      </span>
    </header>

    <p v-if="launchMessage" class="launch-feedback" role="status">{{ launchMessage }}</p>

    <section class="launcher-section" aria-labelledby="apps-heading">
      <h2 id="apps-heading" class="list-heading">TV Apps</h2>
      <div class="launcher-grid">
        <button
          v-for="app in WEBOS_APPS"
          :key="app.id"
          type="button"
          class="launcher-card"
          data-spatial-focus
          :disabled="busyId === app.id"
          @click="launch(app)"
        >
          <span class="launcher-label">{{ app.label }}</span>
          <span class="launcher-desc">{{ app.description }}</span>
          <span class="launcher-id">{{ app.id }}</span>
        </button>
      </div>
    </section>

    <section class="launcher-section" aria-labelledby="inputs-heading">
      <h2 id="inputs-heading" class="list-heading">HDMI Inputs</h2>
      <div class="launcher-grid">
        <button
          v-for="input in WEBOS_INPUTS"
          :key="input.id"
          type="button"
          class="launcher-card"
          data-spatial-focus
          :disabled="busyId === input.id"
          @click="launch(input)"
        >
          <span class="launcher-label">{{ input.label }}</span>
          <span class="launcher-desc">{{ input.description }}</span>
          <span class="launcher-id">{{ input.id }}</span>
        </button>
      </div>
    </section>
  </main>
</template>
