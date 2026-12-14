import { ref } from 'vue'
import { useGatewayAuthStore } from '../stores/gatewayAuth'

// Provider management for the gateway's private IPTV sources. Source URLs are sent once on
// create or update and are never returned by the gateway, so this module never stores them.

export interface Provider {
  id: string
  name: string
  enabled: boolean
  playback: boolean
  refreshHours: number
  sourceConfigured: boolean
  guideConfigured: boolean
  createdAt: string
  lastRefreshAt: string | null
  lastError: string | null
}

export interface ProviderInput {
  name?: string
  enabled?: boolean
  playback?: boolean
  refreshHours?: number
  playlistUrl?: string | null
  guideUrl?: string | null
}

export const refreshOptions = [1, 6, 12, 24, 168] as const

const idPattern = /^[a-f0-9]{8}$/
const failureMessages: Record<string, string> = {
  no_source: 'No playlist source is configured for this provider.',
  fetch_failed: 'The last refresh failed. The previous listings are kept.',
  invalid_source: 'The source could not be read. The previous listings are kept.',
  limit: 'The source is over a size limit. The previous listings are kept.',
  hls_playlist: 'HLS-only playlists are not supported. The previous listings are kept.',
  empty: 'The playlist had no supported channels. The previous listings are kept.',
}

export function refreshFailure(code: string | null): string {
  return code ? failureMessages[code] ?? 'The last refresh failed.' : ''
}

function assertId(id: string) {
  if (!idPattern.test(id)) throw new Error('Choose a valid provider.')
}

export function useIptvProviders() {
  const auth = useGatewayAuthStore()
  const providers = ref<Provider[]>([])
  const busy = ref(false)
  const error = ref('')

  async function call(path: string, init: { method?: string; body?: unknown } = {}) {
    const controller = new AbortController()
    const timeout = setTimeout(() => controller.abort(), 60000)
    try {
      const headers: Record<string, string> = { ...auth.authHeaders(), 'X-Nexus-Playback': '1', Accept: 'application/json' }
      if (init.body !== undefined) headers['Content-Type'] = 'application/json'
      const response = await fetch(auth.apiUrl(path), {
        method: init.method ?? 'GET',
        headers,
        body: init.body === undefined ? undefined : JSON.stringify(init.body),
        signal: controller.signal,
        cache: 'no-store',
      })
      const data = await response.json().catch(() => ({}))
      if (!response.ok) {
        const message = typeof data?.error?.message === 'string' ? data.error.message : 'The gateway rejected the request.'
        throw new Error(message)
      }
      return data
    } catch (caught) {
      if (caught instanceof DOMException && caught.name === 'AbortError') throw new Error('The gateway did not respond.')
      throw caught
    } finally {
      clearTimeout(timeout)
    }
  }

  async function run(task: () => Promise<void>) {
    busy.value = true
    error.value = ''
    try {
      await task()
    } catch (caught) {
      error.value = caught instanceof Error ? caught.message : 'The provider request failed.'
    } finally {
      busy.value = false
    }
  }

  function load() {
    return run(async () => {
      providers.value = (await call('/api/v1/iptv/providers')).providers ?? []
    })
  }

  function create(input: ProviderInput) {
    return run(async () => {
      await call('/api/v1/iptv/providers', { method: 'POST', body: input })
      providers.value = (await call('/api/v1/iptv/providers')).providers ?? []
    })
  }

  function update(id: string, patch: ProviderInput) {
    return run(async () => {
      assertId(id)
      await call(`/api/v1/iptv/providers/${id}`, { method: 'POST', body: patch })
      providers.value = (await call('/api/v1/iptv/providers')).providers ?? []
    })
  }

  function remove(id: string) {
    return run(async () => {
      assertId(id)
      await call(`/api/v1/iptv/providers/${id}`, { method: 'DELETE' })
      providers.value = (await call('/api/v1/iptv/providers')).providers ?? []
    })
  }

  function refreshNow(id: string) {
    return run(async () => {
      assertId(id)
      const result = await call(`/api/v1/iptv/providers/${id}/refresh`, { method: 'POST' })
      providers.value = (await call('/api/v1/iptv/providers')).providers ?? []
      if (!result.ok) error.value = refreshFailure(result.error)
    })
  }

  return { providers, busy, error, load, create, update, remove, refreshNow }
}
