// Regression tests for the December 2026 audit. Every server is loopback-only and uses temporary
// stores; no real device, camera, token or household data is involved.
import assert from 'node:assert/strict';
import { fork } from 'node:child_process';
import crypto from 'node:crypto';
import { once } from 'node:events';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { after, describe, it } from 'node:test';
import { probeAltFNas, probeDevSwarm } from '../src/adapters.mjs';
import { createPairingAuth } from '../src/auth.mjs';
import { readDoorbellConfig } from '../src/config.mjs';
import { isAllowedHost } from '../src/cors.mjs';
import { createDoorbellController } from '../src/doorbell.mjs';
import { createEventHistory } from '../src/event-history.mjs';
import { createGatewayServer, listenOnLoopback } from '../src/server.mjs';

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'nexus-audit-'));
after(() => fs.rmSync(tmp, { recursive: true, force: true }));
const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
async function until(check, ms = 2000) {
  const end = Date.now() + ms;
  while (!check()) {
    if (Date.now() > end) throw new Error('condition not met in time');
    await wait(5);
  }
}

async function start(t, { env = {}, ...options } = {}) {
  const server = createGatewayServer({
    env: {
      NEXUS_IPTV_DIR: path.join(tmp, 'iptv'),
      NEXUS_IPTV_FILE: path.join(tmp, 'absent.json'),
      ...env,
    },
    iptvRefresh: false,
    ...options,
  });
  await listenOnLoopback(server, 0);
  t.after(() => new Promise((resolve) => { server.close(resolve); server.closeAllConnections(); }));
  const { port } = server.address();
  return { port, url: `http://127.0.0.1:${port}` };
}

/** Raw request, because fetch cannot set Host and hides connection closes. */
function open(port, target, { method = 'GET', headers = {} } = {}) {
  return new Promise((resolve, reject) => {
    const req = http.request({ host: '127.0.0.1', port, path: target, method, headers, agent: false }, (res) => {
      const seen = { status: res.statusCode, headers: res.headers, bytes: 0, text: '', closed: false, res };
      res.on('data', (chunk) => { seen.bytes += chunk.length; if (seen.text.length < 65536) seen.text += chunk; });
      res.on('error', () => {});
      res.on('close', () => { seen.closed = true; });
      resolve(seen);
    });
    req.on('error', reject);
    req.end();
  });
}

async function pair(url) {
  const { pin } = await (await fetch(`${url}/api/v1/pair/start`, { method: 'POST' })).json();
  const res = await fetch(`${url}/api/v1/pair/claim`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ pin, deviceName: 'test' }),
  });
  return res.json();
}
const bearer = (token) => ({ Authorization: `Bearer ${token}` });

/** A private media upstream whose behaviour each test controls. */
async function upstream(t, handler) {
  const server = http.createServer(handler);
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => new Promise((resolve) => { server.close(resolve); server.closeAllConnections(); }));
  return `http://127.0.0.1:${server.address().port}`;
}
const video = (res) => { res.writeHead(200, { 'Content-Type': 'video/mp4' }); res.flushHeaders(); };

describe('doorbell mode is never guessed', () => {
  const cases = [
    [undefined, 'unset'], ['', 'unset'], ['   ', 'unset'],
    ['eufyy', 'invalid'], ['mocks', 'invalid'],
    ['mock', 'mock'], [' Mock ', 'mock'], ['EUFY', 'eufy'], ['bridge', 'bridge'],
  ];
  for (const [raw, expected] of cases) {
    it(`reads ${JSON.stringify(raw)} as ${expected}`, () => {
      assert.equal(readDoorbellConfig({ NEXUS_DOORBELL_MODE: raw }).mode, expected);
    });
  }

  for (const [raw, mode, code] of [[undefined, 'unset', 'doorbell_not_configured'], ['eufyy', 'invalid', 'doorbell_mode_invalid']]) {
    it(`${mode} mode reports no battery, refuses to start and refuses a mock ring`, async (t) => {
      const warnings = [];
      t.mock.method(console, 'warn', (line) => warnings.push(String(line)));
      const { url } = await start(t, { env: { NEXUS_DOORBELL_MODE: raw } });
      const status = await (await fetch(`${url}/api/v1/doorbell/status`)).json();
      assert.equal(status.mode, mode);
      assert.equal(status.state, 'offline');
      assert.equal(status.batteryPercent, null);
      const started = await fetch(`${url}/api/v1/doorbell/stream/start`, { method: 'POST' });
      assert.equal(started.status, 503);
      assert.equal((await started.json()).error.code, code);
      assert.equal((await fetch(`${url}/api/v1/doorbell/mock/ring`, { method: 'POST' })).status, 409);
      assert.equal(warnings.some((line) => line.includes('NEXUS_DOORBELL_MODE')), mode === 'invalid');
      assert.equal(warnings.join().includes('eufyy'), false, 'the configured value is not logged');
    });
  }
});

