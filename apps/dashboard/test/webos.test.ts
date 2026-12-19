import assert from 'node:assert/strict'
import { test } from 'node:test'
import { isWebOsRuntime, launchWebOsApp, type PalmServiceBridgeLike, type WebOsWindowLike } from '../src/services/webos'

function fakeBridge(reply: string | null, calls: Array<{ uri: string; payload: unknown }>) {
  return class implements PalmServiceBridgeLike {
    onservicecallback: ((message: string) => void) | null = null
    call(uri: string, payload: string) {
      calls.push({ uri, payload: JSON.parse(payload) })
      if (reply !== null) queueMicrotask(() => this.onservicecallback?.(reply))
    }
  }
}

test('launches through the built-in PalmServiceBridge when webOSTV.js is absent', async () => {
  const calls: Array<{ uri: string; payload: unknown }> = []
  const win: WebOsWindowLike = { PalmServiceBridge: fakeBridge('{"returnValue":true}', calls) }
  assert.equal(isWebOsRuntime(win), true)
  const result = await launchWebOsApp('com.limelight.webos', { host_uuid: 'u', host_app_id: 7 }, win)
  assert.deepEqual(result, { ok: true, simulated: false, appId: 'com.limelight.webos', message: 'Launched com.limelight.webos.' })
  assert.deepEqual(calls, [{ uri: 'luna://com.webos.applicationManager/launch', payload: { id: 'com.limelight.webos', params: { host_uuid: 'u', host_app_id: 7 } } }])
})

test('reports a bridge failure with the TV error text', async () => {
  const win: WebOsWindowLike = { PalmServiceBridge: fakeBridge('{"returnValue":false,"errorCode":-101,"errorText":"App not found"}', []) }
  const result = await launchWebOsApp('com.limelight.webos', undefined, win)
  assert.equal(result.ok, false)
  assert.equal(result.simulated, false)
  assert.equal(result.message, 'App not found')
})

test('treats an unreadable reply as a failure', async () => {
  const result = await launchWebOsApp('x', undefined, { PalmServiceBridge: fakeBridge('not json', []) })
  assert.equal(result.ok, false)
  assert.equal(result.message, 'Unreadable reply from the TV.')
})

test('prefers webOS.service and still previews in a desktop browser', async () => {
  let used = ''
  const win: WebOsWindowLike = {
    webOS: { service: { request: (uri, o) => { used = uri; o.onSuccess?.({}) } } },
    PalmServiceBridge: fakeBridge(null, []),
  }
  assert.equal((await launchWebOsApp('netflix', undefined, win)).ok, true)
  assert.equal(used, 'luna://com.webos.applicationManager/launch')
  const preview = await launchWebOsApp('netflix', undefined, {})
  assert.equal(preview.simulated, true)
  assert.equal(isWebOsRuntime({}), false)
})
