import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, before, describe, it } from 'node:test';
import { createGatewayServer, listenOnLoopback } from '../src/server.mjs';

// Gate tests for the IPTV media route. The IPTV file is absent, so no channel resolves and
// no upstream request is made; a response past the gate is therefore 404 or 502, never 401 or 403.

const CHANNEL = '/api/v1/iptv/media/0123456789abcdef.m3u8';
const OPAQUE = '/api/v1/iptv/media/0123456789abcdef0123456789abcdef';

let tempDir;
let absentGuide;

before(() => {
  tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'nexus-iptv-gates-'));
  absentGuide = path.join(tempDir, 'absent.json');
});

after(() => {
  fs.rmSync(tempDir, { recursive: true, force: true });
});

async function start(options) {
  const server = createGatewayServer({
    env: { NEXUS_IPTV_FILE: absentGuide, NEXUS_IPTV_DIR: path.join(tempDir, 'providers') },
    wakeDelayMs: 10,
    ...options,
  });
  await listenOnLoopback(server, 0);
  const addr = server.address();
  return { server, url: `http://${addr.address}:${addr.port}` };
}

function stop(server) {
  return new Promise((resolve) => server.close(resolve));
}

async function claimToken(url) {
  const pinRes = await fetch(`${url}/api/v1/pair/start`, { method: 'POST' });
  assert.equal(pinRes.status, 200);
  const { pin } = await pinRes.json();
  const claimRes = await fetch(`${url}/api/v1/pair/claim`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ pin, deviceName: 'Test TV' }),
  });
  assert.equal(claimRes.status, 200);
  return (await claimRes.json()).token;
}

describe('IPTV media route gates', () => {
  it('with LAN auth on, requires a bearer token and refuses a query-string token', async () => {
    const { server, url } = await start({ lanAuthRequired: true });
    try {
      const token = await claimToken(url);

      assert.equal((await fetch(`${url}${CHANNEL}`)).status, 401);
      assert.equal((await fetch(`${url}${OPAQUE}`)).status, 401);
      assert.equal((await fetch(`${url}${CHANNEL}?token=${token}`)).status, 401, 'query token must not authorise media');
      assert.equal((await fetch(`${url}${OPAQUE}?token=${token}`)).status, 401);
      assert.equal((await fetch(`${url}${CHANNEL}`, { headers: { Authorization: 'Bearer not-a-real-token' } })).status, 401);

      const channel = await fetch(`${url}${CHANNEL}`, { headers: { Authorization: `Bearer ${token}` } });
      assert.equal(channel.status, 404, 'past the gate, an unknown channel is 404');
      assert.equal((await channel.json()).error.code, 'unavailable');

      const opaque = await fetch(`${url}${OPAQUE}`, { headers: { Authorization: `Bearer ${token}` } });
      assert.equal(opaque.status, 502, 'past the gate, an unknown opaque link is 502');
      assert.equal((await opaque.json()).error.code, 'iptv_media_failed');
    } finally {
      await stop(server);
    }
  });

  it('with LAN auth off, loopback playback requires the custom header', async () => {
    const { server, url } = await start({ lanAuthRequired: false, isLoopbackCheck: () => true });
    try {
      const noHeader = await fetch(`${url}${CHANNEL}`);
      assert.equal(noHeader.status, 403);
      assert.equal((await noHeader.json()).error.code, 'playback_forbidden');

      assert.equal((await fetch(`${url}${CHANNEL}`, { headers: { 'X-Nexus-Playback': '0' } })).status, 403);
      assert.equal((await fetch(`${url}${OPAQUE}`)).status, 403);

      const withHeader = await fetch(`${url}${CHANNEL}`, { headers: { 'X-Nexus-Playback': '1' } });
      assert.equal(withHeader.status, 404);
      assert.equal((await withHeader.json()).error.code, 'unavailable');
      assert.equal((await fetch(`${url}${OPAQUE}`, { headers: { 'X-Nexus-Playback': '1' } })).status, 502);
    } finally {
      await stop(server);
    }
  });

  it('with LAN auth off, a non-loopback caller is refused even with the header', async () => {
    const { server, url } = await start({ lanAuthRequired: false, isLoopbackCheck: () => false });
    try {
      const res = await fetch(`${url}${CHANNEL}`, { headers: { 'X-Nexus-Playback': '1' } });
      assert.equal(res.status, 403);
      assert.equal((await res.json()).error.code, 'playback_forbidden');
    } finally {
      await stop(server);
    }
  });
});
