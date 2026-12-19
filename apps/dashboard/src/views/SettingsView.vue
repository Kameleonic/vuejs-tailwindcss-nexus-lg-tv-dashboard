<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref } from 'vue'
import ScreenHeader from '../components/ScreenHeader.vue'
import HomeIcon from '../components/HomeIcon.vue'
import './utility-screens.css'
import { readWeatherTown, saveWeatherTown, WEATHER_TOWN_MAX_LENGTH } from '../data/weatherPreferences'
import { useGatewayAuthStore } from '../stores/gatewayAuth'
import { appearanceThemes, currentTheme, wallpaperUrl } from '../data/appearance'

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

const wallpaperName = computed(() => appearanceThemes.find(({ url }) => url === wallpaperUrl.value)?.name ?? currentTheme.value.name)
const pairingSummary = computed(() => {
  if (!auth.isPaired) return 'Not paired yet: pair to load your guide and cameras'
  if (auth.authState === 'revoked') return 'Pairing was removed: pair this TV again'
  return `Paired${auth.deviceName ? ` as ${auth.deviceName}` : ''}`
})
const links = computed(() => [
  { to: '/settings/iptv', icon: 'tv', tone: 'cyan', title: 'IPTV providers', copy: 'Playlists, guide sources and playback' },
  { to: '/settings/gaming', icon: 'gaming', tone: 'pink', title: 'Gaming', copy: 'Consoles, cloud gaming and launchers' },
  { to: '/settings/desktop', icon: 'desktop', tone: 'violet', title: 'PC Desktop', copy: 'Remote desktop and PC hand-off' },
  { to: '/pair', icon: 'pair', tone: auth.isPaired && auth.authState !== 'revoked' ? 'green' : 'amber', title: 'TV pairing', copy: pairingSummary.value },
])

onMounted(() => document.getElementById('settings-title')?.focus())
onBeforeUnmount(() => activeRequest?.abort())
</script>

<template>
  <main class="dashboard nexus-screen nexus-settings-view" aria-labelledby="settings-title">
    <ScreenHeader :key="savedTown" title="Settings" icon="pair" title-id="settings-title" />

    <div class="settings-layout">
      <div class="settings-column">
        <h2 class="settings-section-label">Personalise</h2>
        <section class="settings-studio" aria-labelledby="settings-studio-title"
          :style="{ '--settings-wallpaper': `url('${wallpaperUrl}')` }">
          <div class="settings-studio-copy">
            <h3 id="settings-studio-title"><HomeIcon name="brand" /> Customisation Studio</h3>
            <p>Themes, animated backgrounds, quick access and the ambient screen.</p>
            <dl class="settings-studio-current">
              <div><dt>Theme</dt><dd>{{ currentTheme.name }}
                <span class="settings-swatches" aria-hidden="true"><i v-for="color in currentTheme.colors" :key="color" :style="{ backgroundColor: color }"></i></span>
              </dd></div>
              <div><dt>Background</dt><dd>{{ wallpaperName }}</dd></div>
            </dl>
            <RouterLink class="settings-primary" to="/studio" data-spatial-focus>Open Studio <span aria-hidden="true">›</span></RouterLink>
          </div>
        </section>

        <h2 class="settings-section-label">Location</h2>
        <section class="settings-panel" aria-labelledby="weather-settings-title">
          <div class="settings-panel-head">
            <span class="settings-tile-icon" data-tone="pink">
              <svg viewBox="0 0 40 40" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2.4">
                <path d="M18 35S7 27 7 17a11 11 0 1 1 22 0c0 10-11 18-11 18Z" /><circle cx="18" cy="17" r="3" />
              </svg>
            </span>
            <div>
              <h3 id="weather-settings-title">Weather location</h3>
              <p id="weather-current">Showing weather for <strong>{{ savedTown || 'the gateway default' }}</strong></p>
            </div>
          </div>
          <form class="settings-weather-form" :aria-busy="pending" @submit.prevent="submitTown">
            <label class="settings-field">
              <span>UK town or city</span>
              <input ref="townInput" v-model="town" type="text" placeholder="e.g. London" autocomplete="off"
                :maxlength="WEATHER_TOWN_MAX_LENGTH" :disabled="pending" aria-describedby="weather-current"
                data-spatial-focus @keydown="handleTownKey" />
            </label>
            <button ref="saveButton" type="submit" class="settings-primary" data-spatial-focus :disabled="pending">
              {{ pending ? 'Checking…' : 'Save' }}
            </button>
            <button type="button" class="settings-secondary" data-spatial-focus :disabled="pending || !savedTown" @click="resetTown">
              Use default
            </button>
          </form>
          <p v-if="error" class="settings-message settings-error" role="alert">{{ error }}</p>
          <p class="settings-message" role="status">{{ feedback }}</p>
        </section>
      </div>

      <div class="settings-column">
        <h2 class="settings-section-label">Connections &amp; streaming</h2>
        <nav class="settings-tiles" aria-label="Connections and streaming">
          <RouterLink v-for="link in links" :key="link.to" :to="link.to" class="settings-tile" data-spatial-focus>
            <span class="settings-tile-icon" :data-tone="link.tone"><HomeIcon :name="link.icon" /></span>
            <span class="settings-tile-copy"><strong>{{ link.title }}</strong><small>{{ link.copy }}</small></span>
            <span class="settings-tile-chevron" aria-hidden="true">›</span>
          </RouterLink>
        </nav>
      </div>
    </div>
  </main>
