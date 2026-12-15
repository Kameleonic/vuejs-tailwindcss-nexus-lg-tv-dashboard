import { onBeforeUnmount, ref, shallowRef } from 'vue'
import { useGatewayAuthStore } from '../stores/gatewayAuth'
import { type GuideMatch, type Programme, validGuideMatch, validSlot } from './useIptv'

// Loads one channel's detailed schedule (current programme plus the next 24 hours) on demand,
// so descriptions are not carried in the guide snapshot that refreshes every minute.

export interface ScheduledProgramme extends Programme { desc?: string; categories?: string[] }
export interface Schedule {
  id: string
  name: string
  guideMatch?: GuideMatch
  guideName?: string
  programmes: ScheduledProgramme[]
}

const idPattern = /^[a-f0-9]{16,64}$/i

export function validSchedule(data: Schedule, id: string) {
  return data?.id === id && typeof data.name === 'string' && validGuideMatch(data)
    && Array.isArray(data.programmes) && data.programmes.length <= 48
    && data.programmes.every((item) => validSlot(item)
      && (item.desc === undefined || typeof item.desc === 'string')
      && (item.categories === undefined || (Array.isArray(item.categories) && item.categories.length <= 8
        && item.categories.every((name) => typeof name === 'string'))))
}

export function useIptvSchedule() {
  const auth = useGatewayAuthStore()
  const schedule = shallowRef<Schedule>()
  const busy = ref(false)
  const error = ref('')
  let request: AbortController | undefined

  async function load(id: string) {
    request?.abort()
    schedule.value = undefined
    error.value = ''
    if (!idPattern.test(id)) {
      error.value = 'Programme details are unavailable for this channel.'
      return
    }
    const controller = new AbortController()
    request = controller
    busy.value = true
    const timeout = setTimeout(() => controller.abort(), 10000)
    try {
      const response = await fetch(auth.apiUrl(`/api/v1/iptv/schedule/${id}`), {
        headers: auth.authHeaders(), signal: controller.signal, cache: 'no-store',
      })
      if (response.status === 401) auth.reportHttpStatus(401)
      if (!response.ok) throw Error()
      const data = await response.json()
      if (!validSchedule(data, id)) throw Error()
      if (request === controller) schedule.value = data
    } catch {
      if (request === controller) error.value = 'Programme details could not be loaded. Try again.'
    } finally {
      clearTimeout(timeout)
      if (request === controller) busy.value = false
    }
  }

  function clear() {
    request?.abort()
    request = undefined
    schedule.value = undefined
    error.value = ''
    busy.value = false
  }

  onBeforeUnmount(clear)
  return { schedule, busy, error, load, clear }
}
