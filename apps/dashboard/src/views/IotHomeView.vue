<script setup lang="ts">
import { computed, nextTick, onMounted, onUnmounted, ref } from 'vue'
import HomeIcon from '../components/HomeIcon.vue'
import ScreenHeader from '../components/ScreenHeader.vue'
import { cycleState, devicePhaseLabel, isLaundry, readIotDevices, type IotDevice } from '../data/iot'
import { useGatewayAuthStore } from '../stores/gatewayAuth'
import './iot-home.css'

const FALLBACK: IotDevice = {
  id: 'beko-washer-dryer', name: 'Beko washer-dryer', kind: 'washer_dryer', room: null,
  state: null, online: false, updated_at: null, stale: false,
  attributes: { programme: null, phase: null, remaining_min: null, door_locked: null, error: null },
}
const MUTED_KEY = 'nexus_iot_muted_v1'
const auth = useGatewayAuthStore()
const devices = ref<IotDevice[]>([FALLBACK])
const selectedId = ref(FALLBACK.id)
const connection = ref<'loading' | 'ready' | 'unconfigured' | 'offline' | 'unauthorized'>('loading')
const selected = computed(() => devices.value.find(({ id }) => id === selectedId.value))
const freshDetails = computed(() => selected.value && current(selected.value) ? selected.value.attributes : null)
const page = ref<HTMLElement>()
const notice = ref('')
const muted = ref(loadMuted())
let stopped = false
let request: AbortController | undefined
let poll: ReturnType<typeof setTimeout> | undefined
let dismiss: ReturnType<typeof setTimeout> | undefined

function loadMuted(): string[] {
  try {
    const stored: unknown = JSON.parse(localStorage.getItem(MUTED_KEY) ?? '[]')
    return Array.isArray(stored) ? stored.filter((id): id is string => typeof id === 'string') : []
  } catch { return [] }
}

function toggleAlerts(id: string) {
  muted.value = muted.value.includes(id) ? muted.value.filter((item) => item !== id) : [...muted.value, id]
  clearNotice()
  try { localStorage.setItem(MUTED_KEY, JSON.stringify(muted.value)) } catch { /* storage can be disabled */ }
}

function clearNotice() {
  clearTimeout(dismiss)
  notice.value = ''
}

function current(device: IotDevice) {
  return connection.value === 'ready' && device.online && !device.stale
}

function health(device: IotDevice) {
  if (connection.value === 'loading') return 'Connecting'
  if (connection.value !== 'ready') return 'Not connected'
  if (!device.online) return 'Offline'
  return device.stale ? 'Stale' : 'Online'
}

function summary(device: IotDevice) {
  if (!current(device)) return health(device)
  const remaining = device.attributes.remaining_min
  return isLaundry(device) && remaining !== null && cycleState(device) !== 'complete'
    ? `${devicePhaseLabel(device)} · ${Math.ceil(remaining)} min left` : devicePhaseLabel(device)
}

const connectionHint = computed(() => {
  if (connection.value === 'unauthorized') return 'Pair this TV with the Nexus gateway to see device readings.'
  if (connection.value === 'offline') return 'The Nexus gateway could not be reached.'
  if (connection.value === 'unconfigured') return 'Waiting for Home Assistant setup on the Nexus gateway.'
  return ''
})

function acceptDevices(configured: boolean, next: IotDevice[]) {
  const active = document.activeElement
  const previous = connection.value === 'ready' ? devices.value : []
  if (configured) {
    const completed = next.find((device) => cycleState(device) === 'complete' && !muted.value.includes(device.id)
      && previous.some((old) => old.id === device.id && cycleState(old) === 'active'))
    if (completed) {
      clearNotice()
      notice.value = `${completed.name} · Cycle complete`
      dismiss = setTimeout(clearNotice, 5500)
    }
  } else clearNotice()
  connection.value = configured ? 'ready' : 'unconfigured'
  devices.value = configured ? next : [FALLBACK]
  if (!devices.value.some(({ id }) => id === selectedId.value)) selectedId.value = devices.value[0]?.id ?? ''
  if (active && page.value?.contains(active)) void nextTick(() => {
    if (!stopped && !active.isConnected && document.activeElement === document.body) {
      const target = page.value?.querySelector<HTMLElement>('.iot-device-tile[aria-pressed="true"]')
        ?? page.value?.querySelector<HTMLElement>('#iot-title')
      target?.focus()
    }
  })
}

