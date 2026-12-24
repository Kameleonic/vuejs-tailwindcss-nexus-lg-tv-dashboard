import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, before, describe, it } from 'node:test';
import { parsePrivateUpstreamUrl, parsePrivateWsUrl, probeAltFNas, probeDevSwarm, probeSunshine } from '../src/adapters.mjs';
import { createPairingAuth } from '../src/auth.mjs';
import { DEFAULT_GATEWAY_PORT, GATEWAY_HOST, isLanAuthRequired, readDoorbellConfig, readGatewayPort } from '../src/config.mjs';
import { createDoorbellController } from '../src/doorbell.mjs';
import { isAllowedLoopbackOrigin } from '../src/cors.mjs';
import { redactForLog } from '../src/http-response.mjs';
import { createGatewayServer, listenOnLoopback } from '../src/server.mjs';

describe('gateway config validation', () => {
  it('defaults to 8787 when NEXUS_GATEWAY_PORT is unset', () => {
    assert.equal(readGatewayPort({}), DEFAULT_GATEWAY_PORT);
  });

  it('accepts valid decimal ports from 1 to 65535', () => {
    assert.equal(readGatewayPort({ NEXUS_GATEWAY_PORT: '1' }), 1);
    assert.equal(readGatewayPort({ NEXUS_GATEWAY_PORT: '8787' }), 8787);
    assert.equal(readGatewayPort({ NEXUS_GATEWAY_PORT: '65535' }), 65535);
  });

  it('rejects out-of-range, padded, signed, or non-numeric ports', () => {
    for (const bad of ['', '0', '65536', '08787', '-1', '+8787', ' 8787', '8787 ', 'abc', '80.5']) {
      assert.throws(() => readGatewayPort({ NEXUS_GATEWAY_PORT: bad }), /NEXUS_GATEWAY_PORT/);
    }
  });

  it('reads doorbell mode and max stream seconds with safe defaults', () => {
    const def = readDoorbellConfig({});
    assert.equal(def.mode, 'unset');
    assert.equal(def.maxStreamSeconds, 120);
    assert.equal(def.go2rtcStream, 'doorbell_c31');

    const custom = readDoorbellConfig({
      NEXUS_DOORBELL_MODE: 'eufy',
      NEXUS_DOORBELL_MAX_STREAM_SECONDS: '90',
      NEXUS_EUFY_WS_URL: 'ws://127.0.0.1:3000',
      NEXUS_GO2RTC_URL: 'http://127.0.0.1:1984',
    });
    assert.equal(custom.mode, 'eufy');
    assert.equal(custom.maxStreamSeconds, 90);
    assert.equal(custom.eufyWsUrl, 'ws://127.0.0.1:3000');

    assert.equal(readDoorbellConfig({ NEXUS_DOORBELL_MAX_STREAM_SECONDS: '99999' }).maxStreamSeconds, 120);
  });
});

describe('SSRF private-IP and loopback allowlist', () => {
  it('allows localhost and RFC1918 private IPv4 URLs', () => {
    for (const ok of [
      'http://127.0.0.1:8000',
      'http://localhost:8000',
      'http://192.168.99.1',
      'http://10.0.0.5:8080',
      'http://172.16.0.10',
      'https://192.168.99.2:8443',
    ]) {
      assert.ok(parsePrivateUpstreamUrl(ok), `expected ${ok} to be allowed`);
    }
  });

  it('rejects public IPs, public domains, link-local metadata, credentials, and non-http schemes', () => {
    for (const bad of [
      'https://example.com',
      'http://8.8.8.8',
      'http://169.254.169.254/latest/meta-data',
      'http://172.32.0.1',
      'http://user:pass@192.168.99.1',
      'file:///etc/passwd',
      'ftp://192.168.99.1',
    ]) {
      assert.equal(parsePrivateUpstreamUrl(bad), null, `expected ${bad} to be rejected`);
    }
  });
});

describe('loopback CORS origin check', () => {
  it('allows http://localhost and http://127.0.0.1 with or without port', () => {
    assert.equal(isAllowedLoopbackOrigin('http://localhost'), true);
    assert.equal(isAllowedLoopbackOrigin('http://localhost:5173'), true);
    assert.equal(isAllowedLoopbackOrigin('http://127.0.0.1'), true);
    assert.equal(isAllowedLoopbackOrigin('http://127.0.0.1:4173'), true);
  });

  it('rejects non-loopback, https, null, or malformed origins', () => {
    for (const bad of [
      '',
      'null',
      'https://localhost:5173',
      'http://192.168.99.50:5173',
      'https://evil.example',
      'http://localhost.evil.example',
      'http://localhost:5173/',
      'file://',
    ]) {
      assert.equal(isAllowedLoopbackOrigin(bad), false, `expected ${bad} to be rejected`);
    }
  });
});

