export type LibraryMediaType = 'film' | 'series' | 'documentary' | 'music' | 'video'

export interface LibraryItem {
  id: string
  title: string
  description: string
  mediaType: LibraryMediaType
  extension?: string
  sizeBytes?: number
  streamUrl?: string
}

export interface LibraryCatalogResult {
  dataMode: 'live' | 'sample'
  items: readonly LibraryItem[]
  /** Set with sample data when the gateway did answer and simply has no media. */
  empty?: boolean
}

export interface LibraryRepository {
  getItems(): Promise<readonly LibraryItem[]>
  getCatalog?: () => Promise<LibraryCatalogResult>
}

export interface GatewayLibraryOptions {
  endpoint?: string
  timeoutMs?: number
  headers?: Record<string, string>
  resolveStreamUrl?: (url: string) => string
  onHttpStatus?: (status: number) => void
  onNetworkError?: () => void
  fetchImpl?: typeof fetch
  fallback?: LibraryRepository
}

export const libraryNotice = 'Fictional sample catalogue · playback and connections are not available'
export const liveLibraryNotice = 'Local media served via opaque gateway IDs · HTTP Range seeking enabled'

export const mediaTypeLabels: Readonly<Record<LibraryMediaType, string>> = {
  film: 'Film',
  series: 'Series',
  documentary: 'Documentary',
  music: 'Music',
  video: 'Video',
}

function formatBytes(bytes: number | undefined): string {
  if (!bytes || bytes <= 0) return 'Unknown size'
  const mb = bytes / (1024 * 1024)
  if (mb >= 1024) return `${(mb / 1024).toFixed(2)} GB`
  return `${mb.toFixed(1)} MB`
}

const sampleItems: readonly LibraryItem[] = Object.freeze([
  {
    id: 'harbour-lights',
    title: 'Harbour Lights',
    description: 'A fictional coastal drama about a lighthouse keeper’s final season on a rock no map shows.',
    mediaType: 'film',
  },
  {
    id: 'paper-meridian',
    title: 'Paper Meridian',
    description: 'An invented mystery series set in a city of tram lines, night markets and missing letters.',
    mediaType: 'series',
  },
  {
    id: 'glasswing-notes',
    title: 'Glasswing Field Notes',
    description: 'An imaginary nature study of insects that trade in light across a made-up valley.',
    mediaType: 'documentary',
  },
  {
    id: 'velvet-orbit',
    title: 'Velvet Orbit Sessions',
    description: 'Invented live recordings from a fictional planetarium band, captured in a single winter.',
    mediaType: 'music',
  },
  {
    id: 'cartographers-winter',
    title: 'The Cartographers’ Winter',
    description: 'A made-up adventure in which two mapmakers chase a river that appears only after snowfall.',
    mediaType: 'film',
  },
])

export const sampleLibrary: LibraryRepository = {
  async getItems() {
    return sampleItems
  },
  async getCatalog() {
    return { dataMode: 'sample', items: sampleItems }
  },
}

interface GatewayLibraryResponse {
  mode?: string
  items?: Array<{
    id: string
    title?: string
    mediaType?: string
    extension?: string
    sizeBytes?: number
    streamUrl?: string
  }>
}

export function createGatewayLibraryRepository(options: GatewayLibraryOptions = {}): LibraryRepository {
  const endpoint = options.endpoint ?? '/api/v1/library'
  const timeoutMs = options.timeoutMs ?? 5000
  const fetchImpl = options.fetchImpl ?? globalThis.fetch
  const fallback = options.fallback ?? sampleLibrary

  async function getCatalog(): Promise<LibraryCatalogResult> {
    const sampleFallback = async (): Promise<LibraryCatalogResult> => ({
      dataMode: 'sample',
      items: await fallback.getItems(),
    })

    if (typeof fetchImpl !== 'function') {
      return sampleFallback()
    }

    const controller = new AbortController()
    const timer = setTimeout(() => controller.abort(), timeoutMs)
    try {
      const response = await fetchImpl(endpoint, {
        headers: { Accept: 'application/json', ...(options.headers ?? {}) },
        signal: controller.signal,
      })
      options.onHttpStatus?.(response.status)
      if (!response.ok) return sampleFallback()
      const payload = (await response.json()) as GatewayLibraryResponse
      if (payload?.mode !== 'live' || !Array.isArray(payload.items) || payload.items.length === 0) {
        return { ...(await sampleFallback()), empty: true }
      }
      const resolveUrl = options.resolveStreamUrl ?? ((u: string) => u)
      const items: LibraryItem[] = payload.items.map((item) => ({
        id: String(item.id),
        title: String(item.title ?? item.id),
        description: `Local ${String(item.extension ?? 'video').toUpperCase()} media · ${formatBytes(item.sizeBytes)}`,
        mediaType: 'video',
        extension: item.extension,
        sizeBytes: item.sizeBytes,
        streamUrl: item.streamUrl ? resolveUrl(item.streamUrl) : undefined,
      }))
      return { dataMode: 'live', items }
    } catch {
      options.onNetworkError?.()
      return sampleFallback()
    } finally {
      clearTimeout(timer)
    }
  }

  return {
    getCatalog,
    async getItems() {
      const catalog = await getCatalog()
      return catalog.items
    },
  }
}

export const gatewayLibrary: LibraryRepository = createGatewayLibraryRepository()
