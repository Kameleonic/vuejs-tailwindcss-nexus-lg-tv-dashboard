// Gaming catalogue and launch contract (ADR 0013). The gateway owns the catalogue and checks the
// PC; this module only validates what comes back before it reaches the screen or the webOS launcher.

export const MOONLIGHT_APP_ID = 'com.limelight.webos'

const gameIdPattern = /^[a-z0-9][a-z0-9-]{0,47}$/
const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const maxGames = 200

export type HostState = 'free' | 'busy' | 'offline' | 'unconfigured' | 'unknown'

export interface Game {
  id: string
  title: string
  platform: string | null
  hasArt: boolean
}

export interface RunningGame {
  id: string | null
  title: string | null
}

export interface GamingCatalog {
  games: Game[]
  catalog: 'ok' | 'invalid' | 'unconfigured'
  host: { state: HostState; currentGame: RunningGame | null }
  canWake: boolean
}

export type LaunchOutcome =
  | { kind: 'ready'; resuming: boolean; params: { host_uuid: string; host_app_id: number } }
  | { kind: 'waking'; retryAfterSeconds: number }
  | { kind: 'busy'; currentGame: RunningGame | null; message: string }
  | { kind: 'error'; message: string }

export const emptyCatalog: GamingCatalog = Object.freeze({
  games: [],
  catalog: 'unconfigured',
  host: { state: 'unknown', currentGame: null },
  canWake: false,
}) as GamingCatalog

function text(value: unknown, max: number): string | null {
  return typeof value === 'string' && value.trim() !== '' && value.length <= max ? value : null
}

function runningGame(value: unknown): RunningGame | null {
  if (!value || typeof value !== 'object') return null
  const raw = value as Record<string, unknown>
  const id = typeof raw.id === 'string' && gameIdPattern.test(raw.id) ? raw.id : null
  return { id, title: text(raw.title, 80) }
}

/** Keeps only well-formed games and known states; anything unexpected becomes "unknown". */
export function normalizeCatalog(payload: unknown): GamingCatalog {
  if (!payload || typeof payload !== 'object') return emptyCatalog
  const raw = payload as Record<string, unknown>
  const games: Game[] = []
  const seen = new Set<string>()
  for (const entry of Array.isArray(raw.games) ? raw.games.slice(0, maxGames) : []) {
    if (!entry || typeof entry !== 'object') continue
    const game = entry as Record<string, unknown>
    const title = text(game.title, 80)
    if (typeof game.id !== 'string' || !gameIdPattern.test(game.id) || !title || seen.has(game.id)) continue
    seen.add(game.id)
    games.push({ id: game.id, title, platform: text(game.platform, 40), hasArt: game.hasArt === true })
  }
  const host = (raw.host ?? {}) as Record<string, unknown>
  const states: HostState[] = ['free', 'busy', 'offline', 'unconfigured']
  const state = states.includes(host.state as HostState) ? (host.state as HostState) : 'unknown'
  const catalog = raw.catalog === 'ok' || raw.catalog === 'invalid' ? raw.catalog : 'unconfigured'
  return {
    games,
    catalog,
    host: { state, currentGame: state === 'busy' ? runningGame(host.currentGame) : null },
    canWake: raw.canWake === true,
  }
}

/** Interprets a launch reply. Launch parameters are re-validated before they reach webOS. */
export function readLaunchOutcome(status: number, payload: unknown): LaunchOutcome {
  const raw = (payload && typeof payload === 'object' ? payload : {}) as Record<string, unknown>
  const error = (raw.error && typeof raw.error === 'object' ? raw.error : null) as Record<string, unknown> | null
  if (status === 200 && raw.status === 'ready') {
    const launch = (raw.launch ?? {}) as Record<string, unknown>
    const params = (launch.params ?? {}) as Record<string, unknown>
    const appId = params.host_app_id
    if (
      launch.appId === MOONLIGHT_APP_ID
      && typeof params.host_uuid === 'string' && uuidPattern.test(params.host_uuid)
      && typeof appId === 'number' && Number.isInteger(appId) && appId > 0 && appId <= 2147483647
    ) {
      return { kind: 'ready', resuming: raw.resuming === true, params: { host_uuid: params.host_uuid, host_app_id: appId } }
    }
    return { kind: 'error', message: 'The gateway sent an unusable launch reply.' }
  }
  if (status === 202 && raw.status === 'waking') {
    const seconds = Number(raw.retryAfterSeconds)
    return { kind: 'waking', retryAfterSeconds: Number.isFinite(seconds) ? Math.min(Math.max(seconds, 3), 60) : 15 }
  }
  const message = text(error?.message, 200) ?? 'The game could not be started.'
  if (status === 409 && error?.code === 'host_busy') {
    return { kind: 'busy', currentGame: runningGame(error.currentGame), message }
  }
  if (status === 401) return { kind: 'error', message: 'This TV is no longer paired. Pair it again in Settings.' }
  return { kind: 'error', message }
}