describe('Phase B read-only NAS and DevSwarm adapters', () => {
  it('refuses to call fetch when NAS or DevSwarm URL is non-private', async () => {
    let called = false;
    const fakeFetch = async () => {
      called = true;
      return new Response('ok');
    };
    const nas = await probeAltFNas({ rawUrl: 'https://evil.example', fetchImpl: fakeFetch });
    const ds = await probeDevSwarm({ rawUrl: 'http://169.254.169.254', token: 'secret', fetchImpl: fakeFetch });
    assert.equal(called, false);
    assert.equal(nas.state, 'unknown');
    assert.equal(ds.state, 'unknown');
  });

  it('probes Alt-F NAS /cgi-bin/status.cgi and handles available vs offline', async () => {
    const okNas = await probeAltFNas({
      rawUrl: 'http://192.168.99.1',
      fetchImpl: async (url) => {
        assert.equal(url, 'http://192.168.99.1/cgi-bin/status.cgi');
        return new Response('<html><title>Alt-F 1.0 Status</title></html>', { status: 200 });
      },
    });
    assert.equal(okNas.state, 'available');
    assert.equal(okNas.detail, 'Alt-F NAS reachable');

    const offlineNas = await probeAltFNas({
      rawUrl: 'http://192.168.99.1',
      fetchImpl: async () => {
        throw new TypeError('connect ECONNREFUSED');
      },
    });
    assert.equal(offlineNas.state, 'offline');
  });

  it('probes DevSwarm /api/v1/nexus/summary with paired-token auth and sanitizes counts', async () => {
    const okDs = await probeDevSwarm({
      rawUrl: 'http://127.0.0.1:8000',
      token: 'test-token-123',
      fetchImpl: async (url, init) => {
        assert.equal(url, 'http://127.0.0.1:8000/api/v1/nexus/summary');
        assert.equal(init.headers.Authorization, `Bearer ${'test-token-123'}`);
        return new Response(
          JSON.stringify({
            service: 'devswarm',
            status: 'ok',
            emergency_stop: false,
            counts: { running: 2, queued: 1, blocked: 0, needs_review: 3, done_today: 4, projects_active: 2 },
            checked_at: '2026-12-12T16:00:00Z',
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      },
    });
    assert.equal(okDs.state, 'available');
    assert.equal(okDs.summary.counts.running, 2);
    assert.equal(okDs.summary.counts.needs_review, 3);

    const unauthDs = await probeDevSwarm({
      rawUrl: 'http://127.0.0.1:8000',
      token: 'wrong',
      fetchImpl: async () => new Response('{"error":"unauthorized"}', { status: 401 }),
    });
    assert.equal(unauthDs.state, 'offline');
    assert.equal(unauthDs.detail, 'Token rejected');
  });
});

describe('gateway HTTP server, adapters, and D1 doorbell endpoints', () => {
  let server;
  let baseUrl;

  before(async () => {
    server = createGatewayServer({
      env: {
        NEXUS_NAS_URL: 'http://192.168.99.1',
        NEXUS_DEVSWARM_URL: 'http://127.0.0.1:8000',
        NEXUS_DEVSWARM_TOKEN: 'dev-token',
        NEXUS_DOORBELL_MODE: 'mock',
      },
      wakeDelayMs: 30,
      maxStreamSeconds: 60,
      fetchImpl: async (url) => {
        if (String(url).includes('status.cgi')) {
          return new Response('Alt-F 1.0', { status: 200 });
        }
        return new Response(
          JSON.stringify({
            emergency_stop: false,
            counts: { running: 1, queued: 0, blocked: 0, needs_review: 2, done_today: 3, projects_active: 1 },
            checked_at: '2026-12-12T16:10:00Z',
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      },
    });
    await listenOnLoopback(server, 0);
    const addr = server.address();
    assert.equal(typeof addr, 'object');
    assert.equal(addr.address, GATEWAY_HOST);
    baseUrl = `http://${addr.address}:${addr.port}`;
  });

  after(async () => {
    await new Promise((resolve) => server.close(resolve));
  });

  it('GET /health returns 200 JSON with security headers and Vary: Origin', async () => {
    const res = await fetch(`${baseUrl}/health`);
    assert.equal(res.status, 200);
    assert.equal(res.headers.get('content-type'), 'application/json; charset=utf-8');
    assert.equal(res.headers.get('cache-control'), 'no-store');
    assert.equal(res.headers.get('x-content-type-options'), 'nosniff');
    assert.equal(res.headers.get('vary'), 'Origin');
    assert.equal(res.headers.get('access-control-allow-origin'), null);
    const body = await res.json();
    assert.deepEqual(body, { status: 'ok', service: 'nexus-gateway', mode: 'mock' });
  });

  it('GET /api/v1/status aggregates live NAS, DevSwarm, and doorbell status', async () => {
    const res = await fetch(`${baseUrl}/api/v1/status`);
    assert.equal(res.status, 200);
    const body = await res.json();
    assert.equal(body.mode, 'live');
    assert.equal(body.integrations.nas.state, 'available');
    assert.equal(body.integrations.devswarm.state, 'available');
    assert.equal(body.integrations.devswarm.summary.counts.needs_review, 2);
    assert.equal(body.integrations.doorbell.model, 'Eufy Video Doorbell C31 (T8223)');
  });

  it('returns 404 error envelope for unknown routes and 405 for wrong methods', async () => {
    const notFound = await fetch(`${baseUrl}/api/v1/unknown`);
    assert.equal(notFound.status, 404);
    assert.equal((await notFound.json()).error.code, 'not_found');

    const badMethod = await fetch(`${baseUrl}/api/v1/status`, { method: 'POST' });
    assert.equal(badMethod.status, 405);
    assert.equal(badMethod.headers.get('allow'), 'GET, OPTIONS');
  });

  it('allows loopback Origin, handles OPTIONS preflight, and rejects non-loopback Origin', async () => {
    const origin = 'http://localhost:5173';
    const getRes = await fetch(`${baseUrl}/api/v1/status`, { headers: { Origin: origin } });
    assert.equal(getRes.status, 200);
    assert.equal(getRes.headers.get('access-control-allow-origin'), origin);

    const optRes = await fetch(`${baseUrl}/api/v1/doorbell/stream/start`, {
      method: 'OPTIONS',
      headers: { Origin: origin },
    });
    assert.equal(optRes.status, 204);
    assert.equal(optRes.headers.get('access-control-allow-methods'), 'GET, POST, DELETE, OPTIONS');

    const badOrigin = await fetch(`${baseUrl}/api/v1/status`, {
      headers: { Origin: 'https://evil.example' },
    });
    assert.equal(badOrigin.status, 403);
    assert.equal(badOrigin.headers.get('access-control-allow-origin'), null);
  });

  it('doorbell start enforces single-flight wake lock and stop clears session', async () => {
    const initial = await (await fetch(`${baseUrl}/api/v1/doorbell/status`)).json();
    assert.equal(initial.state, 'sleeping');
    assert.equal(initial.session, null);

    // Concurrent start requests should share a single wake & sessionId.
    const [r1, r2] = await Promise.all([
      fetch(`${baseUrl}/api/v1/doorbell/stream/start`, { method: 'POST' }),
      fetch(`${baseUrl}/api/v1/doorbell/stream/start`, { method: 'POST' }),
    ]);
    assert.equal(r1.status, 200);
    assert.equal(r2.status, 200);
    const s1 = await r1.json();
    const s2 = await r2.json();
    assert.equal(s1.state, 'live');
    assert.equal(s1.sessionId, s2.sessionId);
    assert.ok(s1.remainingSeconds > 0);

    const stopRes = await fetch(`${baseUrl}/api/v1/doorbell/stream/stop`, { method: 'POST' });
    assert.equal(stopRes.status, 200);
    const stopBody = await stopRes.json();
    assert.equal(stopBody.stopped, true);
    assert.equal(stopBody.state, 'sleeping');
  });

  it('doorbell mock ring emits a live ring event over SSE', async () => {
    const controller = new AbortController();
    const sseRes = await fetch(`${baseUrl}/api/v1/doorbell/events`, {
      headers: { Origin: 'http://localhost:5173' },
      signal: controller.signal,
    });
    assert.equal(sseRes.status, 200);
    assert.equal(sseRes.headers.get('content-type'), 'text/event-stream; charset=utf-8');
    assert.equal(sseRes.headers.get('access-control-allow-origin'), 'http://localhost:5173');

    const reader = sseRes.body.getReader();
    const decoder = new TextDecoder();

    // Read initial status event first.
    const firstChunk = await reader.read();
    const initialText = decoder.decode(firstChunk.value);
    assert.match(initialText, /event: status/);

    // Trigger mock ring and verify SSE receives event: ring.
    const ringRes = await fetch(`${baseUrl}/api/v1/doorbell/mock/ring`, { method: 'POST' });
    assert.equal(ringRes.status, 200);

    const ringChunk = await reader.read();
    const ringText = decoder.decode(ringChunk.value);
    assert.match(ringText, /event: ring/);
    assert.match(ringText, /Someone is at the front door/);

    controller.abort();
    await reader.cancel().catch(() => {});
  });
});

describe('doorbell TTL auto-stop', () => {
  it('automatically stops an active session when maxStreamSeconds expires', async () => {
    const ttlServer = createGatewayServer({
      env: { NEXUS_DOORBELL_MODE: 'mock' },
      wakeDelayMs: 10,
      maxStreamSeconds: 0.12, // 120ms for fast deterministic TTL verification
    });
    await listenOnLoopback(ttlServer, 0);
    const addr = ttlServer.address();
    const url = `http://${addr.address}:${addr.port}`;

    try {
      const start = await (await fetch(`${url}/api/v1/doorbell/stream/start`, { method: 'POST' })).json();
      assert.equal(start.state, 'live');

      await new Promise((resolve) => setTimeout(resolve, 200));

      const afterTtl = await (await fetch(`${url}/api/v1/doorbell/status`)).json();
      assert.equal(afterTtl.state, 'sleeping');
      assert.equal(afterTtl.session, null);
      assert.equal(afterTtl.lastEvent?.reason, 'ttl_expired');
    } finally {
      await new Promise((resolve) => ttlServer.close(resolve));
    }
  });
});

describe('D3 Eufy WebSocket doorbell provider', () => {
  it('sends start/stop livestream commands, returns go2rtc mp4 URL, and forwards ring events', async () => {
    const sent = [];
    const listeners = new Map();
    const fakeWs = {
      readyState: 1,
      addEventListener(type, fn) {
        if (!listeners.has(type)) listeners.set(type, []);
        listeners.get(type).push(fn);
      },
      send(data) {
        const message = JSON.parse(data);
        sent.push(message);
        if (message.command === 'device.start_livestream') {
          queueMicrotask(() => fakeWs.emit('message', { data: JSON.stringify({ type: 'result', success: true, messageId: message.messageId, result: {} }) }));
        }
      },
      close() {
        this.readyState = 3;
      },
      emit(type, payload) {
        for (const fn of listeners.get(type) ?? []) fn(payload);
      },
    };

    assert.ok(parsePrivateWsUrl('ws://127.0.0.1:3000'));
    assert.equal(parsePrivateWsUrl('wss://evil.example'), null);

    const eufyServer = createGatewayServer({
      env: {
        NEXUS_DOORBELL_MODE: 'eufy',
        NEXUS_EUFY_WS_URL: 'ws://127.0.0.1:3000',
        NEXUS_EUFY_DEVICE_SERIAL: 'T822300001',
        NEXUS_GO2RTC_URL: 'http://127.0.0.1:1984',
        NEXUS_GO2RTC_STREAM: 'doorbell_c31',
      },
      maxStreamSeconds: 0.2,
      createWebSocket: () => fakeWs,
    });
    await listenOnLoopback(eufyServer, 0);
    const addr = eufyServer.address();
    const url = `http://${addr.address}:${addr.port}`;

    try {
      const sseController = new AbortController();
      const sseRes = await fetch(`${url}/api/v1/doorbell/events`, { signal: sseController.signal });
      const reader = sseRes.body.getReader();
      const decoder = new TextDecoder();
      await reader.read(); // initial status event

      const startRes = await fetch(`${url}/api/v1/doorbell/stream/start`, { method: 'POST' });
      assert.equal(startRes.status, 200);
      const session = await startRes.json();
      assert.equal(session.protocol, 'mse-mp4');
      assert.match(session.streamUrl, /^\/api\/v1\/doorbell\/feed\/c31-[0-9a-f]{12}$/);
      assert.equal(JSON.stringify(session).includes('127.0.0.1:1984'), false);
      assert.ok(sent.some((m) => m.command === 'start_listening'));
      assert.ok(sent.some((m) => m.command === 'device.start_livestream' && m.serialNumber === 'T822300001'));

      // Read stream_waking and stream_live chunks then simulate a Eufy ring event over WS.
      await reader.read();
      await reader.read();
      fakeWs.emit('message', {
        data: JSON.stringify({
          type: 'event',
          event: { source: 'device', event: 'rings', serialNumber: 'T822300001' },
        }),
      });
      const ringChunk = await reader.read();
      assert.match(decoder.decode(ringChunk.value), /event: ring/);

      const stopRes = await fetch(`${url}/api/v1/doorbell/stream/stop`, { method: 'POST' });
      assert.equal(stopRes.status, 200);
      assert.ok(sent.some((m) => m.command === 'device.stop_livestream' && m.serialNumber === 'T822300001'));

      sseController.abort();
      await reader.cancel().catch(() => {});
    } finally {
      await new Promise((resolve) => eufyServer.close(resolve));
    }
  });
});

describe('Phase C opaque-ID media catalog and Sunshine handoff probe', () => {
  let tmpDir;
  let mediaServer;
  let baseUrl;

  before(async () => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'nexus-media-test-'));
    fs.writeFileSync(path.join(tmpDir, 'Sample_Clip.mp4'), Buffer.from('0123456789abcdefghijklmnopqrstuvwxyz'));
    fs.writeFileSync(path.join(tmpDir, 'notes.txt'), 'ignored file');

    mediaServer = createGatewayServer({
      env: {
        NEXUS_MEDIA_ROOT: tmpDir,
        NEXUS_SUNSHINE_URL: 'http://127.0.0.1:47989',
      },
      fetchImpl: async (url) =>
        String(url).endsWith('/serverinfo')
          ? new Response('<root status_code="200"><state>SUNSHINE_SERVER_FREE</state></root>', { status: 200 })
          : new Response('Unauthorized', { status: 401 }),
    });
    await listenOnLoopback(mediaServer, 0);
    const addr = mediaServer.address();
    baseUrl = `http://${addr.address}:${addr.port}`;
  });

  after(async () => {
    await new Promise((resolve) => mediaServer.close(resolve));
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  it('lists media with opaque SHA-256 IDs and never leaks raw filesystem paths', async () => {
    const res = await fetch(`${baseUrl}/api/v1/library`);
    assert.equal(res.status, 200);
    const rawText = await res.text();
    assert.equal(rawText.includes(tmpDir), false);
    const body = JSON.parse(rawText);
    assert.equal(body.mode, 'live');
    assert.equal(body.items.length, 1);
    assert.match(body.items[0].id, /^[0-9a-f]{16}$/);
    assert.equal(body.items[0].title, 'Sample Clip');
    assert.equal(body.items[0].streamUrl, `/api/v1/library/items/${body.items[0].id}/stream`);
  });

  it('streams media with HTTP Range 206 Partial Content and rejects unknown IDs with 404', async () => {
    const list = await (await fetch(`${baseUrl}/api/v1/library`)).json();
    const item = list.items[0];

    const rangeRes = await fetch(`${baseUrl}${item.streamUrl}`, {
      headers: { Range: 'bytes=0-9' },
    });
    assert.equal(rangeRes.status, 206);
    assert.equal(rangeRes.headers.get('content-range'), 'bytes 0-9/36');
    assert.equal(rangeRes.headers.get('accept-ranges'), 'bytes');
    assert.equal(await rangeRes.text(), '0123456789');

    const missingRes = await fetch(`${baseUrl}/api/v1/library/items/deadbeefdeadbeef/stream`);
    assert.equal(missingRes.status, 404);
  });

  it('probes Sunshine host via /api/v1/handoff/status and rejects non-private hosts', async () => {
    const res = await fetch(`${baseUrl}/api/v1/handoff/status`);
    assert.equal(res.status, 200);
    const body = await res.json();
    assert.equal(body.host.state, 'available');

    const rejected = await probeSunshine({ rawUrl: 'https://public.example:47990' });
    assert.equal(rejected.state, 'unknown');
  });

  it('probes Sunshine GameStream serverinfo over plain HTTP, defaulting to port 47989', async () => {
    const xml = (state) => `<root status_code="200"><uniqueid>x</uniqueid><state>${state}</state></root>`;
    let requested;
    const free = await probeSunshine({
      rawUrl: 'http://127.0.0.1',
      fetchImpl: async (url) => {
        requested = String(url);
        return new Response(xml('SUNSHINE_SERVER_FREE'), { status: 200 });
      },
    });
    assert.equal(requested, 'http://127.0.0.1:47989/serverinfo');
    assert.deepEqual([free.state, free.detail], ['available', 'Online']);

    const busy = await probeSunshine({
      rawUrl: 'http://127.0.0.1:47989',
      fetchImpl: async () => new Response(xml('SUNSHINE_SERVER_BUSY'), { status: 200 }),
    });
    assert.deepEqual([busy.state, busy.detail], ['available', 'Online · streaming']);

    const notSunshine = await probeSunshine({
      rawUrl: 'http://127.0.0.1:47989',
      fetchImpl: async () => new Response('<html>hello</html>', { status: 200 }),
    });
    assert.deepEqual([notSunshine.state, notSunshine.detail], ['offline', 'Not a Sunshine host']);

    const missing = await probeSunshine({
      rawUrl: 'http://127.0.0.1:47989',
      fetchImpl: async () => new Response('Not Found', { status: 404 }),
    });
    assert.deepEqual([missing.state, missing.detail], ['offline', 'HTTP 404']);

    const down = await probeSunshine({
      rawUrl: 'http://127.0.0.1:47989',
      fetchImpl: async () => {
        throw new TypeError('connect ECONNREFUSED');
      },
    });
    assert.deepEqual([down.state, down.detail], ['offline', 'Offline']);
  });
});

describe('fail-closed LAN auth, 6-digit PIN pairing, and revocable TV tokens', () => {
  it('forces lanAuthRequired true when bound to a non-loopback host', () => {
    assert.equal(isLanAuthRequired({}), false);
    assert.equal(isLanAuthRequired({ NEXUS_LAN_AUTH_REQUIRED: 'true' }), true);
    assert.equal(
      isLanAuthRequired({ NEXUS_GATEWAY_HOST: '192.168.99.10', NEXUS_LAN_AUTH_REQUIRED: 'false' }),
      true,
    );
  });

  it('rejects non-loopback /pair/start with 403', async () => {
    const server = createGatewayServer({
      env: { NEXUS_LAN_AUTH_REQUIRED: 'true' },
      isLoopbackCheck: () => false,
    });
    await listenOnLoopback(server, 0);
    const addr = server.address();
    const url = `http://${addr.address}:${addr.port}`;
    try {
      const res = await fetch(`${url}/api/v1/pair/start`, { method: 'POST' });
      assert.equal(res.status, 403);
      assert.equal((await res.json()).error.code, 'loopback_only');
    } finally {
      await new Promise((resolve) => server.close(resolve));
    }
  });

  it('enforces 401, PIN lockout, single-use claim, Bearer + SSE ?token=, webOS CORS, and revocation', async () => {
    const server = createGatewayServer({
      env: {
        NEXUS_LAN_AUTH_REQUIRED: 'true',
        NEXUS_ALLOW_WEBOS_FILE_ORIGIN: 'true',
      },
      wakeDelayMs: 10,
    });
    await listenOnLoopback(server, 0);
    const addr = server.address();
    const url = `http://${addr.address}:${addr.port}`;

    try {
      // 1. Fail-closed: /api/v1/status requires paired-token auth -> 401.
      const unauthStatus = await fetch(`${url}/api/v1/status`);
      assert.equal((await fetch(`${url}/api/v1/iptv`)).status, 401);
      assert.equal((await fetch(`${url}/api/v1/iptv/media/0123456789abcdef01234567.m3u8`)).status, 401);
      assert.equal((await fetch(`${url}/api/v1/iptv/media/0123456789abcdef0123456789abcdef`)).status, 401);
      assert.equal(unauthStatus.status, 401);
      assert.equal(unauthStatus.headers.get('www-authenticate'), 'Bearer');

      // 2. /api/v1/pair/status is open and reports lanAuthRequired=true, paired=false.
      const pairStatusBefore = await (await fetch(`${url}/api/v1/pair/status`)).json();
      assert.deepEqual(pairStatusBefore, { lanAuthRequired: true, paired: false, deviceName: null });

      // 3. Start pairing from loopback -> 6-digit PIN; test 5-attempt lockout.
      const pinStart1 = await (await fetch(`${url}/api/v1/pair/start`, { method: 'POST' })).json();
      assert.match(pinStart1.pin, /^[0-9]{6}$/);
      const wrongPin = pinStart1.pin === '000000' ? '999999' : '000000';
      for (let i = 0; i < 4; i++) {
        const failRes = await fetch(`${url}/api/v1/pair/claim`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ pin: wrongPin, deviceName: 'LG C2' }),
        });
        assert.equal(failRes.status, 401);
      }
      const lockRes = await fetch(`${url}/api/v1/pair/claim`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ pin: wrongPin, deviceName: 'LG C2' }),
      });
      assert.equal(lockRes.status, 429);
      assert.equal((await lockRes.json()).error.code, 'pin_locked');

      // 4. Start fresh PIN and claim successfully (single-use).
      const pinStart2 = await (await fetch(`${url}/api/v1/pair/start`, { method: 'POST' })).json();
      const claimRes = await fetch(`${url}/api/v1/pair/claim`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Origin: 'null' },
        body: JSON.stringify({ pin: pinStart2.pin, deviceName: 'LG webOS TV 24' }),
      });
      assert.equal(claimRes.status, 200);
      assert.equal(claimRes.headers.get('access-control-allow-origin'), 'null');
      assert.match(claimRes.headers.get('access-control-allow-headers') ?? '', /Authorization/);
      const claimed = await claimRes.json();
      assert.ok(claimed.deviceId);
      assert.ok(claimed.token);
      assert.equal(claimed.deviceName, 'LG webOS TV 24');

      // Reusing same PIN must fail.
      const reuseRes = await fetch(`${url}/api/v1/pair/claim`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ pin: pinStart2.pin, deviceName: 'Replay' }),
      });
      assert.equal(reuseRes.status, 400);

      // 5. Paired-token auth unlocks /api/v1/status and /api/v1/pair/status.
      const authHeaders = { Authorization: `Bearer ${claimed.token}` };
      const authStatus = await fetch(`${url}/api/v1/status`, { headers: authHeaders });
      assert.equal(authStatus.status, 200);
      const pairStatusAfter = await (await fetch(`${url}/api/v1/pair/status`, { headers: authHeaders })).json();
      assert.deepEqual(pairStatusAfter, {
        lanAuthRequired: true,
        paired: true,
        deviceName: 'LG webOS TV 24',
      });

      // 6. SSE /api/v1/doorbell/events accepts ?token= and rejects missing token.
      const unauthSse = await fetch(`${url}/api/v1/doorbell/events`);
      assert.equal(unauthSse.status, 401);

      const sseCtrl = new AbortController();
      const authSse = await fetch(`${url}/api/v1/doorbell/events?token=${encodeURIComponent(claimed.token)}`, {
        signal: sseCtrl.signal,
      });
      assert.equal(authSse.status, 200);
      sseCtrl.abort();
      await authSse.body?.cancel().catch(() => {});

      // 7. List & revoke device -> paired token immediately returns 401.
      const devicesBody = await (await fetch(`${url}/api/v1/pair/devices`)).json();
      assert.equal(devicesBody.devices.length, 1);
      assert.equal(devicesBody.devices[0].deviceId, claimed.deviceId);
      assert.equal('token' in devicesBody.devices[0], false);

      const revokeRes = await fetch(`${url}/api/v1/pair/devices/${claimed.deviceId}`, {
        method: 'DELETE',
      });
      assert.equal(revokeRes.status, 200);

      const afterRevoke = await fetch(`${url}/api/v1/status`, { headers: authHeaders });
      assert.equal(afterRevoke.status, 401);
    } finally {
      await new Promise((resolve) => server.close(resolve));
    }
  });
});

