# Phase 1 shell contract

**Status:** Approved implementation contract for the first vertical slice (2026-12-05).

## Scope

- Create the first Vue 3 + TypeScript dashboard shell in `apps/dashboard`.
- Keep the app usable in a desktop browser as the simulator surface; include visible sample-data labeling and keyboard remote navigation.
- Match the webOS 22 Chromium 87 target in production output.
- Use mocked dashboard data only. No provider, NAS, gateway, or TV connection is claimed.
- Do not package or install to a TV in this slice.

## Visual and interaction direction

- **Visual thesis:** a calm, dark cinema workspace with restrained teal focus accents and one broad media surface; clear text and state take priority over decoration.
- **Content plan:** fixed navigation rail; top status/orientation line; primary “Now” media surface; compact service-status strip and recent activity below it.
- **Interaction thesis:** directional keys move spatial focus; Enter activates the focused control; Escape/Back returns focus to the main navigation; reduced-motion preference disables nonessential transitions.
- Show a persistent “SIMULATOR · SAMPLE DATA” marker while using mock content.

## Contracts

```ts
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

export interface SpatialFocusController {
  handleKey(event: KeyboardEvent): boolean
}
```

## First file surfaces

| Surface | Responsibility |
| --- | --- |
| `apps/dashboard/src/main.ts` | Mount Vue, Pinia and router |
| `apps/dashboard/src/router.ts` | Hash-based local routes for packaged-file compatibility |
| `apps/dashboard/src/stores/dashboard.ts` | Snapshot state and repository loading |
| `apps/dashboard/src/composables/useSpatialNavigation.ts` | Directional focus handling for elements explicitly marked focusable |
| `apps/dashboard/src/views/DashboardView.vue` | Dashboard composition and simulator marker |
| `apps/dashboard/src/components/` | Navigation, featured media, service status and activity surfaces |
| `apps/dashboard/src/styles.css` | Tailwind entry point plus small TV layout/focus rules |
| `apps/dashboard/vite.config.ts` | Vue SFC handling and `chrome87` production target |

## Non-goals for this slice

No API gateway, authentication, SQLite, Home Assistant, IPTV, media playback, downloads, emulator, game streaming, remote desktop, or IPK packaging. Keep those boundaries in the existing proposal and roadmap until the shell is established.

