import assert from 'node:assert/strict'
import { test } from 'node:test'
import { defaultEcosystem, parseEcosystemStatus, parseMetrics } from '../src/composables/useMission'

const now = Date.parse('2026-12-14T20:00:00Z')
const metrics = { cpu: 24.8, memory: 48.4, storage: 62.2, downMbps: 184.5, upMbps: 56.25 }
const sample = { ...metrics, checkedAt: new Date(now).toISOString() }

test('parses a complete Mission sample and preserves null readings', () => {
  assert.deepEqual(parseMetrics(sample, now), { metrics, timestamp: now })
  const empty = { cpu: null, memory: null, storage: null, downMbps: null, upMbps: null }
  assert.deepEqual(parseMetrics({ ...sample, ...empty }, now), { metrics: empty, timestamp: now })
  assert.deepEqual(parseMetrics({ ...sample, downMbps: null }, now), {
    metrics: { ...metrics, downMbps: null }, timestamp: now,
  })
})

test('rejects samples more than a minute old or ahead of the local clock', () => {
  for (const offset of [-60_000, 60_000]) {
    assert.deepEqual(parseMetrics(sample, now + offset), { metrics, timestamp: now })
  }
  for (const offset of [-60_001, 60_001]) {
    assert.equal(parseMetrics(sample, now + offset), null)
  }
})

test('rejects missing or malformed timestamps and invalid readings', () => {
  for (const invalid of [null, undefined, {}, { ...sample, checkedAt: now }, { ...sample, checkedAt: 'not a date' }]) {
    assert.equal(parseMetrics(invalid, now), null)
  }
  for (const field of Object.keys(metrics)) {
    for (const value of [undefined, '25', false, NaN, Infinity, -Infinity]) {
      assert.equal(parseMetrics({ ...sample, [field]: value }, now), null, `${field} = ${String(value)}`)
    }
  }
})

test('limits utilisation to 0–100 and allows nonnegative throughput above 100 Mbps', () => {
  const bounds = { cpu: 0, memory: 100, storage: 100, downMbps: 0, upMbps: 1000 }
  assert.deepEqual(parseMetrics({ ...sample, ...bounds }, now), { metrics: bounds, timestamp: now })
  for (const field of Object.keys(metrics)) {
    assert.equal(parseMetrics({ ...sample, [field]: -0.01 }, now), null, field)
  }
  for (const field of ['cpu', 'memory', 'storage']) {
    assert.equal(parseMetrics({ ...sample, [field]: 100.01 }, now), null, field)
  }
})

test('parseEcosystemStatus returns safe defaults when payload is absent or malformed', () => {
  assert.deepEqual(parseEcosystemStatus(null, now), defaultEcosystem())
  assert.deepEqual(parseEcosystemStatus('bad', now), defaultEcosystem())
})

test('parseEcosystemStatus extracts ecosystem nodes, DevSwarm counts, and decision tones', () => {
  const payload = {
    mode: 'live',
    services: [
      { id: 'home-assistant', name: 'Home Assistant', state: 'available', detail: '12 entities' },
    ],
    recentActivity: [
      { id: 'd1', label: 'DevSwarm Run #7 · needs_review', source: 'devswarm' },
      { id: 'd2', label: 'Front Door · ring', source: 'doorbell' },
      { id: 'd3', label: 'Media · Quiet Orbit', source: 'library' },
      { id: 'd4', label: 'Task · running', source: 'devswarm' },
      { id: 'd5', label: 'Ignored fifth item', source: 'devswarm' },
    ],
    integrations: {
      nas: { state: 'available', detail: 'Alt-F NAS reachable' },
      sunshine: { state: 'offline', detail: 'Offline' },
      doorbell: { state: 'ringing', lastEvent: { type: 'ring' } },
      devswarm: {
        state: 'available',
        detail: '2 running · 1 review',
        summary: {
          emergency_stop: true,
          checked_at: new Date(now - 60_000).toISOString(),
          counts: { running: 2, queued: 3, needs_review: 1, blocked: 0, done_today: 4 },
        },
      },
    },
  }
  const eco = parseEcosystemStatus(payload, now)
  assert.equal(eco.mode, 'live')
  assert.deepEqual(eco.nas, { state: 'available', detail: 'Alt-F NAS reachable' })
  assert.deepEqual(eco.sunshine, { state: 'offline', detail: 'Offline' })
  assert.deepEqual(eco.iot, { state: 'available', detail: '12 entities' })
  assert.equal(eco.doorbell.ringing, true)
  assert.equal(eco.devswarm.emergencyStop, true)
  assert.equal(eco.devswarm.stale, false)
  assert.deepEqual(eco.devswarm.counts, { running: 2, queued: 3, needsReview: 1, blocked: 0, doneToday: 4 })
  assert.equal(eco.decisions.length, 4)
  assert.deepEqual(eco.decisions.map((d) => d.tone), ['review', 'alert', 'idle', 'active'])
})

test('the Mission doorbell stops ringing with the ring, and never looks online before it is set up', () => {
  const door = (doorbell: object) => parseEcosystemStatus({ integrations: { doorbell } }).doorbell
  const ring = { lastEvent: { type: 'ring' } }
  assert.deepEqual(door({ mode: 'eufy', state: 'ringing', ...ring }), { state: 'available', detail: 'Ring detected', ringing: true })
  assert.deepEqual(door({ mode: 'eufy', state: 'sleeping', ...ring }), { state: 'available', detail: 'Last: ring', ringing: false })
  assert.deepEqual(door({ mode: 'unset', state: 'offline' }), { state: 'unknown', detail: 'Not set up', ringing: false })
  assert.deepEqual(door({ mode: 'mock', state: 'sleeping' }), { state: 'available', detail: 'Demo · Standby', ringing: false })
})