describe('a doorbell session ends when its feed does', () => {
  const LIMITS = { feedConnectTimeoutMs: 300, feedFirstByteTimeoutMs: 400, feedStallTimeoutMs: 200 };
  async function live(t, handler, limits = LIMITS) {
    const go2rtc = typeof handler === 'string' ? handler : await upstream(t, handler);
    const ctx = await start(t, { env: { NEXUS_DOORBELL_MODE: 'bridge', NEXUS_GO2RTC_URL: go2rtc }, ...limits });
    const { token } = await pair(ctx.url);
    const events = await open(ctx.port, '/api/v1/doorbell/events');
    const session = await (await fetch(`${ctx.url}/api/v1/doorbell/stream/start`, { method: 'POST' })).json();
    const view = () => open(ctx.port, session.streamUrl, { headers: bearer(token) });
    const state = async () => (await (await fetch(`${ctx.url}/api/v1/doorbell/status`)).json()).state;
    const stops = () => [...events.text.matchAll(/event: stream_stopped\ndata: (.*)\n/g)].map((m) => JSON.parse(m[1]));
    return { ...ctx, session, view, state, stops };
  }

  it('says feed_ended once when the upstream finishes', async (t) => {
    const ctx = await live(t, (req, res) => { if (!req.url.startsWith('/api/stream')) return res.writeHead(404).end(); video(res); res.end('frames'); });
    const feed = await ctx.view();
    await until(() => feed.closed && ctx.stops().length > 0);
    assert.equal(feed.text, 'frames', 'the viewer still receives everything that was sent');
    await wait(50);
    assert.deepEqual(ctx.stops().map((s) => [s.reason, s.sessionId]), [['feed_ended', ctx.session.sessionId]]);
    assert.equal(await ctx.state(), 'sleeping');
  });

  it('says feed_stalled when data stops arriving', async (t) => {
    const ctx = await live(t, (req, res) => { video(res); res.write('frames'); });
    const feed = await ctx.view();
    await until(() => ctx.stops().length > 0);
    assert.deepEqual(ctx.stops().map((s) => s.reason), ['feed_stalled']);
    await until(() => feed.closed);
    assert.equal(await ctx.state(), 'sleeping');
  });

  it('says feed_no_video when headers arrive but no data does', async (t) => {
    const ctx = await live(t, (req, res) => video(res));
    await ctx.view();
    await until(() => ctx.stops().length > 0);
    assert.deepEqual(ctx.stops().map((s) => s.reason), ['feed_no_video']);
  });

  it('says feed_unreachable when the upstream refuses, errors or never answers', async (t) => {
    const closed = http.createServer(); closed.listen(0, '127.0.0.1'); await once(closed, 'listening');
    const dead = `http://127.0.0.1:${closed.address().port}`;
    await new Promise((resolve) => closed.close(resolve));
    for (const handler of [dead, (req, res) => res.writeHead(503).end(), () => {}]) {
      const ctx = await live(t, handler);
      const feed = await ctx.view();
      assert.equal(feed.status, 502);
      await until(() => ctx.stops().length > 0);
      assert.deepEqual(ctx.stops().map((s) => s.reason), ['feed_unreachable']);
      assert.equal(await ctx.state(), 'sleeping');
    }
  });

  it('does not end a slow but healthy start', async (t) => {
    const ctx = await live(t, (req, res) => {
      video(res);
      let timer;
      // Longer than the 200 ms stall limit, which must not apply before the first byte.
      const first = setTimeout(() => { timer = setInterval(() => res.write('x'), 50); }, 500);
      res.on('close', () => { clearTimeout(first); clearInterval(timer); });
    }, { ...LIMITS, feedFirstByteTimeoutMs: 2000 });
    const feed = await ctx.view();
    await until(() => feed.bytes > 0);
    assert.equal(await ctx.state(), 'live');
    assert.deepEqual(ctx.stops(), []);
  });

  it('keeps the session when a viewer leaves, so the next one can watch', async (t) => {
    const ctx = await live(t, (req, res) => { video(res); const timer = setInterval(() => res.write('x'), 20); res.on('close', () => clearInterval(timer)); });
    const first = await ctx.view();
    await until(() => first.bytes > 0);
    first.res.destroy();
    await wait(400);
    assert.equal(await ctx.state(), 'live');
    const second = await ctx.view();
    await until(() => second.bytes > 0);
  });

  it('keeps the session when a second viewer is refused while the first still has a picture', async (t) => {
    let feeds = 0;
    const ctx = await live(t, (req, res) => {
      if (!req.url.startsWith('/api/stream') || feeds++ > 0) return res.writeHead(503).end();
      video(res); const timer = setInterval(() => res.write('x'), 20); res.on('close', () => clearInterval(timer));
    });
    const first = await ctx.view();
    await until(() => first.bytes > 0);
    assert.equal((await ctx.view()).status, 502);
    assert.equal(await ctx.state(), 'live');
    const seen = first.bytes;
    await until(() => first.bytes > seen);
  });

  it('keeps the session when a second viewer is refused while the first is still waiting for a picture', async (t) => {
    let feeds = 0;
    let begin = () => {};
    const ctx = await live(t, (req, res) => {
      if (!req.url.startsWith('/api/stream') || feeds++ > 0) return res.writeHead(409).end();
      video(res); begin = () => res.write('picture');
    }, { ...LIMITS, feedFirstByteTimeoutMs: 2000 });
    const first = await ctx.view();
    assert.equal((await ctx.view()).status, 502);
    assert.equal(await ctx.state(), 'live');
    begin();
    await until(() => first.bytes > 0);
    assert.deepEqual(ctx.stops(), []);
  });

  it('ends the session for a screen that cannot show it, unless another screen is watching', async (t) => {
    const ctx = await live(t, (req, res) => { video(res); const timer = setInterval(() => res.write('x'), 20); res.on('close', () => clearInterval(timer)); });
    const { token } = await pair(ctx.url);
    const watch = (viewer) => open(ctx.port, `${ctx.session.streamUrl}?viewer=${viewer}`, { headers: bearer(token) });
    const failed = async (viewer, session = ctx.session.sessionId) => {
      const res = await fetch(`${ctx.url}/api/v1/doorbell/stream/stop?failedViewer=${viewer}&session=${session}`, { method: 'POST' });
      return { status: res.status, ...(await res.json()) };
    };
    const [one, two] = [await watch('one'), await watch('two')];
    await until(() => one.bytes > 0 && two.bytes > 0);
    assert.equal((await failed('two')).stopped, false);
    assert.equal(await ctx.state(), 'live');
    one.res.destroy();
    await wait(50);
    assert.equal((await failed('two', 'c31-older')).stopped, false, 'a late report from an earlier session');
    assert.deepEqual([(await failed('')).status, (await failed('no spaces')).status, (await failed('two', '')).status], [400, 400, 400]);
    assert.equal(await ctx.state(), 'live');
    // Its own feed is still open here, and must not count as somebody watching.
    assert.equal((await failed('two')).stopped, true);
    await until(() => ctx.stops().length > 0);
    assert.deepEqual(ctx.stops().map((s) => s.reason), ['viewer_failed']);
  });

  it('answers a waiting viewer when the session is stopped before the camera answers', async (t) => {
    const ctx = await live(t, () => {}, { ...LIMITS, feedConnectTimeoutMs: 5000 });
    const feed = ctx.view();
    await wait(50);
    await fetch(`${ctx.url}/api/v1/doorbell/stream/stop`, { method: 'POST' });
    assert.equal((await Promise.race([feed, wait(1000).then(() => ({ status: 'no answer' }))])).status, 404);
  });

  it('does not mistake a slow viewer for a stalled camera', async (t) => {
    const chunk = Buffer.alloc(256 * 1024);
    const ctx = await live(t, (req, res) => {
      video(res);
      const pump = () => { while (!res.destroyed && res.write(chunk)); if (!res.destroyed) res.once('drain', pump); };
      pump();
    });
    const feed = await ctx.view();
    feed.res.pause();
    await wait(700);
    assert.equal(await ctx.state(), 'live');
  });
});

