import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { createGatewayServer, listenOnLoopback } from '../src/server.mjs';

// The gateway must not report LIVE unless the bridge confirms device.start_livestream.
// These tests use a fake bridge socket that answers (or stays silent) on purpose.

function fakeBridge(reply) {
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
      if (message.command === 'device.start_livestream' && reply) {
        queueMicrotask(() => {
          const body = reply(message);
          if (body) for (const fn of listeners.get('message') ?? []) fn({ data: JSON.stringify(body) });
        });
      }
    },
    close() {
      this.readyState = 3;
    },
  };
  return { socket, sent };
}

async function startServer(bridge, extra = {}) {
  const server = createGatewayServer({
    env: {
      NEXUS_DOORBELL_MODE: 'eufy',
      NEXUS_EUFY_WS_URL: 'ws://127.0.0.1:3000',
      NEXUS_EUFY_DEVICE_SERIAL: 'T822300001',
      NEXUS_GO2RTC_URL: 'http://127.0.0.1:1984',
      NEXUS_GO2RTC_STREAM: 'doorbell_c31',
    },
    createWebSocket: () => bridge.socket,
    wakeDelayMs: 10,
    ...extra,
  });
  await listenOnLoopback(server, 0);
  const addr = server.address();
  return { server, url: `http://${addr.address}:${addr.port}` };
}

function stop(server) {
  return new Promise((resolve) => server.close(resolve));
}

async function status(url) {
  return (await fetch(`${url}/api/v1/doorbell/status`)).json();
}

describe('eufy livestream start', () => {
  it('reports LIVE only after the bridge confirms the start', async () => {
    const bridge = fakeBridge((message) => ({ type: 'result', success: true, messageId: message.messageId, result: {} }));
    const ctx = await startServer(bridge);
    try {
      const res = await fetch(`${ctx.url}/api/v1/doorbell/stream/start`, { method: 'POST' });
      assert.equal(res.status, 200);
      assert.equal((await status(ctx.url)).state, 'live');
    } finally {
      await stop(ctx.server);
    }
  });

  it('returns an error and stays asleep when the bridge refuses the start', async () => {
    const bridge = fakeBridge((message) => ({
      type: 'result', success: false, messageId: message.messageId, errorCode: 'unknown_command',
    }));
    const ctx = await startServer(bridge);
    try {
      const res = await fetch(`${ctx.url}/api/v1/doorbell/stream/start`, { method: 'POST' });
      const body = await res.json();
      assert.equal(res.status, 502);
      assert.equal(body.error.code, 'eufy_livestream_failed');
      const current = await status(ctx.url);
      assert.equal(current.state, 'sleeping');
      assert.equal(current.session, null);
      assert.equal(JSON.stringify(body).includes('unknown_command'), false, 'bridge error codes stay out of the response');
    } finally {
      await stop(ctx.server);
    }
  });

  it('times out and stays asleep when the bridge never answers', async () => {
    const bridge = fakeBridge(null);
    const ctx = await startServer(bridge, { eufyCommandTimeoutMs: 50 });
    try {
      const res = await fetch(`${ctx.url}/api/v1/doorbell/stream/start`, { method: 'POST' });
      assert.equal(res.status, 502);
      assert.equal((await res.json()).error.code, 'eufy_livestream_failed');
      assert.equal((await status(ctx.url)).state, 'sleeping');
    } finally {
      await stop(ctx.server);
    }
  });
});