</template>

<style scoped>
.settings-layout {
  display: grid;
  grid-template-columns: minmax(0, 1.25fr) minmax(0, 1fr);
  gap: clamp(18px, 2vw, 40px);
  align-items: start;
  max-width: 1500px;
  margin-top: clamp(4px, .6vh, 12px);
}
.settings-column { display: grid; gap: clamp(10px, 1.2vh, 16px); min-width: 0; }
.settings-section-label {
  margin: clamp(4px, .8vh, 12px) 0 0;
  color: #9fb4cc;
  font-size: clamp(12px, .78vw, 15px);
  font-weight: 720;
  letter-spacing: .14em;
  text-transform: uppercase;
}
.settings-studio {
  position: relative;
  isolation: isolate;
  overflow: hidden;
  min-height: clamp(220px, 25vh, 300px);
  border: 1px solid rgb(120 160 193 / 30%);
  border-radius: 20px;
  background: var(--settings-wallpaper) right center / cover no-repeat, #0b1629;
  box-shadow: 0 18px 54px rgb(0 0 0 / 28%);
}
.settings-studio::before {
  content: '';
  position: absolute;
  inset: 0;
  z-index: -1;
  background: linear-gradient(90deg, #061021f5 0%, #061021d9 46%, #06102133 100%);
}
.settings-studio-copy { display: grid; gap: 12px; justify-items: start; max-width: 62%; padding: clamp(20px, 2vw, 36px); }
.settings-studio h3, .settings-panel h3 { display: flex; align-items: center; gap: .5em; margin: 0; font-size: clamp(20px, 1.5vw, 30px); }
.settings-studio h3 svg { width: 1.6em; }
.settings-studio p, .settings-panel p { margin: 0; color: #c7d5e6; font-size: clamp(14px, .95vw, 19px); line-height: 1.35; }
.settings-studio-current { display: flex; flex-wrap: wrap; gap: 8px 28px; margin: 0; }
.settings-studio-current dt { color: #8ea4bf; font-size: clamp(11px, .72vw, 14px); letter-spacing: .1em; text-transform: uppercase; }
.settings-studio-current dd { display: flex; align-items: center; gap: .6em; margin: 2px 0 0; font-size: clamp(15px, 1vw, 20px); font-weight: 650; }
.settings-swatches { display: inline-flex; gap: 4px; }
.settings-swatches i { width: .8em; height: .8em; border-radius: 50%; box-shadow: 0 0 0 1px #0008; }

.settings-primary, .settings-secondary {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: .5em;
  min-height: clamp(46px, 3vw, 58px);
  padding: 0 1.3em;
  border: 1px solid transparent;
  border-radius: 12px;
  font: inherit;
  font-size: clamp(15px, 1vw, 20px);
  font-weight: 700;
  text-decoration: none;
  cursor: pointer;
}
.settings-primary { background: var(--home-accent); color: #031018; }
.settings-primary:hover:not(:disabled) { filter: brightness(1.12); }
.settings-secondary { border-color: #46617f; background: #0d1d33; color: #e6eef9; }
.settings-secondary:hover:not(:disabled) { background: #16304d; }
.settings-primary:disabled, .settings-secondary:disabled { opacity: .5; cursor: default; }

.settings-panel {
  display: grid;
  gap: 16px;
  padding: clamp(18px, 1.6vw, 30px);
  border: 1px solid rgb(120 160 193 / 26%);
  border-radius: 20px;
  background: rgb(11 22 41 / 88%);
}
.settings-panel-head { display: flex; align-items: center; gap: 16px; }
.settings-panel-head > div { display: grid; gap: 4px; }
.settings-panel strong { color: var(--home-accent); }
.settings-weather-form { display: flex; flex-wrap: wrap; align-items: flex-end; gap: 12px; }
.settings-field { display: grid; flex: 1 1 260px; gap: 6px; color: #9fb4cc; font-size: clamp(12px, .8vw, 15px); }
.settings-field input {
  min-height: clamp(46px, 3vw, 58px);
  padding: 0 .8em;
  border: 1px solid #45607c;
  border-radius: 12px;
  background: #071425;
  color: #eff6ff;
  font: inherit;
  font-size: clamp(15px, 1vw, 20px);
}
.settings-message { min-height: 0; }
.settings-message:empty { display: none; }
.settings-error { color: #ffb5ce !important; }

.settings-tiles { display: grid; gap: clamp(10px, 1.1vh, 14px); }
.settings-tile {
  display: grid;
  grid-template-columns: auto minmax(0, 1fr) auto;
  align-items: center;
  gap: 16px;
  min-height: clamp(78px, 8.4vh, 100px);
  padding: 0 clamp(16px, 1.3vw, 24px);
  border: 1px solid rgb(120 160 193 / 26%);
  border-radius: 18px;
  background: rgb(11 22 41 / 88%);
  color: #eff6ff;
  text-decoration: none;
  transition: background .15s ease, border-color .15s ease, transform .15s ease;
}
.settings-tile:hover, .settings-tile:focus-visible { border-color: var(--home-accent); background: #102640; transform: translateX(4px); }
.settings-tile-copy { display: grid; gap: 3px; min-width: 0; }
.settings-tile-copy strong { font-size: clamp(16px, 1.1vw, 22px); }
.settings-tile-copy small { overflow: hidden; color: #a9bbd1; font-size: clamp(13px, .85vw, 17px); text-overflow: ellipsis; white-space: nowrap; }
.settings-tile-chevron { color: #7f97b3; font-size: clamp(24px, 1.8vw, 36px); line-height: 1; }
.settings-tile-icon {
  --tone: var(--home-accent);
  display: grid;
  flex: none;
  place-items: center;
  width: clamp(44px, 3vw, 58px);
  aspect-ratio: 1;
  position: relative;
  isolation: isolate;
  border-radius: 14px;
  color: var(--tone);
}
.settings-tile-icon::before {
  content: '';
  position: absolute;
  inset: 0;
  z-index: -1;
  border-radius: inherit;
  background: currentColor;
  opacity: .16;
}
.settings-tile-icon svg { width: 55%; }
.settings-tile-icon[data-tone='pink'] { --tone: #ff76cc; }
.settings-tile-icon[data-tone='violet'] { --tone: #b18cff; }
.settings-tile-icon[data-tone='green'] { --tone: #5fe3a1; }
.settings-tile-icon[data-tone='amber'] { --tone: #ffc266; }
.settings-tile-icon[data-tone='cyan'] { --tone: #45d4ff; }

@media (max-width: 1100px) {
  .settings-layout { grid-template-columns: minmax(0, 1fr); }
  .settings-studio-copy { max-width: none; }
}
</style>