describe('revoking a device cuts it off', () => {
  it('closes its event, doorbell and library streams, and leaves other devices alone', async (t) => {
    const media = path.join(tmp, 'media'); fs.mkdirSync(media, { recursive: true });
    fs.writeFileSync(path.join(media, 'film.mp4'), Buffer.alloc(48 * 1024 * 1024));
    const go2rtc = await upstream(t, (req, res) => {
      if (!req.url.startsWith('/api/stream')) return res.writeHead(404).end();
      video(res); const timer = setInterval(() => res.write('x'), 10); res.on('close', () => clearInterval(timer));
    });
    const opened = [];
    const real = fs.createReadStream;
    t.mock.method(fs, 'createReadStream', (...args) => { const s = real(...args); opened.push(s); return s; });
    const { url, port } = await start(t, {
      env: { NEXUS_DOORBELL_MODE: 'bridge', NEXUS_GO2RTC_URL: go2rtc, NEXUS_MEDIA_ROOT: media, NEXUS_LAN_AUTH_REQUIRED: 'true' },
    });
    const [a, b] = [await pair(url), await pair(url)];
    const { items } = await (await fetch(`${url}/api/v1/library`, { headers: bearer(a.token) })).json();
    const session = await (await fetch(`${url}/api/v1/doorbell/stream/start`, { method: 'POST', headers: bearer(a.token) })).json();
    const streams = async ({ token }) => {
      const out = await Promise.all(['/api/v1/doorbell/events', session.streamUrl, items[0].streamUrl]
        .map((target) => open(port, target, { headers: bearer(token) })));
      await until(() => out.every((s) => s.bytes > 0));
      out[2].res.pause();
      return out;
    };
    const mine = await streams(a);
    const theirs = await streams(b);
    assert.equal((await fetch(`${url}/api/v1/pair/devices/${a.deviceId}`, { method: 'DELETE' })).status, 200);
    mine[2].res.resume();
    await until(() => mine.every((s) => s.closed));
    await until(() => opened[0].destroyed);
    const before = theirs[1].bytes;
    await until(() => theirs[1].bytes > before);
    assert.deepEqual(theirs.map((s) => s.closed), [false, false, false]);
    assert.equal(opened[1].destroyed, false);
  });

  it('releases the file when a viewer leaves early', async (t) => {
    const media = path.join(tmp, 'media2'); fs.mkdirSync(media, { recursive: true });
    fs.writeFileSync(path.join(media, 'film.mp4'), Buffer.alloc(16 * 1024 * 1024));
    const opened = [];
    const real = fs.createReadStream;
    t.mock.method(fs, 'createReadStream', (...args) => { const s = real(...args); opened.push(s); return s; });
    const { url, port } = await start(t, { env: { NEXUS_MEDIA_ROOT: media } });
    const { items } = await (await fetch(`${url}/api/v1/library`)).json();
    for (const headers of [{}, { Range: 'bytes=0-' }]) {
      const seen = await open(port, items[0].streamUrl, { headers });
      await until(() => seen.bytes > 0);
      seen.res.destroy();
    }
    await until(() => opened.length === 2 && opened.every((s) => s.destroyed));
  });

  it('reports a revocation it could not save, and a retry can finish the job', async (t) => {
    const storePath = path.join(tmp, 'store', 'devices.json');
    const { url } = await start(t, { env: { NEXUS_LAN_AUTH_REQUIRED: 'true' }, authStorePath: storePath });
    const a = await pair(url);
    const rename = t.mock.method(fs, 'renameSync', () => { throw Object.assign(new Error('locked'), { code: 'EPERM' }); });
    const revoke = () => fetch(`${url}/api/v1/pair/devices/${a.deviceId}`, { method: 'DELETE' });
    const failed = await revoke();
    assert.equal(failed.status, 500);
    assert.equal((await failed.json()).error.code, 'revocation_not_saved');
    assert.equal((await fetch(`${url}/api/v1/status`, { headers: bearer(a.token) })).status, 401, 'access ends at once');
    assert.equal((await revoke()).status, 500, 'still unsaved');
    rename.mock.restore();
    assert.equal((await revoke()).status, 200);
    assert.equal(createPairingAuth({ storePath }).verifyToken(a.token), null, 'still revoked after a restart');
    assert.equal((await revoke()).status, 404);
  });
});