async function refresh() {
  const controller = new AbortController()
  request = controller
  const timeout = setTimeout(() => controller.abort(), 5000)
  try {
    const response = await fetch(auth.apiUrl('/api/v1/devices'), { headers: auth.authHeaders(), signal: controller.signal, cache: 'no-store' })
    if (stopped) return
    if (response.status === 401 || response.status === 403) {
      auth.reportHttpStatus(response.status)
      acceptDevices(false, [])
      connection.value = 'unauthorized'
      return
    }
    if (response.status === 404) {
      acceptDevices(false, [])
      return
    }
    if (!response.ok) throw new Error('Devices unavailable')
    const payload = readIotDevices(await response.json())
    if (!payload) throw new Error('Invalid device response')
    if (!stopped) acceptDevices(payload.configured, payload.devices)
  } catch {
    if (!stopped) {
      clearNotice()
      connection.value = 'offline'
    }
  } finally {
    clearTimeout(timeout)
    if (!stopped) poll = setTimeout(refresh, 10000)
  }
}

onMounted(refresh)
onUnmounted(() => {
  stopped = true
  request?.abort()
  clearTimeout(poll)
  clearTimeout(dismiss)
})
</script>

<template>
  <main ref="page" class="dashboard nexus-screen iot-home" aria-labelledby="iot-title">
    <ScreenHeader title="IoT Home" icon="iot" title-id="iot-title" />
    <div class="iot-layout">
      <section aria-labelledby="iot-devices-title">
        <div class="iot-section-heading">
          <h2 id="iot-devices-title">Devices</h2>
          <span>{{ devices.length }} {{ devices.length === 1 ? 'device' : 'devices' }}</span>
        </div>
        <ul v-if="devices.length" class="iot-devices">
          <li v-for="device in devices" :key="device.id">
            <button type="button" class="iot-device-tile" data-spatial-focus :aria-pressed="selectedId === device.id"
              aria-controls="iot-device-details" @click="selectedId = device.id">
              <span class="iot-tile-icon"><HomeIcon :name="isLaundry(device) ? 'washer' : 'iot'" /></span>
              <span><strong>{{ device.name }}</strong><small>{{ summary(device) }}</small></span>
            </button>
          </li>
        </ul>
        <p v-else>No devices configured.</p>
      </section>

      <section v-if="selected" id="iot-device-details" aria-labelledby="iot-detail-title">
        <div class="iot-section-heading"><h2 id="iot-detail-title">Device details</h2></div>
        <article class="iot-detail">
          <header class="iot-detail-heading">
            <div><h3>{{ selected.name }}</h3><p v-if="selected.room">{{ selected.room }}</p></div>
            <span class="iot-health" :data-fresh="current(selected)">{{ health(selected) }}</span>
          </header>
          <div class="iot-reading">
            <div v-if="isLaundry(selected) && current(selected)">
              <p class="iot-phase">{{ devicePhaseLabel(selected) }}</p>
              <p v-if="freshDetails?.remaining_min != null && cycleState(selected) !== 'complete'" class="iot-time">
                <strong>{{ Math.ceil(freshDetails.remaining_min) }}</strong> min left
              </p>
              <p v-else-if="cycleState(selected) === 'active'">Remaining time unknown</p>
              <p v-if="freshDetails?.programme">{{ freshDetails.programme }}</p>
              <p v-if="freshDetails?.error">{{ freshDetails.error }}</p>
            </div>
            <div v-else>
              <p class="iot-phase">{{ current(selected) ? devicePhaseLabel(selected) : health(selected) }}</p>
              <p v-if="connectionHint">{{ connectionHint }}</p>
              <p v-else-if="!current(selected)">Current readings unavailable.</p>
            </div>
            <HomeIcon class="iot-reading-icon" :name="isLaundry(selected) ? 'washer' : 'iot'" />
          </div>
          <dl class="iot-metadata">
            <div><dt>Last update</dt><dd>{{ selected.updated_at ? new Date(selected.updated_at).toLocaleString() : 'Unknown' }}</dd></div>
            <div v-if="isLaundry(selected)"><dt>Door</dt><dd>{{ freshDetails?.door_locked === true ? 'Locked' : freshDetails?.door_locked === false ? 'Unlocked' : 'Unknown' }}</dd></div>
            <div><dt>Source</dt><dd>Home Assistant</dd></div>
          </dl>
        </article>
        <button v-if="isLaundry(selected) && connection === 'ready'" type="button" class="iot-alert-setting" data-spatial-focus
          :aria-pressed="!muted.includes(selected.id)" @click="toggleAlerts(selected.id)">
          <span>Cycle completion alerts</span><span aria-hidden="true">{{ muted.includes(selected.id) ? 'Off' : 'On' }}</span>
        </button>
      </section>
    </div>
    <div class="iot-toast" role="status" :class="{ 'iot-toast-visible': notice }">{{ notice }}</div>
  </main>
</template>