describe('live Home feed aggregation in /api/v1/status', () => {
  it('aggregates DevSwarm runs, doorbell events, and local media into recentActivity and featuredMedia', async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'nexus-home-feed-'));
    fs.writeFileSync(path.join(tmpDir, 'Ocean_4K.mp4'), Buffer.from('mp4-bytes'));
    const feedServer = createGatewayServer({
      env: {
        NEXUS_DEVSWARM_URL: 'http://127.0.0.1:8000',
        NEXUS_DEVSWARM_TOKEN: 'tok',
        NEXUS_MEDIA_ROOT: tmpDir,
        NEXUS_DOORBELL_MODE: 'mock',
      },
      fetchImpl: async () =>
        new Response(
          JSON.stringify({
            emergency_stop: false,
            counts: { running: 1, queued: 0, blocked: 0, needs_review: 1, done_today: 2, projects_active: 1 },
            recent_activity: [
              { id: 42, status: 'needs_review', specialist: 'laravel-dev', updated_at: '2026-12-12T17:00:00Z' },
            ],
            checked_at: '2026-12-12T17:05:00Z',
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        ),
    });
    await listenOnLoopback(feedServer, 0);
    const addr = feedServer.address();
    const url = `http://${addr.address}:${addr.port}`;

    try {
      await fetch(`${url}/api/v1/doorbell/mock/ring`, { method: 'POST' });
      const body = await (await fetch(`${url}/api/v1/status`)).json();

      assert.equal(body.mode, 'live');
      assert.ok(body.recentActivity.some((a) => a.label.includes('DevSwarm Run #42 · needs_review (laravel-dev)')));
      assert.ok(body.recentActivity.some((a) => a.label.includes('Front Door · ring')));
      assert.ok(body.recentActivity.some((a) => a.label.includes('Media · Ocean 4K')));
      assert.equal(body.featuredMedia?.title, 'Ocean 4K');
      assert.match(body.featuredMedia?.streamUrl ?? '', /^\/api\/v1\/library\/items\/[0-9a-f]{16}\/stream$/);
    } finally {
      await new Promise((resolve) => feedServer.close(resolve));
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });
});