describe('web pages cannot manage pairing or borrow the gateway', () => {
  it('refuses pairing management from any page, including a packaged webOS origin', async (t) => {
    const { port, url } = await start(t, { env: { NEXUS_ALLOW_WEBOS_FILE_ORIGIN: 'true', NEXUS_LAN_AUTH_REQUIRED: 'true' } });
    const a = await pair(url);
    for (const Origin of ['null', 'file://', 'http://localhost:5173']) {
      for (const [method, target] of [['POST', '/api/v1/pair/start'], ['GET', '/api/v1/pair/devices'], ['DELETE', `/api/v1/pair/devices/${a.deviceId}`]]) {
        const res = await open(port, target, { method, headers: { Origin } });
        assert.equal(res.status, 403, `${method} ${target} from ${Origin}`);
      }
    }
    assert.equal((await fetch(`${url}/api/v1/pair/status`, { headers: bearer(a.token) })).status, 200);
    assert.equal((await open(port, '/api/v1/pair/start', { method: 'POST' })).status, 200, 'the workstation command still works');
  });

  it('refuses unknown public host names but keeps every address a TV would use', async (t) => {
    const { port } = await start(t, { env: { NEXUS_ALLOWED_HOSTS: 'nexus.example.net' } });
    const status = async (Host) => (await open(port, '/api/v1/pair/status', { headers: { Host } })).status;
    for (const ok of ['127.0.0.1:8787', 'localhost:8787', '[::1]:8787', '192.168.1.20:8787', 'my-pc:8787', 'my-pc.local:8787', 'MY-PC.home.arpa', 'nexus.example.net']) {
      assert.equal(await status(ok), 200, ok);
    }
    for (const bad of ['attacker.example', 'attacker.example:8787', '127.0.0.1.attacker.example', 'local.attacker.example', 'a@b']) {
      assert.equal(await status(bad), 403, JSON.stringify(bad));
    }
    assert.equal(isAllowedHost(''), false, 'an empty Host is refused');
  });
});

