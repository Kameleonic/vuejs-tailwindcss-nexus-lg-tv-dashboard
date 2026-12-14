import assert from 'node:assert/strict'
import { test } from 'node:test'
import { parseMetrics } from '../src/composables/useMission'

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