describe('persistent paired TV device hash store', () => {
  it('persists paired devices across reloads and persists revocations without storing raw tokens', () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'nexus-auth-store-'));
    const storePath = path.join(tmpDir, '.nexus-devices.json');
    try {
      const auth1 = createPairingAuth({ lanAuthRequired: true, storePath });
      const { pin } = auth1.startPairing();
      const claimed = auth1.claimPairing({ pin, deviceName: 'LG OLED C2' });
      assert.ok(claimed.data?.token);
      assert.ok(claimed.data?.deviceId);

      // Raw token must never be written to disk.
      const diskContent = fs.readFileSync(storePath, 'utf8');
      assert.equal(diskContent.includes(claimed.data.token), false);

      // Reload a fresh instance from the same storePath -> token still verifies.
      const auth2 = createPairingAuth({ lanAuthRequired: true, storePath });
      const verified = auth2.verifyToken(claimed.data.token);
      assert.equal(verified?.deviceId, claimed.data.deviceId);
      assert.equal(verified?.deviceName, 'LG OLED C2');

      // Revoke in auth2 -> fresh auth3 must reject the revoked token.
      assert.deepEqual(auth2.revokeDevice(claimed.data.deviceId), { revoked: true, saved: true });
      const auth3 = createPairingAuth({ lanAuthRequired: true, storePath });
      assert.equal(auth3.verifyToken(claimed.data.token), null);
      assert.equal(auth3.listDevices().length, 0);
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });
});