describe('one stalled device cannot hold up the status view', () => {
  it('gives up on a body that never finishes', async (t) => {
    const nas = await upstream(t, (req, res) => { res.writeHead(200, { 'Content-Type': 'text/html' }); res.write('<html>'); });
    const { url } = await start(t, { env: { NEXUS_NAS_URL: nas }, adapterTimeoutMs: 150 });
    const began = Date.now();
    const body = await (await fetch(`${url}/api/v1/status`, { signal: AbortSignal.timeout(3000) })).json();
    assert.ok(Date.now() - began < 1500);
    assert.equal(body.services.find((s) => s.id === 'nas').state, 'offline');
  });

  it('gives up even if the fetch implementation ignores the abort signal', async () => {
    const never = { ok: true, status: 200, body: null, text: () => new Promise(() => {}) };
    const result = await probeDevSwarm({ rawUrl: 'http://127.0.0.1:1', fetchImpl: async () => never, timeoutMs: 50 });
    assert.equal(result.state, 'offline');
  });

  it('stops reading an endless reply instead of filling memory', async (t) => {
    let sent = 0;
    const chunk = Buffer.alloc(64 * 1024, 'a');
    const nas = await upstream(t, (req, res) => {
      res.writeHead(200);
      const pump = () => { while (!res.destroyed && res.write(chunk)) sent += chunk.length; if (!res.destroyed) res.once('drain', pump); };
      pump();
    });
    const result = await probeAltFNas({ rawUrl: nas, timeoutMs: 1500 });
    assert.equal(result.state, 'available');
    assert.ok(sent < 32 * 1024 * 1024, `${sent} bytes sent`);
  });
});

const SERIAL = 'T8223TEST';
const signedIn = { driver: { connected: true, pushConnected: true }, devices: [{ serialNumber: SERIAL }] };

