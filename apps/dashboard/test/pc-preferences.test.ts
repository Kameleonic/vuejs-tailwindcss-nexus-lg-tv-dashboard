import assert from 'node:assert/strict'
import { test, type TestContext } from 'node:test'
import { readPcPreferences, resetPcPreferences, savePcPreferences, type PcPreferences } from '../src/data/pcPreferences'

const defaults = { preferred: 'moonlight', showGuide: true }

function installStorage(t: TestContext, storage: Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>) {
  const original = Object.getOwnPropertyDescriptor(globalThis, 'localStorage')
  Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: storage })
  t.after(() => {
    if (original) Object.defineProperty(globalThis, 'localStorage', original)
    else Reflect.deleteProperty(globalThis, 'localStorage')
  })
}

function memoryStorage(t: TestContext) {
  const records = new Map<string, string>()
  installStorage(t, {
    getItem: key => records.get(key) ?? null,
    setItem: (key, value) => { records.set(key, value) },
    removeItem: key => { records.delete(key) },
  })
  return records
}

test('Gaming and Desktop store and reset their preferences independently', t => {
  memoryStorage(t)
  const gaming: PcPreferences = { preferred: 'hdmi1', showGuide: false }
  const desktop: PcPreferences = { preferred: 'hdmi2', showGuide: true }
  assert.deepEqual(readPcPreferences('gaming'), defaults)
  assert.deepEqual(readPcPreferences('desktop'), defaults)
  assert.equal(savePcPreferences('gaming', gaming), true)
  assert.equal(savePcPreferences('desktop', desktop), true)
  assert.deepEqual(readPcPreferences('gaming'), gaming)
  assert.deepEqual(readPcPreferences('desktop'), desktop)
  assert.equal(resetPcPreferences('gaming'), true)
  assert.deepEqual(readPcPreferences('gaming'), defaults)
  assert.deepEqual(readPcPreferences('desktop'), desktop)
})

test('validates stored fields and rejects invalid writes without deleting saved choices', t => {
  const records = memoryStorage(t)
  assert.equal(savePcPreferences('gaming', { preferred: 'hdmi1', showGuide: false }), true)
  const [key] = records.keys()
  const before = records.get(key)
  for (const invalid of [null, { preferred: 'other', showGuide: true }, { preferred: 'hdmi2', showGuide: 'false' }]) {
    assert.equal(savePcPreferences('gaming', invalid as PcPreferences), false)
    assert.equal(records.get(key), before)
  }
  records.set(key, '{"preferred":"other","showGuide":false}')
  assert.deepEqual(readPcPreferences('gaming'), { ...defaults, showGuide: false })
  records.set(key, '{"preferred":"hdmi2","showGuide":0}')
  assert.deepEqual(readPcPreferences('gaming'), { ...defaults, preferred: 'hdmi2' })
  records.set(key, '{broken json')
  assert.deepEqual(readPcPreferences('gaming'), defaults)
})

test('uses defaults or reports failure when storage is unavailable', t => {
  function unavailable(): never { throw new Error('Storage unavailable') }
  installStorage(t, { getItem: unavailable, setItem: unavailable, removeItem: unavailable })
  assert.deepEqual(readPcPreferences('desktop'), defaults)
  assert.equal(savePcPreferences('desktop', { preferred: 'hdmi2', showGuide: false }), false)
  assert.equal(resetPcPreferences('desktop'), false)
})
