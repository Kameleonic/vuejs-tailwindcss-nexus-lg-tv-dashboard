import assert from 'node:assert/strict';
import { Readable } from 'node:stream';
import { test } from 'node:test';
import { createDeviceService } from '../src/devices.mjs';
import { createGatewayServer } from '../src/server.mjs';

const washer = {
  id: 'beko-washer-dryer', name: 'Beko washer-dryer', kind: 'washer_dryer', room: 'Utility room',
  entities: {
    state: 'sensor.example_washer_state', programme: 'sensor.example_washer_programme',
    remaining_min: 'sensor.example_washer_minutes', door_locked: 'binary_sensor.example_washer_locked',
  },
};
const token = 'test-ha-token';
const start = Date.parse('2025-01-01T12:00:00Z');
const env = (devices = [washer]) => ({
  NEXUS_IOT_DEVICES_JSON: JSON.stringify(devices), NEXUS_HOME_ASSISTANT_TOKEN: token,
});

function stateResponse(entity_id, state, timestamp = start) {
  return Response.json({ entity_id, state, last_reported: new Date(timestamp).toISOString(),
    attributes: { extra: 'private data withheld' } });
}

test('reads only explicitly mapped states, deduplicates polls and accepts another device', async () => {
  const values = { [washer.entities.state]: 'Washing', [washer.entities.programme]: 'Cotton 40°',
    [washer.entities.remaining_min]: '37.5', [washer.entities.door_locked]: 'on', 'switch.example_lamp': 'on' };
  const requested = [];
  const service = createDeviceService({
    env: env([washer, { id: 'lamp', name: 'Lamp', kind: 'light', entities: { state: 'switch.example_lamp' } }]),
    now: () => start,
    fetchImpl: async (url, request) => {
      const path = new URL(url);
      assert.equal(path.origin, 'http://127.0.0.1:8123');
      assert.equal(request.headers.Authorization, `Bearer ${token}`);
      assert.equal(request.method, 'GET');
      assert.equal(request.redirect, 'error');
      assert.match(path.pathname, /^\/api\/states\//);
      const entity = path.pathname.slice('/api/states/'.length);
      requested.push(entity);
      assert.ok(Object.hasOwn(values, entity));
      return stateResponse(entity, values[entity]);
    },
  });
  const [first, second] = await Promise.all([service.list(), service.list()]);
  assert.deepEqual(first, second);
  await service.list();
  assert.deepEqual(requested.sort(), Object.keys(values).sort());
  assert.equal(first.configured, true);
  assert.deepEqual(first.devices.map(({ id, state }) => ({ id, state })), [
    { id: 'beko-washer-dryer', state: 'washing' }, { id: 'lamp', state: 'on' },
  ]);
  assert.deepEqual(first.devices[0].attributes, {
    programme: 'Cotton 40°', phase: null, remaining_min: 38, door_locked: true, error: null,
  });
  assert.equal(JSON.stringify(first).includes('private data'), false);
  assert.equal(JSON.stringify(first).includes(token), false);
});

test('keeps unknown, stale and offline readings distinct and does not fabricate values', async () => {
  let current = start;
  let sourceTime = start;
  let status = 'Cycle complete';
  const service = createDeviceService({
    env: env(), now: () => current,
    fetchImpl: async (url) => {
      const entity = url.split('/').at(-1);
      return status === null ? new Response(null, { status: 401 }) : stateResponse(
        entity, entity === washer.entities.state ? status : 'unknown', sourceTime,
      );
    },
  });
  const read = async () => (await service.list()).devices[0];
  const fresh = await read();
  assert.equal(fresh.state, 'finished');
  assert.equal(fresh.attributes.remaining_min, null);
  assert.equal(fresh.attributes.door_locked, null);
  current += 120_000;
  const stale = await read();
  assert.equal(stale.online, true);
  assert.equal(stale.stale, true);
  assert.equal(stale.state, 'unknown');
  status = null;
  current += 10_000;
  const offline = await read();
  assert.equal(offline.online, false);
  assert.equal(offline.stale, true);
  assert.equal(offline.updated_at, new Date(start).toISOString());
  assert.deepEqual(offline.attributes, fresh.attributes);
  status = 'Washing';
  sourceTime = current += 10_000;
  assert.equal((await read()).stale, false);
});

test('fails closed for malformed or unconfigured device mappings', async () => {
  for (const input of [{}, { ...env(), NEXUS_HOME_ASSISTANT_TOKEN: '' }, env([washer, washer]),
    env([{ ...washer, entities: { state: 'sensor.any/../config' } }])]) {
    let calls = 0;
    const service = createDeviceService({ env: input, fetchImpl: async () => { calls++; } });
    assert.deepEqual(await service.list(), { configured: false, devices: [] });
    assert.equal(calls, 0);
  }
});

test('checks each mapped observation independently before displaying it', async () => {
  const service = createDeviceService({ env: env(), now: () => start,
    fetchImpl: async (url) => {
      const entity = url.split('/').at(-1);
      if (entity === washer.entities.state) return stateResponse(entity, 'Washing');
      if (entity === washer.entities.remaining_min) return stateResponse(entity, '38', start - 120_000);
      if (entity === washer.entities.programme) return Response.json({ entity_id: entity, state: 'Cotton' });
      return stateResponse(entity, 'on', start + 60_000);
    },
  });
  const { devices: [device] } = await service.list();
  assert.equal(device.state, 'washing');
  assert.deepEqual(device.attributes, {
    programme: null, phase: null, remaining_min: null, door_locked: null, error: null,
  });
});

test('applies the paired gateway policy and exposes only the read route', async () => {
  const server = createGatewayServer({ env: {}, lanAuthRequired: true, iptvRefresh: false, isLoopbackCheck: () => true });
  function request(path, { method = 'GET', headers = {}, body } = {}) {
    const req = Object.assign(Readable.from(body ? [Buffer.from(JSON.stringify(body))] : []), {
      url: `/api/v1/${path}`, method, headers,
    });
    return new Promise((resolve) => {
      const response = {};
      server.emit('request', req, {
        writeHead(status, headers) { Object.assign(response, { status, headers }); },
        end(payload) { resolve({ ...response, body: JSON.parse(payload) }); },
      });
    });
  }
  assert.equal((await request('devices')).status, 401);
  const { body: { pin } } = await request('pair/start', { method: 'POST' });
  const { body: { token: pairedToken } } = await request('pair/claim', { method: 'POST', body: { pin, deviceName: 'Test TV' } });
  assert.ok(pairedToken);
  assert.equal((await request(`devices?token=${pairedToken}`)).status, 401);
  const headers = { authorization: `Bearer ${pairedToken}` };
  const result = await request('devices', { headers });
  assert.equal(result.status, 200);
  assert.equal(result.headers['Cache-Control'], 'no-store');
  assert.deepEqual(result.body, { configured: false, devices: [] });
  assert.equal((await request('devices', { method: 'POST', headers })).status, 405);
});