describe('eufy mode listens for rings while idle', () => {
  /** A stand-in for the Eufy service. `state` is what it says when asked to send events; null means silence. */
  function socket({ opens = true, state = signedIn } = {}) {
    const listeners = {};
    const ws = {
      readyState: 0, sent: [],
      addEventListener(type, fn) { (listeners[type] ??= []).push(fn); },
      state,
      send(data) {
        const message = JSON.parse(data);
        ws.sent.push(message);
        if (message.command !== 'start_listening' || !ws.state) return;
        queueMicrotask(() => ws.emit('message', { data: JSON.stringify({ type: 'result', success: true, messageId: message.messageId, result: { state: ws.state } }) }));
      },
      close() { ws.readyState = 3; ws.emit('close'); },
      emit(type, event = {}) { for (const fn of listeners[type] ?? []) fn(event); },
    };
    queueMicrotask(() => { if (opens) { ws.readyState = 1; ws.emit('open'); } else { ws.readyState = 3; ws.emit('error'); ws.emit('close'); } });
    return ws;
  }
  const config = { mode: 'eufy', eufyWsUrl: 'ws://127.0.0.1:3000', eufyDeviceSerial: 'T8223TEST', go2rtcUrl: 'http://127.0.0.1:1984', eufyReconnectMinMs: 10, eufyReconnectMaxMs: 40, ringAlertGraceMs: 60 };
  const ring = (state) => ({ data: JSON.stringify({ type: 'event', event: { source: 'device', event: 'rings', serialNumber: 'T8223TEST', ...(state === undefined ? {} : { state }) } }) });

  it('hears a ring without a live view, and does not start the camera', async (t) => {
    const sockets = [];
    const doorbell = createDoorbellController({ ...config, createWebSocket: () => { const ws = socket(); sockets.push(ws); return ws; } });
    t.after(() => doorbell.dispose());
    await until(() => sockets[0]?.sent.length > 0);
    assert.deepEqual(sockets[0].sent.map((m) => m.command), ['start_listening']);
    sockets[0].emit('message', ring(true));
    assert.equal(doorbell.getStatus().state, 'ringing');
    assert.equal(doorbell.getHistory({ range: 'today', limit: 10 }).events.filter((e) => e.type === 'ring').length, 1);
    sockets[0].emit('message', ring(false));
    assert.equal(doorbell.getHistory({ range: 'today', limit: 10 }).events.filter((e) => e.type === 'ring').length, 1, 'button release is not a second ring');
  });

  it('reconnects after a drop, backs off while the service is down, and stops when closed', async (t) => {
    t.mock.method(console, 'warn', () => {}); t.mock.method(console, 'info', () => {});
    const sockets = []; let up = true;
    const doorbell = createDoorbellController({ ...config, createWebSocket: () => { const ws = socket({ opens: up }); sockets.push(ws); return ws; } });
    await until(() => sockets.length === 1 && sockets[0].readyState === 1);
    up = false; sockets[0].close();
    await until(() => sockets.length >= 4);
    up = true;
    await until(() => sockets.at(-1).readyState === 1);
    const open = sockets.filter((s) => s.readyState === 1);
    assert.equal(open.length, 1);
    open[0].emit('message', ring());
    assert.equal(doorbell.getStatus().state, 'ringing');
    doorbell.dispose();
    const count = sockets.length;
    await wait(120);
    assert.equal(sockets.length, count);
  });

  /** Follows the status events an open screen would receive. */
  function watched(t, options) {
    t.mock.method(console, 'warn', () => {}); t.mock.method(console, 'info', () => {});
    const doorbell = createDoorbellController({ ...config, ...options });
    t.after(() => doorbell.dispose());
    const seen = [];
    const res = { writeHead() {}, on() {}, end() {}, write(chunk) { const m = /^event: status\ndata: (.*)\n/.exec(chunk); if (m) seen.push(JSON.parse(m[1])); } };
    doorbell.subscribeEvents({ on() {} }, res, {});
    return { doorbell, alerts: () => seen.map((s) => s.ringAlerts), last: () => seen.at(-1), now: () => doorbell.getStatus().ringAlerts };
  }

  it('says rings are arriving only once the service confirms it', async (t) => {
    let ws;
    const w = watched(t, { createWebSocket: () => (ws = socket()) });
    assert.equal(w.now(), 'connecting');
    await until(() => w.now() === 'ready');
    assert.deepEqual(w.alerts(), ['connecting', 'ready']);
    // Short interruption: open screens hear of it, but it never becomes a warning.
    ws.close();
    assert.equal(w.now(), 'connecting');
    await until(() => w.now() === 'ready');
    await wait(100);
    assert.equal(w.alerts().includes('not_receiving'), false);
  });

  it('warns open screens when the service stays down, and clears the warning when it is back', async (t) => {
    let up = false;
    const w = watched(t, { createWebSocket: () => socket({ opens: up }) });
    await until(() => w.last().ringAlerts === 'not_receiving');
    assert.equal(w.doorbell.getStatus().state, 'sleeping', 'live view and ring alerts are separate');
    assert.equal((await w.doorbell.startStream()).error.status, 502);
    assert.equal(w.doorbell.getStatus().state, 'offline');
    up = true;
    await until(() => w.last().ringAlerts === 'ready');
    assert.equal(w.last().state, 'sleeping', 'an open screen stops saying offline');
  });

  for (const [name, state, expected] of [
    ['is signed out', { driver: { connected: false, pushConnected: false }, devices: [] }, 'not_signed_in'],
    ['has lost its push channel', { ...signedIn, driver: { connected: true, pushConnected: false } }, 'not_receiving'],
    ['does not know this doorbell', { ...signedIn, devices: [{ serialNumber: 'OTHER' }] }, 'device_missing'],
  ]) {
    it(`notices that the service answers but ${name}, and when that is fixed`, async (t) => {
      let ws; let made = 0;
      const w = watched(t, { createWebSocket: () => { made += 1; return (ws = socket({ state })); } });
      await until(() => w.last().ringAlerts === expected);
      ws.state = signedIn;
      ws.emit('message', { data: JSON.stringify({ type: 'event', event: { source: 'driver', event: 'push connected' } }) });
      await until(() => w.last().ringAlerts === 'ready');
      ws.state = state;
      ws.emit('message', { data: JSON.stringify({ type: 'event', event: { source: 'driver', event: 'disconnected' } }) });
      await until(() => w.last().ringAlerts === expected);
      assert.equal(made, 1, 'the working connection is kept');
    });
  }

  it('replaces a connection to a service that has frozen', async (t) => {
    const made = [];
    const w = watched(t, { eufyCommandTimeoutMs: 30, eufyRecheckMs: 40, createWebSocket: () => { const ws = socket(); made.push(ws); return ws; } });
    await until(() => w.now() === 'ready');
    made[0].state = null;
    await until(() => made.length === 2 && w.now() === 'ready');
    assert.equal(made[0].readyState, 3);
  });

  it('waits longer each time when the service accepts and then drops the connection', async (t) => {
    const at = [];
    watched(t, { eufyReconnectMinMs: 40, eufyReconnectMaxMs: 1000, createWebSocket: () => {
      at.push(Date.now());
      const ws = socket({ state: null });
      setTimeout(() => ws.close(), 5);
      return ws;
    } });
    await until(() => at.length === 5);
    const gaps = at.slice(1).map((time, i) => time - at[i]);
    assert.ok(gaps[3] > gaps[0] * 3, gaps.join());
  });

  it('tells open screens when the ringing is over', async (t) => {
    let ws;
    const w = watched(t, { createWebSocket: () => (ws = socket()) });
    await until(() => w.now() === 'ready');
    t.mock.timers.enable({ apis: ['setTimeout'] });
    ws.emit('message', ring());
    assert.equal(w.doorbell.getStatus().state, 'ringing');
    const heard = w.alerts().length;
    t.mock.timers.tick(20000);
    assert.equal(w.alerts().length, heard + 1);
    assert.equal(w.last().state, 'sleeping');
  });

  it('starts the 20 s again on a second ring, and leaves a live view alone', async (t) => {
    const demo = createDoorbellController({ mode: 'mock' });
    t.after(() => demo.dispose());
    await demo.startStream();
    let ws;
    const w = watched(t, { createWebSocket: () => (ws = socket()) });
    await until(() => w.now() === 'ready');
    t.mock.timers.enable({ apis: ['setTimeout'] });
    ws.emit('message', ring());
    t.mock.timers.tick(15000);
    ws.emit('message', ring());
    t.mock.timers.tick(15000);
    assert.equal(w.doorbell.getStatus().state, 'ringing');
    t.mock.timers.tick(5000);
    assert.equal(w.doorbell.getStatus().state, 'sleeping');

    demo.triggerMockRing();
    assert.equal(demo.getStatus().state, 'live');
    t.mock.timers.tick(20000);
    assert.equal(demo.getStatus().state, 'live');
  });

  it('fails a start at once when the connection drops while the camera is being asked', async (t) => {
    let ws;
    const doorbell = createDoorbellController({ ...config, eufyCommandTimeoutMs: 10000, createWebSocket: () => (ws = socket()) });
    t.after(() => doorbell.dispose());
    const asked = Date.now();
    const start = doorbell.startStream();
    await until(() => ws?.sent.some((message) => /livestream/.test(message.command)));
    ws.close();
    assert.ok((await start).error);
    assert.ok(Date.now() - asked < 2000);
    assert.equal(doorbell.getStatus().state, 'sleeping');
  });

  it('shares one socket between the listener and a live view', async (t) => {
    let made = 0; let ws;
    const doorbell = createDoorbellController({
      ...config, eufyCommandTimeoutMs: 30,
      createWebSocket: () => { made += 1; ws = socket(); return ws; },
    });
    t.after(() => doorbell.dispose());
    await doorbell.startStream();
    assert.equal(made, 1);
  });

  it('never connects when eufy mode is not fully configured', async (t) => {
    let made = 0;
    const doorbell = createDoorbellController({ ...config, eufyDeviceSerial: undefined, createWebSocket: () => { made += 1; return socket(); } });
    t.after(() => doorbell.dispose());
    await wait(40);
    assert.equal(made, 0);
  });
});

