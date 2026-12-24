import { computed, onBeforeUnmount, onMounted, ref, shallowRef } from 'vue'
import { useGatewayAuthStore } from '../stores/gatewayAuth'

export interface Programme { title: string; start: number; end: number; subTitle?: string; episode?: string }
// 'feed' and 'name' mean the listings come from another guide channel (guideName), so times may differ.
export type GuideMatch = 'feed' | 'name'
export interface Channel {
  id: string
  name: string
  group: string
  now: Programme | null
  next: Programme | null
  hasGuide: boolean
  playable?: boolean
  logo?: boolean
  guideMatch?: GuideMatch
  guideName?: string
}
interface Snapshot {
  importedAt: string | null
  channels: Channel[]
  programmeCount: number
  guideEnd: number | null
}

const idPattern = /^[a-f0-9]{16,64}$/i
const key = 'nexus.iptv.favourites.v1'

export function categories(group: string) {
  const names = group.split(';').map(name => name.trim()).filter(Boolean)
  return names.length ? names : ['Uncategorised']
}

export function validTime(value: number) {
  return Number.isSafeInteger(value) && value >= 0 && value <= 8640000000000000
}

const optionalText = (value: unknown) => value === undefined || typeof value === 'string'

export function validSlot(slot: Programme | null) {
  return slot === null || (typeof slot?.title === 'string' && validTime(slot.start)
    && validTime(slot.end) && slot.start < slot.end && optionalText(slot.subTitle) && optionalText(slot.episode))
}

export function validGuideMatch(channel: Pick<Channel, 'guideMatch' | 'guideName'>) {
  return (channel.guideMatch === undefined || channel.guideMatch === 'feed' || channel.guideMatch === 'name')
    && optionalText(channel.guideName)
}

// "Part 1 · S2 E5": the short programme details shown under a title, or '' when there are none.
// Some guides repeat the title as the sub-title; that adds nothing, so it is left out.
export function programmeLine(programme: Pick<Programme, 'subTitle' | 'episode'> & { title?: string }) {
  const subTitle = programme.subTitle?.trim().toLocaleLowerCase() === programme.title?.trim().toLocaleLowerCase()
    ? undefined : programme.subTitle
  return [subTitle, programme.episode].filter(Boolean).join(' · ')
}

// The page to show after the guide re-fits its rows (for example when the player opens or closes).
// It follows the focused row when there is one, so that row stays on screen; otherwise it keeps
// the first row that was on screen.
export function refitPage(previousPage: number, previousSize: number, size: number, anchorIndex = -1) {
  return anchorIndex >= 0 ? Math.floor(anchorIndex / size) : Math.floor(previousPage * previousSize / size)
}

function validGuide(data: Snapshot) {
  return Array.isArray(data?.channels) && data.channels.length <= 10000
    && (data.importedAt === null || Number.isFinite(Date.parse(data.importedAt)))
    && Number.isSafeInteger(data.programmeCount) && data.programmeCount >= 0
    && (data.guideEnd === null || validTime(data.guideEnd))
    && new Set(data.channels.map(c => c?.id)).size === data.channels.length
    && data.channels.every(c => typeof c?.id === 'string' && idPattern.test(c.id)
      && (c.playable === undefined || typeof c.playable === 'boolean')
      && (c.logo === undefined || typeof c.logo === 'boolean')
      && typeof c.name === 'string' && typeof c.group === 'string'
      && typeof c.hasGuide === 'boolean' && validSlot(c.now) && validSlot(c.next) && validGuideMatch(c))
}

function useFavourites() {
  const ids = ref(new Set<string>())
  const favouriteError = ref('')
  try {
    const saved = JSON.parse(localStorage.getItem(key) || '[]')
    if (Array.isArray(saved)) ids.value = new Set(saved.filter(id => typeof id === 'string' && idPattern.test(id)))
  } catch { favouriteError.value = 'Saved favourites could not be read.' }

  function toggleFavourite(id: string) {
    if (!idPattern.test(id)) return
    const next = new Set(ids.value)
    if (next.has(id)) next.delete(id)
    else next.add(id)
    try {
      localStorage.setItem(key, JSON.stringify([...next]))
      ids.value = next
      favouriteError.value = ''
    } catch { favouriteError.value = 'Unable to save favourites on this device.' }
  }
  return { isFavourite: (id: string) => ids.value.has(id), toggleFavourite, favouriteError }
}

export function useIptv() {
  const auth = useGatewayAuthStore()
  const snapshot = shallowRef<Snapshot>()
  const channels = computed(() => snapshot.value?.channels ?? [])
  const groups = computed(() => [...new Set(channels.value.flatMap(c => categories(c.group)))]
    .sort((a, b) => a.localeCompare(b)))
  const busy = ref(false)
  const error = ref('')
  const checked = ref(0)
  let request: AbortController | undefined
  let timer: ReturnType<typeof setInterval>

  async function refresh() {
    if (busy.value || document.hidden) return
    busy.value = true
    const controller = new AbortController()
    request = controller
    const timeout = setTimeout(() => controller.abort(), 10000)
    try {
      const response = await fetch(auth.apiUrl('/api/v1/iptv'), {
        headers: auth.authHeaders(), signal: controller.signal, cache: 'no-store',
      })
      if (response.status === 401) {
        auth.reportHttpStatus(401)
        snapshot.value = undefined
        error.value = 'Pair this TV with the gateway to read the guide.'
        return
      }
      if (!response.ok) throw Error()
      const data = await response.json()
      if (!validGuide(data)) throw Error()
      snapshot.value = data
      checked.value = Date.now()
      error.value = ''
    } catch {
      // Keep the last good guide: clearing it would also close the channel being watched.
      error.value = 'Guide unavailable. Check your gateway and try again.'
    } finally {
      clearTimeout(timeout)
      busy.value = false
    }
  }
  onMounted(() => {
    void refresh()
    timer = setInterval(refresh, 60000)
    document.addEventListener('visibilitychange', refresh)
  })
  onBeforeUnmount(() => {
    clearInterval(timer)
    request?.abort()
    document.removeEventListener('visibilitychange', refresh)
  })
  return { snapshot, channels, groups, busy, error, checked, refresh, ...useFavourites() }
}
