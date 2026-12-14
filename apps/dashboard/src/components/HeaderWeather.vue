<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref } from 'vue'
import { RouterLink } from 'vue-router'
import { readWeatherTown } from '../data/weatherPreferences'
import { skyReading } from '../data/skyReading'
import { useGatewayAuthStore } from '../stores/gatewayAuth'

const props = defineProps<{ longDate?: boolean; passive?: boolean }>()

interface WeatherReading {
  temperatureC: number
  weatherCode: number
  isDay: boolean
  updatedAt: string
  stale: boolean
  town?: string
}

const auth = useGatewayAuthStore()
const reading = ref<WeatherReading | null>(null)
const online = ref(false)
const clockNow = ref(new Date())
let pollTimer: ReturnType<typeof setTimeout> | undefined
let clockTimer: ReturnType<typeof setInterval> | undefined
let activeRequest: AbortController | undefined
let disposed = false

const condition = computed(() => {
  const code = reading.value?.weatherCode ?? -1
  if (code === 0) return 'Clear'
  if (code <= 3 && code >= 1) return code === 1 ? 'Mostly clear' : code === 2 ? 'Partly cloudy' : 'Cloudy'
  if (code === 45 || code === 48) return 'Foggy'
  if (code >= 51 && code <= 57) return 'Drizzle'
  if ((code >= 61 && code <= 67) || (code >= 80 && code <= 82)) return 'Rain'
  if ((code >= 71 && code <= 77) || code === 85 || code === 86) return 'Snow'
  if (code >= 95 && code <= 99) return 'Thunderstorm'
  return 'Weather'
})

const iconKind = computed(() => {
  const code = reading.value?.weatherCode ?? -1
  if (code === 0) return reading.value?.isDay ? 'sun' : 'moon'
  if (code === 45 || code === 48) return 'fog'
  if ((code >= 51 && code <= 67) || (code >= 80 && code <= 82)) return 'rain'
  if ((code >= 71 && code <= 77) || code === 85 || code === 86) return 'snow'
  if (code >= 95) return 'storm'
  return 'cloud'
})

function isWeatherReading(value: unknown): value is WeatherReading {
  if (!value || typeof value !== 'object') return false
  const data = value as Partial<WeatherReading>
  return typeof data.temperatureC === 'number' && Number.isFinite(data.temperatureC)
    && Number.isInteger(data.weatherCode) && (data.weatherCode as number) >= 0 && (data.weatherCode as number) <= 99
    && typeof data.isDay === 'boolean' && typeof data.stale === 'boolean'
    && typeof data.updatedAt === 'string' && Number.isFinite(Date.parse(data.updatedAt))
    && (data.town === undefined || typeof data.town === 'string')
}

async function loadWeather() {
  activeRequest?.abort()
  const controller = new AbortController()
  activeRequest = controller
  const timeout = setTimeout(() => controller.abort(), 8000)
  try {
    const town = readWeatherTown().trim()
    const query = town ? `?${new URLSearchParams({ town })}` : ''
    const response = await fetch(auth.apiUrl(`/api/v1/weather${query}`), {
      headers: { Accept: 'application/json', ...auth.authHeaders() },
      signal: controller.signal,
    })
    if (!response.ok) throw new Error(`weather_http_${response.status}`)
    const data: unknown = await response.json()
    if (!isWeatherReading(data)) throw new Error('invalid_weather_response')
    reading.value = data
    online.value = true
    skyReading.value = { weatherCode: data.weatherCode, isDay: data.isDay }
  } catch {
    online.value = false
    reading.value = null
    skyReading.value = null
  } finally {
    clearTimeout(timeout)
    if (activeRequest === controller) activeRequest = undefined
  }
}

async function refreshWeather() {
  await loadWeather()
  if (disposed) return
  pollTimer = setTimeout(() => void refreshWeather(), online.value ? 15 * 60 * 1000 : 60 * 1000)
}

function updateClock() {
  clockNow.value = new Date()
}

onMounted(() => {
  disposed = false
  void refreshWeather()
  clockTimer = setInterval(updateClock, 1000)
  updateClock()
})

onBeforeUnmount(() => {
  disposed = true
  if (pollTimer) clearTimeout(pollTimer)
  if (clockTimer) clearInterval(clockTimer)
  activeRequest?.abort()
})
</script>

