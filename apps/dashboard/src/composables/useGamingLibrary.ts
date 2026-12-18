import { onBeforeUnmount, ref } from 'vue'
import {
  emptyCatalog,
  MOONLIGHT_APP_ID,
  normalizeCatalog,
  runLaunch,
  type Game,
  type GamingCatalog,
  type LaunchPhase,
  type RunningGame,
} from '../data/gaming'
import { launchWebOsApp } from '../services/webos'
import { useGatewayAuthStore } from '../stores/gatewayAuth'

// Loads the gateway's game catalogue and drives one launch at a time. A launch asks the gateway
// to check (and if configured, wake) the PC, then opens Moonlight TV with the returned host and
// app IDs. Moonlight starts the game on the PC and plays the stream with the TV's own decoder.

export type { LaunchPhase }

export function useGamingLibrary() {
  const auth = useGatewayAuthStore()
  const catalog = ref<GamingCatalog>(emptyCatalog)
  const loaded = ref(false)
  const art = ref<Record<string, string>>({})
  const phase = ref<LaunchPhase>('idle')
  const message = ref('')
  const activeGameId = ref<string | null>(null)
  const runningGame = ref<RunningGame | null>(null)
  const artLoading = new Set<string>()
  let alive = true
  let launchRun = 0

  function headers(extra: Record<string, string> = {}) {
    return { Accept: 'application/json', ...auth.authHeaders(), 'X-Nexus-Playback': '1', ...extra }
  }

  async function request(path: string, init: RequestInit = {}, timeoutMs = 8000) {
    const controller = new AbortController()
    const timer = setTimeout(() => controller.abort(), timeoutMs)
    try {
      return await fetch(auth.apiUrl(path), { ...init, signal: controller.signal, cache: 'no-store' })
    } finally {
      clearTimeout(timer)
    }
  }

  async function loadArt(game: Game) {
    if (!game.hasArt || art.value[game.id] || artLoading.has(game.id)) return
    artLoading.add(game.id)
    try {
      const res = await request(`/api/v1/gaming/art/${game.id}`, { headers: headers() }, 10000)
      if (!res.ok) return
      const blob = await res.blob()
      if (!alive || !blob.type.startsWith('image/')) return
      art.value = { ...art.value, [game.id]: URL.createObjectURL(blob) }
    } catch {
      // Art is optional; the tile keeps its lettered placeholder.
    } finally {
      artLoading.delete(game.id)
    }
  }

  // Release art for games that left the catalogue.
  function pruneArt() {
    const keep = new Set(catalog.value.games.filter(game => game.hasArt).map(game => game.id))
    const next: Record<string, string> = {}
    for (const [id, url] of Object.entries(art.value)) {
      if (keep.has(id)) next[id] = url
      else URL.revokeObjectURL(url)
    }
    art.value = next
  }

  async function refresh() {
    try {
      const res = await request('/api/v1/gaming/catalog', { headers: headers() })
      if (!res.ok) throw new Error(String(res.status))
      catalog.value = normalizeCatalog(await res.json())
      pruneArt()
    } catch {
      catalog.value = { ...catalog.value, host: { state: 'unknown', currentGame: null } }
    } finally {
      loaded.value = true
    }
    for (const game of catalog.value.games) void loadArt(game)
  }

  async function launch(game: Game) {
    const run = ++launchRun
    activeGameId.value = game.id
    runningGame.value = null
    await runLaunch(game.title, {
      post: async () => {
        const res = await request('/api/v1/gaming/launch', {
          method: 'POST',
          headers: headers({ 'Content-Type': 'application/json' }),
          body: JSON.stringify({ gameId: game.id }),
        })
        return { status: res.status, body: await res.json().catch(() => null) }
      },
      openMoonlight: params => launchWebOsApp(MOONLIGHT_APP_ID, params),
      wait: ms => new Promise(resolve => setTimeout(resolve, ms)),
      now: Date.now,
      isCurrent: () => alive && run === launchRun,
      update: (nextPhase, nextMessage, running) => {
        phase.value = nextPhase
        message.value = nextMessage
        if (running !== undefined) runningGame.value = running
      },
    })
  }

  function cancel() {
    launchRun++
    phase.value = 'idle'
    message.value = ''
    activeGameId.value = null
    runningGame.value = null
  }

  onBeforeUnmount(() => {
    alive = false
    launchRun++
    for (const url of Object.values(art.value)) URL.revokeObjectURL(url)
  })

  return { catalog, loaded, art, phase, message, activeGameId, runningGame, refresh, launch, cancel }
}
