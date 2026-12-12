import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';
import { DEFAULT_GATEWAY_PORT, GATEWAY_HOST, readGatewayPort } from '../src/config.mjs';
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

describe('gateway HTTP server', () => {
  let server;
  let baseUrl;

  before(async () => {
    server = createGatewayServer();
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

  it('GET /api/v1/status returns 200 JSON mock status payload', async () => {
    const res = await fetch(`${baseUrl}/api/v1/status`);
    assert.equal(res.status, 200);
    const body = await res.json();
    assert.equal(body.mode, 'mock');
    assert.ok(Array.isArray(body.services));
    assert.equal(body.services.length, 2);
  });

  it('returns 404 error envelope for unknown routes', async () => {
    const res = await fetch(`${baseUrl}/api/v1/unknown`);
    assert.equal(res.status, 404);
    const body = await res.json();
    assert.deepEqual(body, {
      error: { code: 'not_found', message: 'The requested route does not exist.' },
    });
  });

  it('returns 405 error envelope with Allow header for non-GET methods', async () => {
    const res = await fetch(`${baseUrl}/api/v1/status`, { method: 'POST' });
    assert.equal(res.status, 405);
    assert.equal(res.headers.get('allow'), 'GET, OPTIONS');
    const body = await res.json();
    assert.deepEqual(body, {
      error: { code: 'method_not_allowed', message: 'Only GET is supported on this route.' },
    });
  });

  it('allows loopback Origin on GET and echoes Access-Control-Allow-Origin', async () => {
    const origin = 'http://localhost:5173';
    const res = await fetch(`${baseUrl}/api/v1/status`, { headers: { Origin: origin } });
    assert.equal(res.status, 200);
    assert.equal(res.headers.get('access-control-allow-origin'), origin);
    assert.equal(res.headers.get('vary'), 'Origin');
  });

  it('handles OPTIONS preflight for loopback Origin with 204', async () => {
    const origin = 'http://127.0.0.1:5173';
    const res = await fetch(`${baseUrl}/api/v1/status`, {
      method: 'OPTIONS',
      headers: { Origin: origin },
    });
    assert.equal(res.status, 204);
    assert.equal(res.headers.get('access-control-allow-origin'), origin);
    assert.equal(res.headers.get('access-control-allow-methods'), 'GET, OPTIONS');
    assert.equal(res.headers.get('vary'), 'Origin');
  });

  it('rejects non-loopback Origin with 403 and no ACAO header', async () => {
    const res = await fetch(`${baseUrl}/api/v1/status`, {
      headers: { Origin: 'https://evil.example' },
    });
    assert.equal(res.status, 403);
    assert.equal(res.headers.get('access-control-allow-origin'), null);
    assert.equal(res.headers.get('vary'), 'Origin');
    const body = await res.json();
    assert.equal(body.error.code, 'origin_not_allowed');
  });
});
