import assert from 'node:assert/strict'
import { test } from 'node:test'
import { emptyCatalog, hostLabel, MOONLIGHT_APP_ID, normalizeCatalog, readLaunchOutcome, runLaunch } from '../src/data/gaming'

const uuid = '0f1e2d3c-4b5a-6978-8796-a5b4c3d2e1f0'

test('catalogue keeps well-formed games and known host states only', () => {
  const catalog = normalizeCatalog({
    catalog: 'ok',
    canWake: true,
    host: { state: 'busy', currentGame: { id: 'elden-ring', title: 'Elden Ring' } },
    games: [
      { id: 'hades-2', title: 'Hades II', platform: 'Steam', hasArt: true },
      { id: 'hades-2', title: 'Duplicate' },
      { id: 'Bad ID', title: 'x' },
      { id: 'no-title' },
      { id: 'long', title: 'x'.repeat(81) },
      null,
    ],
  })
  assert.deepEqual(catalog.games, [{ id: 'hades-2', title: 'Hades II', platform: 'Steam', hasArt: true }])
  assert.deepEqual(catalog.host, { state: 'busy', currentGame: { id: 'elden-ring', title: 'Elden Ring' } })
  assert.equal(catalog.canWake, true)
  assert.equal(normalizeCatalog({ host: { state: 'hacked' } }).host.state, 'unknown')
  assert.equal(normalizeCatalog(null), emptyCatalog)
})

test('launch replies become ready, waking, busy or error outcomes', () => {
  const ready = readLaunchOutcome(200, {
    status: 'ready',
    resuming: false,
    launch: { appId: MOONLIGHT_APP_ID, params: { host_uuid: uuid, host_app_id: 525381883 } },
  })
  assert.deepEqual(ready, { kind: 'ready', resuming: false, params: { host_uuid: uuid, host_app_id: 525381883 } })

  assert.deepEqual(readLaunchOutcome(202, { status: 'waking', retryAfterSeconds: 15 }), { kind: 'waking', retryAfterSeconds: 15 })
  assert.equal((readLaunchOutcome(202, { status: 'waking', retryAfterSeconds: 9999 }) as { retryAfterSeconds: number }).retryAfterSeconds, 60)

  const busy = readLaunchOutcome(409, { error: { code: 'host_busy', message: 'Busy', currentGame: { id: 'elden-ring', title: 'Elden Ring' } } })
  assert.deepEqual(busy, { kind: 'busy', currentGame: { id: 'elden-ring', title: 'Elden Ring' }, message: 'Busy' })

  assert.deepEqual(readLaunchOutcome(503, { error: { code: 'host_offline', message: 'The PC streaming host is offline.' } }), {
    kind: 'error', message: 'The PC streaming host is offline.',
  })
  assert.match((readLaunchOutcome(401, {}) as { message: string }).message, /no longer paired/)
})

test('launch parameters are re-validated before they reach webOS', () => {
  const bad = [
    { appId: 'com.evil.app', params: { host_uuid: uuid, host_app_id: 1 } },
    { appId: MOONLIGHT_APP_ID, params: { host_uuid: 'x', host_app_id: 1 } },
    { appId: MOONLIGHT_APP_ID, params: { host_uuid: uuid, host_app_id: '1' } },
    { appId: MOONLIGHT_APP_ID, params: { host_uuid: uuid, host_app_id: 0 } },
    { appId: MOONLIGHT_APP_ID, params: { host_uuid: uuid, host_app_id: 2 ** 31 } },
  ]
  for (const launch of bad) assert.equal(readLaunchOutcome(200, { status: 'ready', launch }).kind, 'error', JSON.stringify(launch))
})

test('host label explains each state in plain words', () => {
  const base = { games: [], catalog: 'ok' as const, canWake: false }
  assert.equal(hostLabel({ ...base, host: { state: 'free', currentGame: null } }), 'PC ready')
  assert.equal(hostLabel({ ...base, host: { state: 'busy', currentGame: { id: 'x', title: 'Hades II' } } }), 'Playing Hades II')
  assert.equal(hostLabel({ ...base, canWake: true, host: { state: 'offline', currentGame: null } }), 'PC asleep · choosing a game wakes it')
  assert.equal(hostLabel({ ...base, host: { state: 'offline', currentGame: null } }), 'PC offline')
})

