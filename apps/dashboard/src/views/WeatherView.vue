<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref } from 'vue'
import { RouterLink } from 'vue-router'
import HomeIcon from '../components/HomeIcon.vue'
import LivingSky from '../components/LivingSky.vue'
import WeatherIcon from '../components/WeatherIcon.vue'
import { readWeatherTown } from '../data/weatherPreferences'
import { skyReading } from '../data/skyReading'
import { useGatewayAuthStore } from '../stores/gatewayAuth'
import './weather.css'

interface WeatherHour { at: string; temperatureC: number; precipitationProbability: number }
interface WeatherDay { date: string; weatherCode: number; temperatureMaxC: number; temperatureMinC: number; sunrise: string; sunset: string; windMaxKmh: number; uvIndexMax: number }
interface WeatherForecast { timezone: string; days: WeatherDay[]; hourly: WeatherHour[] }
interface WeatherReading { temperatureC: number; weatherCode: number; isDay: boolean; updatedAt: string; stale: boolean; town?: string; forecast?: WeatherForecast }

const auth = useGatewayAuthStore()
const reading = ref<WeatherReading | null>(null)
const online = ref(false)
const loading = ref(true)
const selectedDayIndex = ref(0)
const activeRequest = ref<AbortController>()
let pollTimer: ReturnType<typeof setTimeout> | undefined
let disposed = false

function validReading(value: unknown): value is WeatherReading {
  if (!value || typeof value !== 'object') return false
  const data = value as Partial<WeatherReading>
  if (!Number.isFinite(data.temperatureC) || !Number.isInteger(data.weatherCode) || (data.weatherCode as number) < 0 || (data.weatherCode as number) > 99
    || typeof data.isDay !== 'boolean' || typeof data.stale !== 'boolean' || typeof data.updatedAt !== 'string' || !Number.isFinite(Date.parse(data.updatedAt))) return false
  if (data.town !== undefined && typeof data.town !== 'string') return false
  if (data.forecast !== undefined) {
    const next = data.forecast
    if (!next || typeof next.timezone !== 'string' || !Array.isArray(next.days) || next.days.length !== 7 || !Array.isArray(next.hourly)) return false
    try { new Intl.DateTimeFormat('en', { timeZone: next.timezone }) } catch { return false; }
    if (!next.days.every((day) => typeof day.date === 'string' && /^\d{4}-\d\d-\d\d$/.test(day.date)
      && Number.isInteger(day.weatherCode) && Number.isFinite(day.temperatureMaxC) && Number.isFinite(day.temperatureMinC)
      && Number.isFinite(Date.parse(day.sunrise)) && Number.isFinite(Date.parse(day.sunset))
      && Number.isFinite(day.windMaxKmh) && Number.isFinite(day.uvIndexMax))) return false
    if (next.hourly.length < 24 || next.hourly.length > 192 || !next.hourly.every((hour) => Number.isFinite(Date.parse(hour.at))
      && Number.isFinite(hour.temperatureC) && Number.isFinite(hour.precipitationProbability)
      && hour.precipitationProbability >= 0 && hour.precipitationProbability <= 100)) return false
  }
  return true
}