export function hostLabel(catalog: GamingCatalog): string {
  const { state, currentGame } = catalog.host
  if (state === 'free') return 'PC ready'
  if (state === 'busy') return currentGame?.title ? `Playing ${currentGame.title}` : 'PC busy with another app'
  if (state === 'offline') return catalog.canWake ? 'PC asleep · choosing a game wakes it' : 'PC offline'
  if (state === 'unconfigured') return 'No PC streaming host configured'
  return 'PC status unknown'
}

export type LaunchPhase = 'idle' | 'checking' | 'waking' | 'opening' | 'opened' | 'busy' | 'error'

export interface LaunchDeps {
  /** POSTs the launch request; throws when the gateway cannot be reached. */
  post: () => Promise<{ status: number; body: unknown }>
  /** Opens Moonlight TV with the validated parameters. */
  openMoonlight: (params: { host_uuid: string; host_app_id: number }) => Promise<{ ok: boolean; simulated: boolean }>
  wait: (ms: number) => Promise<void>
  now: () => number
  /** False once the user cancelled, started another launch or left the screen. */
  isCurrent: () => boolean
  update: (phase: LaunchPhase, message: string, runningGame?: RunningGame | null) => void
  wakeBudgetMs?: number
}

/**
 * One launch: ask the gateway, retry while the PC wakes (within a budget), then open Moonlight.
 * Every await is followed by an `isCurrent` check so a cancelled run never updates the screen.
 */
export async function runLaunch(title: string, deps: LaunchDeps): Promise<void> {
  const budget = deps.wakeBudgetMs ?? 120_000
  const started = deps.now()
  deps.update('checking', `Checking the PC for ${title}…`)
  for (;;) {
    let reply: { status: number; body: unknown }
    try {
      reply = await deps.post()
    } catch {
      if (deps.isCurrent()) deps.update('error', 'The Nexus gateway did not respond.')
      return
    }
    if (!deps.isCurrent()) return
    const outcome = readLaunchOutcome(reply.status, reply.body)
    if (outcome.kind === 'waking') {
      if (deps.now() - started > budget) {
        deps.update('error', 'The PC did not wake up. Check it is plugged in and Wake-on-LAN is enabled.')
        return
      }
      deps.update('waking', `Waking the PC for ${title}…`)
      await deps.wait(outcome.retryAfterSeconds * 1000)
      if (!deps.isCurrent()) return
      continue
    }
    if (outcome.kind === 'busy') {
      const running = outcome.currentGame
      deps.update(
        'busy',
        running?.title ? `${running.title} is still running on the PC. Resume it, or quit it in Moonlight first.` : outcome.message,
        running,
      )
      return
    }
    if (outcome.kind === 'error') {
      deps.update('error', outcome.message)
      return
    }
    deps.update('opening', `${outcome.resuming ? 'Resuming' : 'Starting'} ${title} in Moonlight…`)
    const result = await deps.openMoonlight(outcome.params)
    if (!deps.isCurrent()) return
    if (result.simulated) deps.update('opened', `Browser preview: on the TV this opens Moonlight and starts ${title}.`)
    else if (result.ok) deps.update('opened', `Opened ${title} in Moonlight.`)
    else deps.update('error', 'Moonlight could not be opened. Check it is installed on this TV.')
    return
  }
}
