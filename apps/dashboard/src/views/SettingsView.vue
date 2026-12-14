<script setup lang="ts">
import { nextTick, onBeforeUnmount, onMounted, ref } from 'vue'
import ScreenHeader from '../components/ScreenHeader.vue'
import HomeIcon from '../components/HomeIcon.vue'
import './utility-screens.css'
import { readWeatherTown, saveWeatherTown, WEATHER_TOWN_MAX_LENGTH } from '../data/weatherPreferences'
import { useGatewayAuthStore } from '../stores/gatewayAuth'

const auth = useGatewayAuthStore()
const savedTown = ref(readWeatherTown())
const town = ref(savedTown.value)
const townInput = ref<HTMLInputElement>()
const saveButton = ref<HTMLButtonElement>()
const pending = ref(false)
const feedback = ref('')
const error = ref('')
let activeRequest: AbortController | undefined

function handleTownKey(event: KeyboardEvent) {
  if (event.isComposing) return
  if (event.key === 'ArrowDown') saveButton.value?.focus()
  else if (event.key === 'Escape') {
    document.querySelector<HTMLElement>('[data-nav-focus][aria-current="location"]')?.focus()
  } else return
  event.preventDefault()
  event.stopPropagation()
}

async function restoreSaveFocus() {
  await nextTick()
  const active = document.activeElement
  if (active === document.body || active === townInput.value) saveButton.value?.focus()
}

function updatePreference(value: string) {
  try {
    saveWeatherTown(value)
    savedTown.value = value
    town.value = value
    feedback.value = value ? `Weather location saved for ${value}.` : 'Weather location reset to the gateway default.'
  } catch {
    error.value = 'This device could not store your weather setting.'
  }
}

function weatherError(status: number) {
  if (status === 400 || status === 404) return 'No matching UK town found. Try a nearby town or city.'
  if (status === 401 || status === 403) return 'Connect this TV to the gateway under TV pairing and try again.'
  return 'Weather lookup is unavailable. Check that the gateway is running and try again.'
}

async function submitTown() {
  if (pending.value) return
  feedback.value = ''
  error.value = ''
  const value = town.value.trim().replace(/\s+/g, ' ')
  if (value.length < 2 || value.length > WEATHER_TOWN_MAX_LENGTH) {
    error.value = 'Enter a UK town or city.'
    return
  }

  pending.value = true
  const controller = new AbortController()
  activeRequest = controller
  const timeout = setTimeout(() => controller.abort(), 8000)
  try {
    const query = new URLSearchParams({ town: value })
    const response = await fetch(auth.apiUrl(`/api/v1/weather?${query}`), {
      headers: { Accept: 'application/json', ...auth.authHeaders() },
      signal: controller.signal,
    })
    if (!response.ok) {
      error.value = weatherError(response.status)
      return
    }
    const reading = await response.json()
    if (!Number.isFinite(reading?.temperatureC)) throw new Error('Invalid weather response')
    if (!controller.signal.aborted) updatePreference(value)
  } catch {
    error.value = weatherError(0)
  } finally {
    clearTimeout(timeout)
    activeRequest = undefined
    pending.value = false
    void restoreSaveFocus()
  }
}

function resetTown() {
  if (pending.value) return
  feedback.value = ''
  error.value = ''
  updatePreference('')
}

onMounted(() => document.getElementById('settings-title')?.focus())
onBeforeUnmount(() => activeRequest?.abort())
</script>

