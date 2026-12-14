<script setup lang="ts">
import { onMounted, ref } from 'vue'
import AmbientAurora from '../components/AmbientAurora.vue'
import HeaderWeather from '../components/HeaderWeather.vue'
import { useAmbientAudio } from '../composables/useAmbientAudio'
import { isWebOsRuntime, launchWebOsApp, WEBOS_APP_IDS } from '../services/webos'
import './music.css'

const root = ref<HTMLElement>()
const audio = ref<HTMLAudioElement>()
const picker = ref<HTMLInputElement>()
const spotifyBusy = ref(false)
const spotifyMessage = ref('')
const nativeWebOs = isWebOsRuntime()
const { name, feedback, playing, bars, selectFile, togglePlayback, playbackError, setPlaying } =
  useAmbientAudio(audio)

async function openSpotify() {
  audio.value?.pause()
  spotifyBusy.value = true
  spotifyMessage.value = ''
  const result = await launchWebOsApp(WEBOS_APP_IDS.spotify)
  spotifyMessage.value = result.ok ? '' : 'Spotify could not open. Check that it is installed on this TV.'
  spotifyBusy.value = false
}

onMounted(() => root.value?.focus({ preventScroll: true }))
</script>

<template>
  <main ref="root" class="ambient" tabindex="-1" aria-label="Music">
    <AmbientAurora />
    <RouterLink
      class="ambient-home"
      to="/"
      aria-label="Back to Nexus TV home"
      data-ambient-back
      data-nav-focus
      data-spatial-focus
    >
      <svg viewBox="0 0 64 56" fill="none" aria-hidden="true">
        <path d="M7 49V7L42 30M7 49L24 34M15 18L48 41" stroke="#34eed9" stroke-width="5" />
        <path d="M57 7V49L25 27M57 7L41 21" stroke="#ff39bd" stroke-width="5" />
      </svg>
    </RouterLink>
    <HeaderWeather long-date />

    <footer class="ambient-player">
      <div class="ambient-music">
        <div class="ambient-equaliser" aria-hidden="true">
          <span v-for="(bar, index) in bars" :key="index" :style="{ height: `${bar}%` }" />
        </div>
        <p class="ambient-track">{{ name || 'Music' }}</p>
      </div>
      <p v-if="feedback" class="ambient-feedback" role="status">{{ feedback }}</p>
      <p v-if="spotifyMessage" class="ambient-feedback" role="status">{{ spotifyMessage }}</p>
      <div class="ambient-actions">
        <button
          v-if="name"
          type="button"
          data-spatial-focus
          @click="togglePlayback"
        >{{ playing ? 'Pause' : 'Play' }}</button>
        <button type="button" data-spatial-focus @click="picker?.click()">Choose audio</button>
        <button
          v-if="nativeWebOs"
          type="button"
          data-spatial-focus
          :disabled="spotifyBusy"
          @click="openSpotify"
        >{{ spotifyBusy ? 'Opening Spotify…' : 'Open Spotify' }}</button>
        <a
          v-else
          href="https://open.spotify.com/"
          target="_blank"
          rel="noopener noreferrer"
          data-spatial-focus
          @click="audio?.pause()"
        >Open Spotify</a>
      </div>
      <input ref="picker" type="file" accept="audio/*" hidden @change="selectFile" />
      <audio
        ref="audio"
        preload="metadata"
        @playing="setPlaying(true)"
        @pause="setPlaying(false)"
        @ended="setPlaying(false)"
        @error="playbackError"
      />
    </footer>
  </main>
</template>
