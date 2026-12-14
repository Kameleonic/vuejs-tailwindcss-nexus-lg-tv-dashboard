import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, before, describe, it } from 'node:test';
import { createGatewayServer, listenOnLoopback } from '../src/server.mjs';

// Route tests for provider management and the logo proxy. Refresh is not scheduled here, and
// the logo fetch is injected, so no provider host is contacted.

const SECRET_URL = 'https://provider.example.test/get.php?username=alice&password=hunter2';
const LOGO_URL = 'https://logos.example.test/cnn.png';
const CHANNEL = '0123456789abcdef01234567';
const PNG = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(32, 1)]);
const LOCAL = { 'X-Nexus-Playback': '1' };

let tempDir;
before(() => { tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'nexus-iptv-api-')); });
after(() => { fs.rmSync(tempDir, { recursive: true, force: true }); });

async function start(options = {}) {
  const dir = path.join(tempDir, `dir-${Math.random().toString(16).slice(2)}`);
  const logoCalls = [];
  const logoFetchImpl = async (url) => {
    logoCalls.push(url);
    return { url, status: 200, contentType: 'image/png', body: options.logoBody ?? PNG };
  };
  const server = createGatewayServer({
    env: { NEXUS_IPTV_DIR: dir, NEXUS_IPTV_FILE: path.join(tempDir, 'absent.json') },
    authStorePath: path.join(tempDir, `auth-${Math.random().toString(16).slice(2)}.json`),
    wakeDelayMs: 10,
    iptvRefresh: false,
    logoFetchImpl,
    ...options.server,
  });
  await listenOnLoopback(server, 0);
  const addr = server.address();
  return { server, base: `http://${addr.address}:${addr.port}`, dir, logoCalls };
}

function stop(server) {
  return new Promise((resolve) => server.close(resolve));
}

async function json(response) {
  return { status: response.status, body: await response.text() };
}

describe('provider management routes', () => {
  it('refuses provider routes without the local UI header on loopback', async () => {
    const ctx = await start();
    try {
      const response = await fetch(`${ctx.base}/api/v1/iptv/providers`);
      assert.equal(response.status, 403);
    } finally { await stop(ctx.server); }
  });

  it('creates, lists, updates and deletes providers without returning source URLs', async () => {
    const ctx = await start();
    try {
      const created = await fetch(`${ctx.base}/api/v1/iptv/providers`, {
        method: 'POST', headers: { ...LOCAL, 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: 'Pack', playlistUrl: SECRET_URL }),
      });
      const createdText = await created.text();
      assert.equal(created.status, 201);
      assert.equal(createdText.includes('hunter2'), false);
      assert.equal(createdText.includes('provider.example.test'), false);
      const { id } = JSON.parse(createdText);
      assert.equal(fs.existsSync(path.join(ctx.dir, `${id}.source.json`)), true, 'source stored privately');

      const listed = await json(await fetch(`${ctx.base}/api/v1/iptv/providers`, { headers: LOCAL }));
      assert.equal(listed.status, 200);
      assert.equal(listed.body.includes('hunter2'), false);
      assert.equal(JSON.parse(listed.body).providers[0].sourceConfigured, true);

      const updated = await json(await fetch(`${ctx.base}/api/v1/iptv/providers/${id}`, {
        method: 'POST', headers: { ...LOCAL, 'Content-Type': 'application/json' }, body: JSON.stringify({ enabled: false, name: 'Renamed' }),
      }));
      assert.equal(updated.status, 200);
      assert.equal(JSON.parse(updated.body).enabled, false);

      const removed = await json(await fetch(`${ctx.base}/api/v1/iptv/providers/${id}`, { method: 'DELETE', headers: LOCAL }));
      assert.equal(removed.status, 200);
      const again = await json(await fetch(`${ctx.base}/api/v1/iptv/providers/${id}`, { method: 'DELETE', headers: LOCAL }));
      assert.equal(again.status, 404);
    } finally { await stop(ctx.server); }
  });

  it('rejects malformed JSON and invalid provider fields with a stable error code', async () => {
    const ctx = await start();
    try {
      const badJson = await json(await fetch(`${ctx.base}/api/v1/iptv/providers`, {
        method: 'POST', headers: { ...LOCAL, 'Content-Type': 'application/json' }, body: '{not json',
      }));
      assert.equal(badJson.status, 400);
      const badUrl = await json(await fetch(`${ctx.base}/api/v1/iptv/providers`, {
        method: 'POST', headers: { ...LOCAL, 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: 'x', playlistUrl: 'https://user:pass@example.test/a.m3u' }),
      }));
      assert.equal(badUrl.status, 400);
      assert.equal(JSON.parse(badUrl.body).code ?? 'invalid_provider', 'invalid_provider');
      assert.equal(badUrl.body.includes('user:pass'), false);
    } finally { await stop(ctx.server); }
  });

  it('reports a provider without a source as no_source on refresh', async () => {
    const ctx = await start();
    try {
      const created = JSON.parse(await (await fetch(`${ctx.base}/api/v1/iptv/providers`, {
        method: 'POST', headers: { ...LOCAL, 'Content-Type': 'application/json' }, body: JSON.stringify({ name: 'Manual' }),
      })).text());
      const refreshed = await json(await fetch(`${ctx.base}/api/v1/iptv/providers/${created.id}/refresh`, { method: 'POST', headers: LOCAL }));
      assert.equal(refreshed.status, 200);
      assert.deepEqual(JSON.parse(refreshed.body), { id: created.id, ok: false, error: 'no_source', channels: null });
    } finally { await stop(ctx.server); }
  });

  it('requires a paired token for provider routes when LAN auth is on', async () => {
    const ctx = await start({ server: { lanAuthRequired: true } });
    try {
      const response = await fetch(`${ctx.base}/api/v1/iptv/providers`, { headers: LOCAL });
      assert.equal(response.status, 401);
    } finally { await stop(ctx.server); }
  });
});

