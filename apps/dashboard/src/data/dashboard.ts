export type ServiceState = 'available' | 'offline' | 'unknown'

export interface DashboardSnapshot {
  updatedAt: string
  dataMode: 'sample' | 'live'
  services: Array<{ id: string; label: string; state: ServiceState }>
  activeJobs: Array<{ id: string; label: string; progress?: number; source?: string; detail?: string; to?: string | { path: string; query?: Record<string, string> } }>
  storage?: { usedBytes: number; totalBytes: number }
  featuredMedia?: { id?: string; title: string; subtitle: string; artworkUrl?: string; streamUrl?: string }
}

export interface DashboardRepository {
  getSnapshot(): Promise<DashboardSnapshot>
}

interface GatewayStatusService {
  id: string
  name?: string
  label?: string
  state?: string
}

interface GatewayActivityItem {
  id?: string
  label?: string
  source?: string
}

interface GatewayFeaturedMedia {
  id?: string
  title?: string
  subtitle?: string
  streamUrl?: string
}

interface GatewayStatusPayload {
  mode?: string
  services?: GatewayStatusService[]
  recentActivity?: GatewayActivityItem[]
  featuredMedia?: GatewayFeaturedMedia | null
}

export interface GatewayRepositoryOptions {
  endpoint?: string
  timeoutMs?: number
  headers?: Record<string, string>
  onHttpStatus?: (status: number) => void
  onNetworkError?: () => void
  fetchImpl?: typeof fetch
  fallback?: DashboardRepository
}

const DEFAULT_GATEWAY_TIMEOUT_MS = 5000

function toServiceState(state: string | undefined): ServiceState {
  if (state === 'available' || state === 'offline' || state === 'unknown') {
    return state
  }
  return 'unknown'
}

export const sampleDashboard: DashboardRepository = {
  async getSnapshot() {
    return {
      updatedAt: '2026-12-05T19:42:00Z',
      dataMode: 'sample',
      featuredMedia: {
        title: 'The Quiet Orbit',
        subtitle: 'A slow passage through Saturn’s rings.',
      },
      services: [
        { id: 'library', label: 'Media library', state: 'available' },
        { id: 'storage', label: 'Network storage', state: 'offline' },
        { id: 'gateway', label: 'Gateway', state: 'unknown' },
      ],
      activeJobs: [
        { id: 'index', label: 'Library indexing', progress: 68 },
        { id: 'artwork', label: 'Artwork scan', progress: 34 },
      ],
    }
  },
}

export function createGatewayDashboardRepository(
  options: GatewayRepositoryOptions = {},
): DashboardRepository {
  const endpoint = options.endpoint ?? '/api/v1/status'
  const timeoutMs = options.timeoutMs ?? DEFAULT_GATEWAY_TIMEOUT_MS
  const fetchImpl = options.fetchImpl ?? globalThis.fetch
  const fallback = options.fallback ?? sampleDashboard

  return {
    async getSnapshot() {
      const base = await fallback.getSnapshot()
      if (typeof fetchImpl !== 'function') {
        return base
      }

      // Use AbortController + setTimeout instead of AbortSignal.timeout for Chromium 87 support.
      const controller = new AbortController()
      const timer = setTimeout(() => controller.abort(), timeoutMs)
      try {
        const response = await fetchImpl(endpoint, {
          headers: { Accept: 'application/json', ...(options.headers ?? {}) },
          signal: controller.signal,
        })
        options.onHttpStatus?.(response.status)
        if (!response.ok) {
          return base
        }
        const payload = (await response.json()) as GatewayStatusPayload
        if (!payload || !Array.isArray(payload.services)) {
          return base
        }

        const services = payload.services.map((service) => ({
          id: String(service.id),
          label: String(service.name ?? service.label ?? service.id),
          state: toServiceState(service.state),
        }))
        if (!services.some((service) => service.id === 'gateway')) {
          services.unshift({ id: 'gateway', label: 'Local gateway', state: 'available' })
        }

        const activeJobs = Array.isArray(payload.recentActivity)
          ? payload.recentActivity.map((item, idx) => ({
              id: String(item.id ?? `activity-${idx}`),
              label: String(item.label ?? 'Activity'),
              source: typeof item.source === 'string' ? item.source : undefined,
            }))
          : []

        const featuredMedia =
          payload.featuredMedia && typeof payload.featuredMedia.title === 'string'
            ? {
                id: payload.featuredMedia.id,
                title: payload.featuredMedia.title,
                subtitle: String(payload.featuredMedia.subtitle ?? 'Local media ready to play'),
                streamUrl: payload.featuredMedia.streamUrl,
              }
            : undefined

        return {
          ...base,
          updatedAt: new Date().toISOString(),
          dataMode: 'live',
          services,
          activeJobs,
          featuredMedia,
        }
      } catch {
        options.onNetworkError?.()
        return base
      } finally {
        clearTimeout(timer)
      }
    },
  }
}

export const gatewayDashboard: DashboardRepository = createGatewayDashboardRepository()
