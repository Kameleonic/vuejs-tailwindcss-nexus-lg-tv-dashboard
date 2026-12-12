export type ServiceState = 'available' | 'offline' | 'unknown'

export interface DashboardSnapshot {
  updatedAt: string
  dataMode: 'sample' | 'live'
  services: Array<{ id: string; label: string; state: ServiceState }>
  activeJobs: Array<{ id: string; label: string; progress?: number }>
  storage?: { usedBytes: number; totalBytes: number }
  featuredMedia?: { title: string; subtitle: string; artworkUrl?: string }
}

export interface DashboardRepository {
  getSnapshot(): Promise<DashboardSnapshot>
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