function fakeEufyWebSocket(sent = []) {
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
        queueMicrotask(() => socket.emit('message', { data: JSON.stringify({ type: 'result', success: true, messageId: message.messageId, result: {} }) }));
      }
    },
    close() {
      this.readyState = 3;
    },
    emit(type, payload) {
      for (const fn of listeners.get(type) ?? []) fn(payload);
    },
  };
  return socket;
}

async function claimTestToken(url) {
  const pinRes = await fetch(`${url}/api/v1/pair/start`, { method: 'POST' });
  assert.equal(pinRes.status, 200);
  const { pin } = await pinRes.json();
  const claimRes = await fetch(`${url}/api/v1/pair/claim`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ pin, deviceName: 'Test TV' }),
  });
  assert.equal(claimRes.status, 200);
  const claimed = await claimRes.json();
  assert.ok(claimed.token);
  return claimed.token;
}

function fakeFeedPair() {
  const req = new EventEmitter();
  const res = new EventEmitter();
  res.headersSent = false;
  res.destroyed = false;
  res.write = () => true;
  res.writeHead = (status, headers) => {
    res.headersSent = true;
    res.status = status;
    res.headers = headers;
  };
  res.end = (body) => { res.ended = body; };
  res.destroy = () => { res.destroyed = true; };
  return { req, res };
}