<template>
  <div class="header-weather" aria-label="Local weather and time">
    <div class="header-weather-sky">
      <component :is="props.passive ? 'div' : RouterLink" :to="props.passive ? undefined : '/weather'"
        class="header-weather-selectable" :data-spatial-focus="props.passive ? undefined : ''" :aria-label="props.passive ? undefined : 'Open Weather Centre'">
      <div class="header-weather-conditions" aria-live="polite">
        <svg class="header-weather-icon" viewBox="0 0 48 48" aria-hidden="true">
          <g v-if="online && (iconKind === 'sun' || iconKind === 'moon')" fill="none" stroke="currentColor" stroke-width="2.3" stroke-linecap="round">
            <circle v-if="iconKind === 'sun'" cx="23" cy="23" r="8" />
            <path v-if="iconKind === 'sun'" d="M23 4v5m0 28v5M4 23h5m28 0h5M9.6 9.6l3.6 3.6m19.6 19.6 3.6 3.6m0-27.2-3.6 3.6m-19.6 19.6-3.6 3.6" />
            <path v-else d="M30 7a16 16 0 1 0 11 25A17 17 0 0 1 30 7Z" />
          </g>
          <g v-else-if="online" fill="none" stroke="currentColor" stroke-width="2.3" stroke-linecap="round" stroke-linejoin="round">
            <path d="M13 31h22a8 8 0 0 0 .5-16 12 12 0 0 0-22.7 2A7 7 0 0 0 13 31Z" />
            <path v-if="iconKind === 'rain' || iconKind === 'storm'" d="m17 36-2 5m11-5-2 5m11-5-2 5" />
            <path v-if="iconKind === 'snow'" d="M17 36v7m-3.5-3.5h7m7-3.5v7m-3.5-3.5h7" />
            <path v-if="iconKind === 'fog'" d="M9 36h30m-27 5h24" />
            <path v-if="iconKind === 'storm'" d="m24 32-4 7h5l-2 6 8-9h-5l2-4" />
          </g>
          <path v-if="!online" d="M10 24h28" fill="none" stroke="currentColor" stroke-width="2" opacity=".55" />
        </svg>
        <div class="header-weather-reading">
          <template v-if="online && reading">
            <span class="header-weather-temp">{{ Math.round(reading.temperatureC) }}°C</span>
            <span class="header-weather-condition">{{ condition }}</span>
            <span v-if="reading.town" class="header-weather-town">{{ reading.town }}</span>
            <span v-if="reading.stale" class="header-weather-stale">Updated data is stale</span>
          </template>
          <span v-else class="header-weather-unavailable">Weather unavailable</span>
        </div>
      </div>
      </component>
      <div class="header-weather-credit">
        <a v-if="!props.passive" href="https://open-meteo.com/" target="_blank" rel="noreferrer">Weather by Open-Meteo</a>
        <span v-else>Weather by Open-Meteo</span>
      </div>
    </div>
    <div class="header-weather-clock" aria-label="Current local time">
      <time class="header-weather-time" :datetime="clockNow.toISOString()">{{ clockNow.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', hour12: false }) }}</time>
      <time class="header-weather-date" :datetime="clockNow.toISOString()">{{ clockNow.toLocaleDateString([], { weekday: props.longDate ? 'long' : 'short', day: 'numeric', month: props.longDate ? 'long' : 'short' }) }}</time>
    </div>
  </div>
</template>

<style scoped>
.header-weather { display: flex; align-items: center; gap: 1.15rem; color: #f7fbff; }
.header-weather-sky { display: grid; align-items: center; }
.header-weather-selectable { display: flex; align-items: center; color: inherit; text-decoration: none; }
.header-weather-conditions { display: flex; align-items: center; gap: .65rem; }
.header-weather-icon { width: 2.55rem; height: 2.55rem; color: #f5fbff; flex: none; }
.header-weather-reading { display: grid; grid-template-columns: auto; gap: .08rem; }
.header-weather-temp { font-size: 1.15rem; line-height: 1.1; font-weight: 700; }
.header-weather-condition, .header-weather-town, .header-weather-stale, .header-weather-credit { color: #d1d9e7; font-size: .7rem; line-height: 1.2; }
.header-weather-stale { color: #ffd27a; }
.header-weather-credit { margin-left: 3.2rem; color: #d1d9e7; font-size: .58rem; line-height: 1.2; opacity: .78; }
.header-weather-credit a { color: inherit; text-decoration: none; }
.header-weather-credit a:hover { text-decoration: underline; }
.header-weather-unavailable { color: #d1d9e7; font-size: .82rem; }
.header-weather-clock { display: grid; gap: .03rem; padding-left: 1.15rem; border-left: 1px solid rgb(220 232 255 / 35%); text-align: right; }
.header-weather-time { font-size: 1.75rem; line-height: 1; font-weight: 700; font-variant-numeric: tabular-nums; }
.header-weather-date { color: #d1d9e7; font-size: .78rem; }
@media (max-width: 700px) {
  .header-weather { gap: .6rem; }
  .header-weather-clock { padding-left: .6rem; }
  .header-weather-icon { width: 2rem; height: 2rem; }
  .header-weather-time { font-size: 1.25rem; }
}
</style>
