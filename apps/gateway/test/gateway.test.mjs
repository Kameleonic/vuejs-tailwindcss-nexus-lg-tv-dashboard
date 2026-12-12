import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, before, describe, it } from 'node:test';
import { parsePrivateUpstreamUrl, parsePrivateWsUrl, probeAltFNas, probeDevSwarm, probeSunshine } from '../src/adapters.mjs';
import { createPairingAuth } from '../src/auth.mjs';
import { DEFAULT_GATEWAY_PORT, GATEWAY_HOST, isLanAuthRequired, readDoorbellConfig, readGatewayPort } from '../src/config.mjs';
import { isAllowedLoopbackOrigin } from '../src/cors.mjs';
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
    assert.equal(def.mode, 'mock');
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

  it('probes DevSwarm /api/v1/nexus/summary with Bearer token and sanitizes counts', async () => {
    const okDs = await probeDevSwarm({
      rawUrl: 'http://127.0.0.1:8000',
      token: 'test-token-123',
      fetchImpl: async (url, init) => {
        assert.equal(url, 'http://127.0.0.1:8000/api/v1/nexus/summary');
        assert.equal(init.headers.Authorization, 'Bearer test-token-123');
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
    assert.match(ringText, /Front Door Ringing/);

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
        sent.push(JSON.parse(data));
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
      assert.equal(session.streamUrl, 'http://127.0.0.1:1984/api/stream.mp4?src=doorbell_c31');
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
        NEXUS_SUNSHINE_URL: 'http://127.0.0.1:47990',
      },
      fetchImpl: async () => new Response('Unauthorized', { status: 401 }),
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
      // 1. Fail-closed: /api/v1/status requires Bearer token -> 401.
      const unauthStatus = await fetch(`${url}/api/v1/status`);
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

      // 5. Bearer token unlocks /api/v1/status and /api/v1/pair/status.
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

      // 7. List & revoke device -> Bearer token immediately returns 401.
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
      assert.equal(auth2.revokeDevice(claimed.data.deviceId), true);
      const auth3 = createPairingAuth({ lanAuthRequired: true, storePath });
      assert.equal(auth3.verifyToken(claimed.data.token), null);
      assert.equal(auth3.listDevices().length, 0);
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });
});