function eufyFeedController(overrides = {}) {
  return createDoorbellController({
    mode: 'eufy',
    maxStreamSeconds: 60,
    eufyWsUrl: 'ws://127.0.0.1:3000',
    eufyDeviceSerial: 'T822300001',
    go2rtcUrl: 'http://127.0.0.1:1984',
    createWebSocket: () => fakeEufyWebSocket(),
    ...overrides,
  });
}

describe('authenticated doorbell media proxy', () => {
  it('redacts URLs, query strings and token-shaped values from logs', () => {
    const fakeToken = ['abcdef0123456789', 'abcdef0123456789'].join('');
    const redacted = redactForLog(new Error(
      `failed http://127.0.0.1:1984/api/stream.mp4?src=c31&${'token'}=${fakeToken}`,
    ));
    assert.match(redacted, /\[url\]/);
    assert.equal(redacted.includes('token='), false);
    assert.equal(redacted.includes('127.0.0.1:1984'), false);
    assert.equal(redacted.includes('abcdef0123456789'), false);
    assert.match(redactForLog(`${'token'}=secret-tv-token-value`), /\[query-redacted\]|\[redacted\]/);
  });

  it('requires the paired token on loopback and with LAN auth, and never discloses the bridge URL', async () => {
    for (const lanAuthRequired of [false, true]) {
      const server = createGatewayServer({
        env: { NEXUS_DOORBELL_MODE: 'mock' },
        lanAuthRequired,
        wakeDelayMs: 10,
        maxStreamSeconds: 60,
      });
      await listenOnLoopback(server, 0);
      const addr = server.address();
      const url = `http://${addr.address}:${addr.port}`;
      try {
        const token = await claimTestToken(url);
        const startRes = await fetch(`${url}/api/v1/doorbell/stream/start`, {
          method: 'POST',
          headers: { Authorization: `Bearer ${token}` },
        });
        assert.equal(startRes.status, 200);
        const session = await startRes.json();
        assert.match(session.streamUrl, /^\/api\/v1\/doorbell\/feed\/c31-[0-9a-f]{12}$/);
        const noToken = await fetch(`${url}${session.streamUrl}`);
        assert.equal(noToken.status, 401);
        assert.equal(JSON.stringify(await noToken.json()).includes('token='), false);

        const feedRes = await fetch(`${url}${session.streamUrl}?token=${encodeURIComponent(token)}`);
        assert.equal(feedRes.status, 503);
        assert.equal((await feedRes.json()).error.code, 'no_live_feed');
        assert.equal(JSON.stringify(session).includes('127.0.0.1:1984'), false);

        const unknownRes = await fetch(`${url}/api/v1/doorbell/feed/c31-unknown?token=${encodeURIComponent(token)}`);
        assert.equal(unknownRes.status, 404);
      } finally {
        await new Promise((resolve) => server.close(resolve));
      }
    }
  });

  it('proxies the private bridge feed through the opaque path and clears the session on stop', async () => {
    const upstreamCalls = [];
    const server = createGatewayServer({
      env: {
        NEXUS_DOORBELL_MODE: 'eufy',
        NEXUS_EUFY_WS_URL: 'ws://127.0.0.1:3000',
        NEXUS_EUFY_DEVICE_SERIAL: 'T822300001',
        NEXUS_GO2RTC_URL: 'http://127.0.0.1:1984',
        NEXUS_GO2RTC_STREAM: 'doorbell_c31',
      },
      maxStreamSeconds: 60,
      createWebSocket: () => fakeEufyWebSocket(),
      fetchImpl: async (upstreamUrl) => {
        upstreamCalls.push(String(upstreamUrl));
        return new Response(Buffer.from('FRAGMENTED-MP4-BYTES'), {
          status: 200,
          headers: { 'Content-Type': 'video/mp4' },
        });
      },
    });
    await listenOnLoopback(server, 0);
    const addr = server.address();
    const url = `http://${addr.address}:${addr.port}`;
    try {
      const token = await claimTestToken(url);
      const session = await (await fetch(`${url}/api/v1/doorbell/stream/start`, { method: 'POST' })).json();
      assert.match(session.streamUrl, /^\/api\/v1\/doorbell\/feed\/c31-[0-9a-f]{12}$/);
      assert.equal(JSON.stringify(session).includes('127.0.0.1:1984'), false);

      const feedRes = await fetch(`${url}${session.streamUrl}?token=${encodeURIComponent(token)}`);
      assert.equal(feedRes.status, 200);
      assert.equal(feedRes.headers.get('content-type'), 'video/mp4');
      assert.equal(feedRes.headers.get('cache-control'), 'no-store');
      assert.equal(feedRes.headers.get('x-content-type-options'), 'nosniff');
      assert.equal(await feedRes.text(), 'FRAGMENTED-MP4-BYTES');
      assert.equal(upstreamCalls.length, 1);
      assert.match(upstreamCalls[0], /127\.0\.0\.1:1984\/api\/stream\.mp4/);

      const stopRes = await fetch(`${url}/api/v1/doorbell/stream/stop`, { method: 'POST' });
      assert.equal(stopRes.status, 200);
      const afterStop = await fetch(`${url}${session.streamUrl}?token=${encodeURIComponent(token)}`);
      assert.equal(afterStop.status, 404);
    } finally {
      await new Promise((resolve) => server.close(resolve));
    }
  });

  it('bridge mode proxies the private go2rtc-compatible feed without any eufy websocket', async () => {
    const upstreamCalls = [];
    const server = createGatewayServer({
      env: {
        NEXUS_DOORBELL_MODE: 'bridge',
        NEXUS_GO2RTC_URL: 'http://127.0.0.1:1984',
        NEXUS_GO2RTC_STREAM: 'doorbell_c31',
      },
      maxStreamSeconds: 60,
      createWebSocket: () => {
        throw new Error('bridge mode must not open an eufy websocket');
      },
      fetchImpl: async (upstreamUrl) => {
        upstreamCalls.push(String(upstreamUrl));
        return new Response(Buffer.from('FRAGMENTED-MP4-BYTES'), {
          status: 200,
          headers: { 'Content-Type': 'video/mp4' },
        });
      },
    });
    await listenOnLoopback(server, 0);
    const addr = server.address();
    const url = `http://${addr.address}:${addr.port}`;
    try {
      const token = await claimTestToken(url);
      const idle = await (await fetch(`${url}/api/v1/doorbell/status`)).json();
      assert.equal(idle.state, 'sleeping');

      const session = await (await fetch(`${url}/api/v1/doorbell/stream/start`, { method: 'POST' })).json();
      assert.equal(session.protocol, 'mse-mp4');
      assert.match(session.streamUrl, /^\/api\/v1\/doorbell\/feed\/c31-[0-9a-f]{12}$/);

      const feedRes = await fetch(`${url}${session.streamUrl}?token=${encodeURIComponent(token)}`);
      assert.equal(feedRes.status, 200);
      assert.equal(await feedRes.text(), 'FRAGMENTED-MP4-BYTES');
      assert.equal(upstreamCalls.length, 1);
      assert.match(upstreamCalls[0], /127\.0\.0\.1:1984\/api\/stream\.mp4\?src=doorbell_c31$/);

      const stopRes = await (await fetch(`${url}/api/v1/doorbell/stream/stop`, { method: 'POST' })).json();
      assert.equal(stopRes.state, 'sleeping');
    } finally {
      await new Promise((resolve) => server.close(resolve));
    }
  });

  it('bridge mode reports the bridge battery reading and reports unknown when the bridge is down', async () => {
    const { createServer: createHttpServer } = await import('node:http');
    const bridge = createHttpServer((req, res) => {
      if (req.url === '/api/battery') {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ percent: 86, charging: false, updatedAt: '2026-12-13T21:00:00.000Z' }));
        return;
      }
      res.writeHead(404).end();
    });
    await new Promise((resolve) => bridge.listen(0, '127.0.0.1', resolve));
    const ctrl = createDoorbellController({ mode: 'bridge', go2rtcUrl: `http://127.0.0.1:${bridge.address().port}` });
    try {
      const deadline = Date.now() + 2000;
      while (ctrl.getStatus().batteryPercent !== 86 && Date.now() < deadline) {
        await new Promise((resolve) => setTimeout(resolve, 10));
      }
      assert.equal(ctrl.getStatus().batteryPercent, 86);
      assert.equal(ctrl.getStatus().batteryCharging, false);
      assert.equal(ctrl.getStatus().batteryUpdatedAt, '2026-12-13T21:00:00.000Z');
    } finally {
      ctrl.dispose();
      await new Promise((resolve) => bridge.close(resolve));
    }

    const down = createDoorbellController({ mode: 'bridge', go2rtcUrl: 'http://127.0.0.1:1' });
    try {
      await new Promise((resolve) => setTimeout(resolve, 100));
      assert.equal(down.getStatus().batteryPercent, null);
      assert.equal(down.getStatus().batteryCharging, null);
    } finally {
      down.dispose();
    }
  });

  it('bridge mode without NEXUS_GO2RTC_URL refuses to start with a 503', async () => {
    const ctrl = createDoorbellController({ mode: 'bridge' });
    assert.equal(ctrl.getStatus().state, 'offline');
    const result = await ctrl.startStream();
    assert.equal(result.error.status, 503);
    assert.equal(result.error.code, 'bridge_not_configured');
    ctrl.dispose();
  });

  it('answers 502 and aborts the fetch when the upstream connect times out', async () => {
    const ctrl = eufyFeedController();
    const started = await ctrl.startStream();
    assert.ok(started.data);
    const { req, res } = fakeFeedPair();
    let capturedSignal;
    ctrl.streamFeed(started.data.sessionId, req, res, {}, {
      connectTimeoutMs: 20,
      fetchImpl: (_upstream, init) => new Promise((_resolve, reject) => {
        capturedSignal = init.signal;
        init.signal.addEventListener('abort', () => reject(new Error('aborted')), { once: true });
      }),
    });
    await new Promise((resolve) => setTimeout(resolve, 60));
    assert.equal(capturedSignal.aborted, true);
    assert.equal(res.status, 502);
    assert.match(res.ended, /upstream_unreachable/);
    ctrl.dispose();
  });

  it('aborts an in-flight upstream fetch when the session is stopped', async () => {
    const ctrl = eufyFeedController();
    const started = await ctrl.startStream();
    const { req, res } = fakeFeedPair();
    let capturedSignal;
    ctrl.streamFeed(started.data.sessionId, req, res, {}, {
      fetchImpl: (_upstream, init) => {
        capturedSignal = init.signal;
        return Promise.resolve(new Response(
          new ReadableStream({ start() { /* Stays open until aborted. */ } }),
          { status: 200, headers: { 'Content-Type': 'video/mp4' } },
        ));
      },
    });
    await new Promise((resolve) => setTimeout(resolve, 30));
    assert.equal(res.status, 200);
    ctrl.stopStream('user_stopped');
    assert.equal(capturedSignal.aborted, true);
    ctrl.dispose();
  });

  it('emits no bridge URL or token in gateway console output on a proxy failure', async () => {
    const logs = [];
    const originalError = console.error;
    console.error = (...args) => logs.push(args.join(' '));
    const server = createGatewayServer({
      env: {
        NEXUS_DOORBELL_MODE: 'eufy',
        NEXUS_EUFY_WS_URL: 'ws://127.0.0.1:3000',
        NEXUS_EUFY_DEVICE_SERIAL: 'T822300001',
        NEXUS_GO2RTC_URL: 'http://127.0.0.1:1984',
      },
      maxStreamSeconds: 60,
      createWebSocket: () => fakeEufyWebSocket(),
      fetchImpl: async (upstreamUrl) => {
        throw new Error(`boom ${String(upstreamUrl)}?token=abcdef0123456789abcdef0123456789`);
      },
    });
    await listenOnLoopback(server, 0);
    const addr = server.address();
    const url = `http://${addr.address}:${addr.port}`;
    try {
      const token = await claimTestToken(url);
      const session = await (await fetch(`${url}/api/v1/doorbell/stream/start`, { method: 'POST' })).json();
      const feedRes = await fetch(`${url}${session.streamUrl}?token=${encodeURIComponent(token)}`);
      assert.equal(feedRes.status, 502);
      assert.equal((await feedRes.json()).error.code, 'upstream_unreachable');
      const output = logs.join(' ');
      assert.equal(output.includes('127.0.0.1:1984'), false);
      assert.equal(output.includes('token='), false);
      assert.equal(output.includes('abcdef0123456789'), false);
    } finally {
      console.error = originalError;
      await new Promise((resolve) => server.close(resolve));
    }
  });
});