const forecast = computed(() => reading.value?.forecast ?? null)
const selectedDay = computed(() => forecast.value?.days[selectedDayIndex.value] ?? null)
const segment = ref(0)
const hoursByDay = computed(() => {
  const result = new Map<string, WeatherHour[]>()
  if (!forecast.value) return result
  const formatter = new Intl.DateTimeFormat('en-CA', {
    timeZone: forecast.value.timezone, year: 'numeric', month: '2-digit', day: '2-digit',
  })
  for (const hour of forecast.value.hourly) {
    const key = localDateKey(hour.at, formatter)
    if (!result.has(key)) result.set(key, [])
    result.get(key)?.push(hour)
  }
  return result
})
const dayHours = computed(() => hoursByDay.value.get(selectedDay.value?.date ?? '') ?? [])
const segments = computed(() => Math.max(1, Math.ceil(dayHours.value.length / 6)))
const selectedHours = computed(() => dayHours.value.slice(segment.value * 6, segment.value * 6 + 6))
function chooseDay(index: number) {
  if (selectedDayIndex.value !== index) segment.value = 0
  selectedDayIndex.value = index
}
const locationLabel = computed(() => reading.value?.town || readWeatherTown().trim() || 'Gateway location')
const conditionLabel = computed(() => weatherCondition(reading.value?.weatherCode ?? -1))
const temperaturePoints = computed(() => selectedHours.value.map((hour, index) => {
  const values = selectedHours.value.map((item) => item.temperatureC)
  const minimum = Math.min(...values)
  const spread = Math.max(1, Math.max(...values) - minimum)
  const x = selectedHours.value.length < 2 ? 460 : 28 + index * 864 / (selectedHours.value.length - 1)
  const y = 125 - (hour.temperatureC - minimum) * 85 / spread
  return `${x.toFixed(1)},${y.toFixed(1)}`
}).join(' '))
const areaPoints = computed(() => temperaturePoints.value ? `28,138 ${temperaturePoints.value} 892,138` : '')

function localDateKey(value: string, formatter: Intl.DateTimeFormat) {
  const parts = formatter.formatToParts(new Date(value))
  const part = (type: string) => parts.find((item) => item.type === type)?.value ?? ''
  return `${part('year')}-${part('month')}-${part('day')}`
}

function weatherCondition(code: number) {
  if (code === 0) return 'Clear sky'
  if (code === 1) return 'Mostly clear'
  if (code === 2) return 'Partly cloudy'
  if (code === 3) return 'Overcast'
  if (code === 45 || code === 48) return 'Fog'
  if (code >= 51 && code <= 57) return 'Drizzle'
  if ((code >= 61 && code <= 67) || (code >= 80 && code <= 82)) return 'Rain'
  if ((code >= 71 && code <= 77) || code === 85 || code === 86) return 'Snow'
  if (code >= 95) return 'Thunderstorm'
  return 'Conditions unavailable'
}