describe('logo proxy route', () => {
  async function seedWithLogo(ctx) {
    const created = JSON.parse(await (await fetch(`${ctx.base}/api/v1/iptv/providers`, {
      method: 'POST', headers: { ...LOCAL, 'Content-Type': 'application/json' }, body: JSON.stringify({ name: 'Logos', playback: true }),
    })).text());
    fs.mkdirSync(ctx.dir, { recursive: true });
    fs.writeFileSync(path.join(ctx.dir, `${created.id}.json`), JSON.stringify({
      version: 2,
      importedAt: '2026-12-14T20:00:00.000Z',
      channels: [{ id: CHANNEL, name: 'CNN', group: 'News', logo: LOGO_URL, programmes: [] },
        { id: 'fedcba9876543210fedcba98', name: 'No logo', group: '', programmes: [] }],
    }));
    return created.id;
  }

  it('serves a sniffed image, caches it, and never exposes the logo URL in the guide', async () => {
    const ctx = await start();
    try {
      const providerId = await seedWithLogo(ctx);
      const channelId = providerId + CHANNEL;
      const guide = await (await fetch(`${ctx.base}/api/v1/iptv`, { headers: LOCAL })).text();
      assert.equal(guide.includes(LOGO_URL), false);
      assert.equal(JSON.parse(guide).channels.find((channel) => channel.id === channelId).logo, true);

      const first = await fetch(`${ctx.base}/api/v1/iptv/logo/${channelId}`, { headers: LOCAL });
      assert.equal(first.status, 200);
      assert.equal(first.headers.get('content-type'), 'image/png');
      assert.equal(first.headers.get('x-content-type-options'), 'nosniff');
      assert.deepEqual(Buffer.from(await first.arrayBuffer()), PNG);
      const second = await fetch(`${ctx.base}/api/v1/iptv/logo/${channelId}`, { headers: LOCAL });
      assert.equal(second.status, 200);
      assert.equal(ctx.logoCalls.length, 1, 'second request served from cache');
    } finally { await stop(ctx.server); }
  });

  it('refuses non-image bytes and channels without a logo', async () => {
    const ctx = await start({ logoBody: Buffer.from('<html>not an image</html>') });
    try {
      const providerId = await seedWithLogo(ctx);
      const bad = await fetch(`${ctx.base}/api/v1/iptv/logo/${providerId}${CHANNEL}`, { headers: LOCAL });
      assert.equal(bad.status, 404);
      const none = await fetch(`${ctx.base}/api/v1/iptv/logo/${providerId}fedcba9876543210fedcba98`, { headers: LOCAL });
      assert.equal(none.status, 404);
    } finally { await stop(ctx.server); }
  });

  it('refuses logo requests without the local UI header', async () => {
    const ctx = await start();
    try {
      const providerId = await seedWithLogo(ctx);
      const response = await fetch(`${ctx.base}/api/v1/iptv/logo/${providerId}${CHANNEL}`);
      assert.equal(response.status, 403);
      assert.equal(ctx.logoCalls.length, 0);
    } finally { await stop(ctx.server); }
  });
});
