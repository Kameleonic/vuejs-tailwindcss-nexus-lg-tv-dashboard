import { onBeforeUnmount, ref } from 'vue'
import { useGatewayAuthStore } from '../stores/gatewayAuth'

// Loads channel logos through the gateway proxy with the same auth headers as other requests.
// Images become object URLs, so no token is placed in an image address. Logos are optional:
// a failure simply leaves the channel's icon in place and is not retried during this session.

const logoPattern = /^[a-f0-9]{32}$/i
const limit = 96

export function useChannelLogos() {
  const auth = useGatewayAuthStore()
  const urls = ref<Record<string, string>>({})
  const pending = new Set<string>()
  const failed = new Set<string>()
  const order: string[] = []
  let alive = true

  function evict() {
    while (order.length > limit) {
      const old = order.shift()
      if (!old) break
      const url = urls.value[old]
      if (url) URL.revokeObjectURL(url)
      const next = { ...urls.value }
      delete next[old]
      urls.value = next
    }
  }

  async function load(id: string) {
    if (!logoPattern.test(id) || urls.value[id] || pending.has(id) || failed.has(id)) return
    pending.add(id)
    const controller = new AbortController()
    const timeout = setTimeout(() => controller.abort(), 10000)
    try {
      const response = await fetch(auth.apiUrl(`/api/v1/iptv/logo/${id}`), {
        headers: { ...auth.authHeaders(), 'X-Nexus-Playback': '1' },
        signal: controller.signal,
        cache: 'no-store',
      })
      if (!response.ok) {
        failed.add(id)
        return
      }
      const blob = await response.blob()
      if (!alive || !blob.type.startsWith('image/')) {
        failed.add(id)
        return
      }
      const url = URL.createObjectURL(blob)
      urls.value = { ...urls.value, [id]: url }
      order.push(id)
      evict()
    } catch {
      failed.add(id)
    } finally {
      clearTimeout(timeout)
      pending.delete(id)
    }
  }

  onBeforeUnmount(() => {
    alive = false
    for (const url of Object.values(urls.value)) URL.revokeObjectURL(url)
    urls.value = {}
  })

  return { urls, load }
}