<template>
  <main class="dashboard nexus-screen nexus-settings-view" aria-labelledby="settings-title">
    <ScreenHeader :key="savedTown" title="Settings" icon="pair" title-id="settings-title" />

    <section class="pair-card settings-card settings-studio" aria-labelledby="settings-studio-title">
      <h2 id="settings-studio-title" class="pair-title"><HomeIcon name="brand" /> Customisation Studio</h2>
      <p class="pair-copy">Change your theme, wallpaper, quick access and ambient settings.</p>
      <RouterLink class="feature-button settings-pair-link settings-studio-link" to="/studio" data-spatial-focus>
        Open Studio
      </RouterLink>
    </section>

    <nav class="pc-links" aria-label="Streaming preferences">
      <RouterLink class="refresh-button" to="/settings/iptv" data-spatial-focus>
        <HomeIcon name="tv" /> IPTV providers
      </RouterLink>
      <RouterLink class="refresh-button" to="/settings/gaming" data-spatial-focus>
        <HomeIcon name="gaming" /> Gaming
      </RouterLink>
      <RouterLink class="refresh-button" to="/settings/desktop" data-spatial-focus>
        <HomeIcon name="desktop" /> PC Desktop
      </RouterLink>
    </nav>

    <section class="pair-card settings-card" aria-labelledby="weather-settings-title">
      <h2 id="weather-settings-title" class="pair-title">
        <svg class="settings-weather-icon" viewBox="0 0 40 40" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2">
          <path d="M18 35S7 27 7 17a11 11 0 1 1 22 0c0 10-11 18-11 18Z" />
          <circle cx="18" cy="17" r="3" stroke="#e2268f" />
          <path d="M23 30h11a5 5 0 0 0 .3-10 7 7 0 0 0-12.7 2" />
        </svg>
        Weather location
      </h2>
      <p id="weather-current" class="pair-copy">
        Current setting <strong>{{ savedTown || 'Gateway default' }}</strong>
      </p>
      <form class="pair-form" :aria-busy="pending" @submit.prevent="submitTown">
        <label class="pair-field">
          <span>UK town or city</span>
          <input ref="townInput" v-model="town" type="text" placeholder="London" autocomplete="off"
            :maxlength="WEATHER_TOWN_MAX_LENGTH" :disabled="pending" aria-describedby="weather-current"
            data-spatial-focus @keydown="handleTownKey" />
        </label>
        <div class="pair-actions">
          <button ref="saveButton" type="submit" class="feature-button pair-submit settings-save" data-spatial-focus :disabled="pending">
            {{ pending ? 'Checking weather…' : 'Save location' }}
          </button>
          <button type="button" class="refresh-button pair-unpair" data-spatial-focus :disabled="pending" @click="resetTown">
            Reset to gateway default
          </button>
        </div>
      </form>
      <p v-if="error" class="pair-feedback settings-error" role="alert">{{ error }}</p>
      <p class="pair-feedback" role="status">{{ feedback }}</p>
    </section>

    <section class="pair-card settings-card" aria-labelledby="settings-pair-title">
      <h2 id="settings-pair-title" class="pair-title"><HomeIcon name="pair" /> TV pairing</h2>
      <p class="pair-copy">Connect this TV to your Nexus gateway.</p>
      <RouterLink class="refresh-button settings-pair-link" to="/pair" data-spatial-focus>Manage TV pairing</RouterLink>
    </section>
  </main>
</template>

<style scoped>
.pc-links { display: flex; flex-wrap: wrap; gap: 1vw; margin: 1.4vh 0; }
.pc-links a { display: inline-flex; align-items: center; gap: .65em; min-height: 52px; padding: 0 1.3em; }
.pc-links svg { width: 1.5em; color: var(--home-accent); }
.pc-links a[href$="/gaming"] svg { color: #ff76cc; }
.settings-card { background: #0b1629; border-color: #374b63; }
.settings-card .pair-title { margin-top: 0; }
.settings-card .pair-copy strong { margin-left: .45em; color: var(--home-accent); }
.settings-card .settings-save { background: var(--home-accent); color: #001015; }
.settings-save:disabled { opacity: .6; cursor: wait; }
.settings-error { color: #ffb4ab; }
.settings-studio { background: linear-gradient(115deg, #122b3d, #0b1629 58%, #271732); }
.settings-studio .settings-studio-link { background: var(--home-accent); color: #001015; }
.settings-pair-link { display: inline-flex; align-items: center; margin-top: 16px; }
.pair-feedback:empty { margin: 0; }
</style>
