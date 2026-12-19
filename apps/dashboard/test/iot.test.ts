import { strict as assert } from 'node:assert'
import { test } from 'node:test'
import { cycleState, devicePhaseLabel, readIotDevices } from '../src/data/iot'

const beko = {
  id: 'beko-washer-dryer', name: 'Beko washer-dryer', kind: 'washer_dryer', room: null,
  online: true, stale: false, state: 'finished', updated_at: '2026-12-19T19:42:00Z',
  attributes: { phase: 'Washing', remaining_min: 0, door_locked: false },
}

test('normalizes an expandable IoT collection and preserves valid zero and false readings', () => {
  const lamp = { id: 'lamp', name: 'Lamp', kind: 'light', online: true, stale: false, state: 'on' }
  const result = readIotDevices({ configured: true, devices: [beko, lamp] })
  assert.ok(result)
  assert.equal(result.devices.length, 2)
  assert.equal(result.devices[0].attributes.remaining_min, 0)
  assert.equal(result.devices[0].attributes.door_locked, false)
  assert.equal(result.devices[1].attributes.remaining_min, null)
  assert.equal(cycleState(result.devices[0]), 'complete')
  assert.equal(cycleState({ ...result.devices[0], state: 'on' }), 'active')
  const washing = { ...result.devices[0], state: 'washing', attributes: { ...result.devices[0].attributes, phase: 'Finished' } }
  assert.equal(cycleState(washing), 'active')
  assert.equal(devicePhaseLabel(washing), 'Washing')
  assert.equal(cycleState(result.devices[1]), null)
})

test('ignores missing times and completion from stale or offline devices', () => {
  const result = readIotDevices({ configured: true, devices: [
    { ...beko, stale: true, attributes: { remaining_min: '0' } },
    { ...beko, id: 'other', online: false },
  ] })
  assert.ok(result)
  assert.equal(result.devices[0].attributes.remaining_min, null)
  assert.ok(result.devices.every((device) => cycleState(device) === null))
  assert.equal(readIotDevices({ configured: true, devices: [beko, beko] }), null)
})