describe('the gateway as a program', () => {
  /** A real, local Eufy service stand-in that accepts connections and then ignores everything, even a close. */
  async function frozenEufy(t) {
    const server = http.createServer();
    const sockets = [];
    server.on('upgrade', (req, socket) => {
      const accept = crypto.createHash('sha1').update(`${req.headers['sec-websocket-key']}258EAFA5-E914-47DA-95CA-C5AB0DC85B11`).digest('base64');
      socket.write(`HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: ${accept}\r\n\r\n`);
      socket.on('error', () => {}); socket.resume();
      sockets.push(socket);
    });
    server.listen(0, '127.0.0.1');
    await once(server, 'listening');
    t.after(() => { for (const socket of sockets) socket.destroy(); server.close(); });
    return { url: `ws://127.0.0.1:${server.address().port}`, sockets };
  }

  // On Windows a signal sent from outside kills the process, so Ctrl+C is raised from inside it.
  const CTRL_C = 'data:text/javascript,process.once("message",()=>{process.disconnect();process.emit("SIGINT")});process.channel.unref()';
  function run(t, eufy, port) {
    const dir = fs.mkdtempSync(path.join(tmp, 'run-'));
    const child = fork(new URL('../src/main.mjs', import.meta.url), [], {
      execArgv: ['--import', CTRL_C], silent: true,
      env: {
        PATH: process.env.PATH, SystemRoot: process.env.SystemRoot, USERPROFILE: dir, HOME: dir,
        NEXUS_GATEWAY_PORT: String(port), NEXUS_AUTH_STORE_PATH: path.join(dir, 'devices.json'), NEXUS_DOORBELL_EVENTS_PATH: path.join(dir, 'events.jsonl'),
        NEXUS_IPTV_DIR: path.join(dir, 'iptv'), NEXUS_IPTV_FILE: path.join(dir, 'iptv.json'), NEXUS_IPTV_REFRESH: 'off',
        NEXUS_DOORBELL_MODE: 'eufy', NEXUS_EUFY_WS_URL: eufy.url, NEXUS_EUFY_DEVICE_SERIAL: SERIAL, NEXUS_GO2RTC_URL: 'http://127.0.0.1:9',
      },
    });
    let output = '';
    for (const stream of [child.stdout, child.stderr]) stream.on('data', (chunk) => { output += chunk; });
    const exit = once(child, 'exit').then(([code]) => code);
    t.after(() => child.kill());
    return { child, output: () => output, exit: (ms) => Promise.race([exit, wait(ms).then(() => 'still running')]) };
  }

  it('exits when its port is taken, instead of listening for rings unseen', async (t) => {
    const taken = http.createServer().listen(0, '127.0.0.1');
    await once(taken, 'listening');
    t.after(() => taken.close());
    const gateway = run(t, await frozenEufy(t), taken.address().port);
    assert.equal(await gateway.exit(15000), 1);
    assert.match(gateway.output(), /could not listen on 127\.0\.0\.1/);
  });

  it('stops on Ctrl+C even while the Eufy service is frozen', async (t) => {
    const eufy = await frozenEufy(t);
    const spare = http.createServer().listen(0, '127.0.0.1');
    await once(spare, 'listening');
    const { port } = spare.address();
    await new Promise((resolve) => spare.close(resolve));
    const gateway = run(t, eufy, port);
    await until(() => gateway.output().includes('listening on') && eufy.sockets.length > 0, 5000);
    const asked = Date.now();
    gateway.child.send('stop');
    assert.notEqual(await gateway.exit(15000), 'still running');
    t.diagnostic(`stopped in ${Date.now() - asked} ms`);
  });

  it('starts when the saved doorbell history cannot be read or tidied', (t) => {
    const warnings = [];
    t.mock.method(console, 'warn', (line) => warnings.push(line));
    const file = path.join(tmp, 'history.jsonl');
    const line = (type, at) => `${JSON.stringify({ id: type, type, at })}\n`;
    const text = line('old', '2020-01-01T00:00:00Z') + line('ring', new Date().toISOString());
    fs.writeFileSync(file, text);
    const locked = () => { throw Object.assign(new Error('locked'), { code: 'EBUSY' }); };
    const rename = t.mock.method(fs, 'renameSync', locked);
    assert.deepEqual(createEventHistory({ filePath: file }).list().events.map((e) => e.type), ['ring']);
    rename.mock.restore();
    const read = t.mock.method(fs, 'readFileSync', locked);
    assert.deepEqual(createEventHistory({ filePath: file }).list().events, []);
    read.mock.restore();
    assert.equal(fs.readFileSync(file, 'utf8'), text, 'an unreadable history is not overwritten');
    assert.equal(warnings.length, 2);
  });

  it('reports a half-finished doorbell setup as such, and logs it', async (t) => {
    const warnings = [];
    t.mock.method(console, 'warn', (line) => warnings.push(line));
    for (const mode of ['eufy', 'bridge']) {
      const { url } = await start(t, { env: { NEXUS_DOORBELL_MODE: mode } });
      const status = await (await fetch(`${url}/api/v1/doorbell/status`)).json();
      assert.deepEqual([status.configured, status.state, status.ringAlerts], [false, 'offline', null]);
      assert.ok(warnings.some((line) => line.includes(`${mode} mode`)));
    }
  });
});

describe('native doorbell launcher stays on this PC', () => {
  const dir = new URL('../../../deploy/doorbell/', import.meta.url);
  const read = (name) => fs.readFileSync(new URL(name, dir), 'utf8');

  it('uses its own go2rtc config with every listener on loopback or off', () => {
    assert.match(read('start-native.ps1'), /\$Go2RtcConfig = Join-Path \$DeployDir 'go2rtc\.native\.yaml'/);
    const listeners = Object.fromEntries([...read('go2rtc.native.yaml').matchAll(/^(\w+):\r?\n\s+listen: "([^"]*)"/gm)].map((m) => [m[1], m[2]]));
    assert.deepEqual(listeners, { api: '127.0.0.1:1984', rtsp: '127.0.0.1:8554', webrtc: '', srtp: '' });
  });

  it('leaves the container config listening inside the container', () => {
    assert.match(read('go2rtc.yaml'), /listen: ":1984"/);
    assert.match(read('docker-compose.yml'), /"127\.0\.0\.1:1984:1984"/);
  });
});