function iconKind(code: number) {
  if (code === 0) return 'clear'
  if (code === 3) return 'overcast'
  if (code === 45 || code === 48) return 'fog'
  if (code >= 51 && code <= 67 || code >= 80 && code <= 82) return 'rain'
  if (code >= 71 && code <= 77 || code === 85 || code === 86) return 'snow'
  if (code >= 95) return 'storm'
  return 'cloud'
}
const zone = computed(() => forecast.value?.timezone ?? 'UTC')
const formatTime = (at: string) => new Date(at).toLocaleTimeString('en-GB', { timeZone: zone.value, hour:'2-digit', minute:'2-digit' })
const dayLabel = (date: string) => new Date(date + 'T12:00Z').toLocaleDateString('en-GB', { timeZone:'UTC', weekday:'short', day:'numeric' })
const firstDay = ref<HTMLButtonElement>()
async function load() {
  const controller = new AbortController()
  activeRequest.value = controller
  const timer = setTimeout(() => controller.abort(), 8000)
  try {
    const town = readWeatherTown().trim()
    const query = town ? '?' + new URLSearchParams({ town }) : ''
    const res = await fetch(auth.apiUrl('/api/v1/weather' + query), { headers: auth.authHeaders(), signal: controller.signal })
    if (!res.ok) throw Error()
    const data = await res.json()
    if (!validReading(data) || disposed) throw Error()
    const newDay = forecast.value?.days[0]?.date !== data.forecast?.days[0]?.date
    reading.value = data
    if (newDay && data.forecast) {
      selectedDayIndex.value = 0
      const current = dayHours.value.filter(hour => Date.parse(hour.at) <= Date.parse(data.updatedAt)).length - 1
      segment.value = Math.max(0, Math.floor(current / 6))
    }
    skyReading.value = {weatherCode:data.weatherCode, isDay:data.isDay}
    online.value = true
  } catch {
    online.value = false
    skyReading.value = null
    reading.value = null
  } finally {
    clearTimeout(timer)
    const initial = loading.value
    loading.value = false
    if (!disposed) {
      pollTimer = setTimeout(load, online.value ? 900000 : 60000)
      if (initial) void nextTick(() => (firstDay.value ?? document.querySelector<HTMLElement>('.wx-settings'))?.focus({preventScroll:true}))
    }
  }
}
onMounted(load)
onBeforeUnmount(() => {
  disposed = true
  clearTimeout(pollTimer)
  activeRequest.value?.abort()
})
</script>
<template>
  <main class="dashboard wx" aria-labelledby="wx-title">
    <LivingSky />
    <header><div><h1 id="wx-title">Weather Centre</h1>
      <p>{{ locationLabel }} · {{ reading ? (reading.stale ? 'Cached' : 'Updated') + ' ' + formatTime(reading.updatedAt) : 'Local forecast' }}</p>
    </div><RouterLink class="wx-settings" to="/settings" data-spatial-focus><HomeIcon name="pair"/> Location</RouterLink></header>
    <div v-if="reading" class="wx-overview">
      <div>
        <div class="wx-current">
          <WeatherIcon :kind="iconKind(reading.weatherCode)" :night="!reading.isDay"/>
          <div><strong>{{ Math.round(reading.temperatureC) }}°C</strong><h2>{{ conditionLabel }}</h2></div>
        </div>
        <dl v-if="selectedDay">
          <div v-for="[label,value] in [['Sunrise',formatTime(selectedDay.sunrise)],['Sunset',formatTime(selectedDay.sunset)],['Peak wind',Math.round(selectedDay.windMaxKmh)+' km/h'],['Peak UV',selectedDay.uvIndexMax.toFixed(1)]]" :key="label">
            <dt>{{ label }}</dt><dd>{{ value }}</dd>
          </div>
        </dl>
      </div>
      <section v-if="selectedDay && selectedHours.length" class="wx-graph">
        <div class="wx-interval">
          <button data-spatial-focus aria-label="Previous six hours" @click="segment=(segment+segments-1)%segments">‹</button>
          <h2>{{ dayLabel(selectedDay.date) }} · Hourly forecast</h2>
          <button data-spatial-focus aria-label="Next six hours" @click="segment=(segment+1)%segments">›</button>
        </div>
        <div class="wx-times"><span v-for="hour in selectedHours" :key="hour.at">{{ formatTime(hour.at) }}<b>{{ Math.round(hour.temperatureC) }}°</b></span></div>
        <svg viewBox="0 0 920 150" aria-hidden="true">
          <defs><linearGradient id="temps" x2="0" y2="1"><stop stop-color="var(--home-accent)" stop-opacity=".65"/><stop offset="1" stop-color="var(--home-accent)" stop-opacity="0"/></linearGradient></defs>
          <polygon :points="areaPoints" fill="url(#temps)"/>
          <polyline :points="temperaturePoints" fill="none" stroke="var(--home-accent)" stroke-width="5" stroke-linejoin="round"/>
        </svg>
        <div class="wx-times"><span v-for="hour in selectedHours" :key="hour.at">{{ Math.round(hour.precipitationProbability) }}%</span></div>
        <p>Chance of precipitation</p>
      </section>
      <p v-else>Detailed forecast unavailable.</p>
    </div>
    <p v-else role="status">{{ loading ? 'Checking weather…' : 'Weather unavailable. Check your location and gateway connection.' }}</p>
    <div class="wx-week" v-if="forecast">
      <button v-for="(day,i) in forecast.days" :key="day.date" :ref="el=>{if(i===0) firstDay=el as HTMLButtonElement}"
        data-spatial-focus :aria-pressed="i===selectedDayIndex" @focus="chooseDay(i)" @click="chooseDay(i)">
        {{ dayLabel(day.date) }}
        <WeatherIcon :kind="iconKind(day.weatherCode)" />
        <small>{{ weatherCondition(day.weatherCode) }}</small>
        <span>{{ Math.round(day.temperatureMaxC) }}° <em>{{ Math.round(day.temperatureMinC) }}°</em></span>
      </button>
    </div>
    <footer><RouterLink to="/" data-spatial-focus>← Home</RouterLink><a href="https://open-meteo.com/" target="_blank" rel="noreferrer">Weather by Open-Meteo</a></footer>
  </main>
</template>
