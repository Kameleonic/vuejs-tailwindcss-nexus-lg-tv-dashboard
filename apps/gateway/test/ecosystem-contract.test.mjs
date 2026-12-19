// ECO-05 mock contract tests. No credentials, hardware, or live service.
// Fixtures live with the producer in dev-swarm-os; they are read from the sibling checkout
// unless NEXUS_CONTRACT_DIR points elsewhere. Tests marked `todo` pin the contract's desired
// behaviour where the consumer does not yet meet it; they report the gap without failing the suite.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, it } from 'node:test';
import { probeDevSwarm } from '../src/adapters.mjs';
import { createGatewayServer, listenOnLoopback } from '../src/server.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const contractDir = process.env.NEXUS_CONTRACT_DIR
  ? path.resolve(process.env.NEXUS_CONTRACT_DIR)
  : path.resolve(here, '../../../../dev-swarm-os/docs/ecosystem');
const manifest = JSON.parse(fs.readFileSync(path.join(contractDir, 'contracts.json'), 'utf8'));
const fixtureDir = path.join(contractDir, manifest.fixtures.replace('docs/ecosystem/', ''));

function fixture(name) {
  return JSON.parse(fs.readFileSync(path.join(fixtureDir, `${name}.json`), 'utf8'));
}

function fakeFetch(body, status = 200) {
  return async () => new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

async function probe(name, status = 200) {
  const body = fixture(name);
  return probeDevSwarm({
    rawUrl: 'http://127.0.0.1:8000',
    token: 'test-token-not-real',
    fetchImpl: fakeFetch(body, status),
  });
}

const FORBIDDEN_KEYS = ['repo_path', 'task_summary', 'prompt', 'diff', 'token', 'email', 'title', 'secret'];

function keysDeep(value, out = []) {
  if (Array.isArray(value)) value.forEach((item) => keysDeep(item, out));
  else if (value && typeof value === 'object') {
    for (const [k, v] of Object.entries(value)) {
      out.push(k);
      keysDeep(v, out);
    }
  }
  return out;
}

describe('nexus-summary contract: producer fixtures match the manifest', () => {
  it('declares a contract version and a drift policy', () => {
    assert.equal(manifest.contract, 'nexus-summary');
    assert.equal(manifest.contract_version, '1');
    assert.ok(manifest.drift_policy.missing_counts.includes('unknown'));
  });

  it('lists every field the consumer reads in the producer field list', () => {
    for (const field of manifest.consumer.summary_fields) {
      assert.ok(manifest.summary_fields.includes(field), `${field} missing from summary_fields`);
    }
  });

  it('healthy fixture has exactly the manifest top-level, count, and activity fields', () => {
    const body = fixture('healthy');
    assert.deepEqual(Object.keys(body).sort(), [...manifest.summary_fields].sort());
    assert.deepEqual(Object.keys(body.counts).sort(), [...manifest.count_fields].sort());
    for (const item of body.recent_activity) {
      assert.deepEqual(Object.keys(item).sort(), [...manifest.activity_fields].sort());
    }
  });

  it('no producer fixture carries a sensitive key', () => {
    for (const name of ['healthy', 'emergency_stop', 'empty', 'stale', 'additive_field']) {
      const keys = keysDeep(fixture(name));
      for (const forbidden of FORBIDDEN_KEYS) {
        assert.equal(keys.includes(forbidden), false, `${name} carries ${forbidden}`);
      }
    }
  });
});

describe('nexus-summary consumer behaviour on source-shaped responses', () => {
  it('maps a healthy summary to available with counts and redacted activity', async () => {
    const result = await probe('healthy');
    assert.equal(result.state, 'available');
    assert.deepEqual(result.summary.counts, fixture('healthy').counts);
    assert.equal(result.summary.recent_activity.length, 2);
    assert.equal(result.summary.emergency_stop, false);
    assert.equal(JSON.stringify(result).includes('repo_path'), false);
  });

  it('carries emergency stop through', async () => {
    const result = await probe('emergency_stop');
    assert.equal(result.state, 'available');
    assert.equal(result.summary.emergency_stop, true);
  });

  it('keeps an empty queue as zero activity rather than an error', async () => {
    const result = await probe('empty');
    assert.equal(result.state, 'available');
    assert.deepEqual(result.summary.recent_activity, []);
  });

  it('ignores additive fields without changing existing meanings', async () => {
    const result = await probe('additive_field');
    assert.equal(result.state, 'available');
    assert.equal(result.summary.counts.running, 1);
    assert.equal(result.summary.counts.queued, 2);
    assert.equal(result.summary.recent_activity.length, 1);
  });

  it('reports a 401 from the producer as offline with a token detail', async () => {
    const result = await probe('http_unauthorized', 401);
    assert.equal(result.state, 'offline');
    assert.equal(result.detail, 'Token rejected');
  });

  it('reports a 503 from the producer as unknown, disabled', async () => {
    const result = await probe('http_not_configured', 503);
    assert.equal(result.state, 'unknown');
    assert.equal(result.detail, 'Summary endpoint disabled');
  });

  it('reports other HTTP failures as offline with the status', async () => {
    const result = await probeDevSwarm({
      rawUrl: 'http://127.0.0.1:8000',
      fetchImpl: fakeFetch({}, 500),
    });
    assert.equal(result.state, 'offline');
    assert.equal(result.detail, 'HTTP 500');
  });

  it('reports a network failure as offline and unreachable', async () => {
    const result = await probeDevSwarm({
      rawUrl: 'http://127.0.0.1:8000',
      fetchImpl: async () => {
        throw new TypeError('fetch failed');
      },
    });
    assert.equal(result.state, 'offline');
    assert.equal(result.detail, 'Unreachable');
  });

  it('reports the summary as stale when checked_at is more than 120 seconds old', { todo: 'consumer does not check checked_at' }, async () => {
    const result = await probe('stale');
    assert.notEqual(result.state, 'available', 'a three-hour-old summary must not read as available');
  });

  it('reports missing counts as unknown rather than zero', { todo: 'consumer coerces missing counts to zero' }, async () => {
    const result = await probe('drift_missing_counts');
    assert.notEqual(result.state, 'available', 'missing counts must not read as an empty queue');
  });

  it('does not coerce malformed counts to zero', { todo: 'consumer coerces malformed counts to zero' }, async () => {
    const result = await probe('drift_wrong_types');
    assert.notEqual(result.state, 'available', 'malformed counts must not read as an empty queue');
  });
});

describe('Eufy source gap: idle doorbell does not open the bridge listener', () => {
  // Source: ensureEufySocket() is called only from startStream(). An idle doorbell in eufy mode
  // never sends start_listening, so ring events are not delivered until a livestream starts.
  function bridgeSpy(reply) {
    const sent = [];
    const listeners = new Map();
    const socket = {
      readyState: 1,
      addEventListener(type, fn) {
        if (!listeners.has(type)) listeners.set(type, []);
        listeners.get(type).push(fn);
      },
      send(data) {
        const message = JSON.parse(data);
        sent.push(message);
        if (message.command === 'device.start_livestream') {
          queueMicrotask(() => {
            for (const fn of listeners.get('message') ?? []) {
              fn({ data: JSON.stringify(reply(message)) });
            }
          });
        }
      },
      close() {
        this.readyState = 3;
      },
    };
    return { socket, sent, calls: 0 };
  }

  async function startEufyServer(bridge) {
    const server = createGatewayServer({
      env: {
        NEXUS_DOORBELL_MODE: 'eufy',
        NEXUS_EUFY_WS_URL: 'ws://127.0.0.1:3000',
        NEXUS_EUFY_DEVICE_SERIAL: 'T822300001',
        NEXUS_GO2RTC_URL: 'http://127.0.0.1:1984',
        NEXUS_GO2RTC_STREAM: 'doorbell_c31',
      },
      createWebSocket: () => {
        bridge.calls += 1;
        return bridge.socket;
      },
      wakeDelayMs: 10,
      iptvRefresh: false,
    });
    await listenOnLoopback(server, 0);
    const { address, port } = server.address();
    return { server, url: `http://${address}:${port}` };
  }

  function stop(server) {
    return new Promise((resolve) => server.close(resolve));
  }

  it('opens no bridge socket while idle', async () => {
    const bridge = bridgeSpy(() => ({ type: 'result', success: true, messageId: 'x', result: {} }));
    const ctx = await startEufyServer(bridge);
    try {
      await fetch(`${ctx.url}/api/v1/doorbell/status`);
      assert.equal(bridge.calls, 0);
      assert.equal(bridge.sent.length, 0);
    } finally {
      await stop(ctx.server);
    }
  });

  it('opens the socket and starts listening only when a livestream starts', async () => {
    const bridge = bridgeSpy((message) => ({ type: 'result', success: true, messageId: message.messageId, result: {} }));
    const ctx = await startEufyServer(bridge);
    try {
      const res = await fetch(`${ctx.url}/api/v1/doorbell/stream/start`, { method: 'POST' });
      assert.equal(res.status, 200);
      assert.equal(bridge.calls, 1);
      assert.ok(bridge.sent.some((m) => m.command === 'start_listening'));
    } finally {
      await stop(ctx.server);
    }
  });

  it('listens for rings while idle', { todo: 'ring events need a listener, which is only opened by startStream' }, async () => {
    const bridge = bridgeSpy(() => ({ type: 'result', success: true, messageId: 'x', result: {} }));
    const ctx = await startEufyServer(bridge);
    try {
      await fetch(`${ctx.url}/api/v1/doorbell/status`);
      assert.equal(bridge.calls, 1, 'an idle doorbell should already be listening for rings');
    } finally {
      await stop(ctx.server);
    }
  });
});

describe('TV media proxy and cold-start states (mock mode)', () => {
  async function mockServer() {
    const server = createGatewayServer({ env: {}, wakeDelayMs: 150, iptvRefresh: false });
    await listenOnLoopback(server, 0);
    const { address, port } = server.address();
    return { server, url: `http://${address}:${port}` };
  }

  function stop(server) {
    return new Promise((resolve) => server.close(resolve));
  }

  it('shows waking while the start is pending, then live once it resolves', async () => {
    // The start route holds its response until the wake completes, so `waking` is only
    // visible to a status request sent during the wake.
    const ctx = await mockServer();
    try {
      const pending = fetch(`${ctx.url}/api/v1/doorbell/stream/start`, { method: 'POST' });
      const waking = await (await fetch(`${ctx.url}/api/v1/doorbell/status`)).json();
      assert.equal(waking.state, 'waking');
      const res = await pending;
      assert.equal(res.status, 200);
      const live = await (await fetch(`${ctx.url}/api/v1/doorbell/status`)).json();
      assert.equal(live.state, 'live');
    } finally {
      await stop(ctx.server);
    }
  });

  it('returns a relative feed path for the TV, never a host or loopback address', async () => {
    const ctx = await mockServer();
    try {
      await fetch(`${ctx.url}/api/v1/doorbell/stream/start`, { method: 'POST' });
      await new Promise((resolve) => setTimeout(resolve, 400));
      const status = await (await fetch(`${ctx.url}/api/v1/doorbell/status`)).json();
      assert.match(status.session.streamUrl, /^\/api\/v1\/doorbell\/feed\/c31-[0-9a-f]{12}$/);
      assert.equal(status.session.streamUrl.includes('127.0.0.1'), false);
    } finally {
      await stop(ctx.server);
    }
  });

  it('refuses the feed without a paired device token', async () => {
    const ctx = await mockServer();
    try {
      await fetch(`${ctx.url}/api/v1/doorbell/stream/start`, { method: 'POST' });
      await new Promise((resolve) => setTimeout(resolve, 400));
      const status = await (await fetch(`${ctx.url}/api/v1/doorbell/status`)).json();
      const res = await fetch(`${ctx.url}${status.session.streamUrl}`);
      assert.equal(res.status, 401);
      assert.equal(res.headers.get('www-authenticate'), 'Bearer');
    } finally {
      await stop(ctx.server);
    }
  });
});