const ready = { status: 'ready', resuming: false, launch: { appId: MOONLIGHT_APP_ID, params: { host_uuid: uuid, host_app_id: 7 } } }

function harness(replies: Array<{ status: number; body: unknown } | Error>, options: { open?: { ok: boolean; simulated: boolean }; budget?: number } = {}) {
  const updates: Array<[string, string]> = []
  const opened: unknown[] = []
  const waits: number[] = []
  let clock = 0
  let current = true
  const deps = {
    post: async () => {
      const next = replies.shift()
      if (!next || next instanceof Error) throw next ?? new Error('no reply')
      return next
    },
    openMoonlight: async (params: unknown) => { opened.push(params); return options.open ?? { ok: true, simulated: false } },
    wait: async (ms: number) => { waits.push(ms); clock += ms },
    now: () => clock,
    isCurrent: () => current,
    update: (phase: string, message: string) => { updates.push([phase, message]) },
    wakeBudgetMs: options.budget,
  }
  return { deps, updates, opened, waits, cancel: () => { current = false } }
}

test('launch opens Moonlight with validated parameters', async () => {
  const h = harness([{ status: 200, body: ready }])
  await runLaunch('Hades II', h.deps)
  assert.deepEqual(h.opened, [{ host_uuid: uuid, host_app_id: 7 }])
  assert.deepEqual(h.updates.map(u => u[0]), ['checking', 'opening', 'opened'])
})

test('launch retries while the PC wakes, then starts the game', async () => {
  const waking = { status: 202, body: { status: 'waking', retryAfterSeconds: 15 } }
  const h = harness([waking, waking, { status: 200, body: ready }])
  await runLaunch('Hades II', h.deps)
  assert.deepEqual(h.waits, [15000, 15000])
  assert.deepEqual(h.updates.map(u => u[0]), ['checking', 'waking', 'waking', 'opening', 'opened'])
})

test('launch gives up when the PC does not wake within the budget', async () => {
  const waking = { status: 202, body: { status: 'waking', retryAfterSeconds: 15 } }
  const h = harness(Array.from({ length: 20 }, () => waking), { budget: 30_000 })
  await runLaunch('Hades II', h.deps)
  assert.equal(h.opened.length, 0)
  assert.equal(h.waits.length, 3)
  assert.match(h.updates.at(-1)![1], /did not wake/)
})

test('a cancelled launch stops after the current wait and opens nothing', async () => {
  const waking = { status: 202, body: { status: 'waking', retryAfterSeconds: 15 } }
  const h = harness([waking, { status: 200, body: ready }])
  const wait = h.deps.wait
  h.deps.wait = async (ms: number) => { await wait(ms); h.cancel() }
  await runLaunch('Hades II', h.deps)
  assert.equal(h.opened.length, 0)
  assert.deepEqual(h.updates.map(u => u[0]), ['checking', 'waking'])
})

test('launch reports busy, gateway failure, Moonlight failure and browser preview', async () => {
  const busy = harness([{ status: 409, body: { error: { code: 'host_busy', message: 'Busy', currentGame: { id: 'x', title: 'Elden Ring' } } } }])
  await runLaunch('Hades II', busy.deps)
  assert.deepEqual(busy.updates.at(-1), ['busy', 'Elden Ring is still running on the PC. Resume it, or quit it in Moonlight first.'])

  const offline = harness([new Error('network')])
  await runLaunch('Hades II', offline.deps)
  assert.deepEqual(offline.updates.at(-1), ['error', 'The Nexus gateway did not respond.'])

  const noMoonlight = harness([{ status: 200, body: ready }], { open: { ok: false, simulated: false } })
  await runLaunch('Hades II', noMoonlight.deps)
  assert.match(noMoonlight.updates.at(-1)![1], /could not be opened/)

  const preview = harness([{ status: 200, body: ready }], { open: { ok: false, simulated: true } })
  await runLaunch('Hades II', preview.deps)
  assert.equal(preview.updates.at(-1)![0], 'opened')
})
