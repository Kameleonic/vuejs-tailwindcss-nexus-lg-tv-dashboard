import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, before, describe, it } from 'node:test';
import {
  MOONLIGHT_WEBOS_APP_ID,
  buildMagicPacket,
  computeSunshineAppId,
  createGamingService,
  parseCatalog,
  parseServerInfo,
  readGamingConfig,
} from '../src/gaming.mjs';
import { createGatewayServer, listenOnLoopback } from '../src/server.mjs';

const HOST_UUID = '0f1e2d3c-4b5a-6978-8796-a5b4c3d2e1f0';
const HOST_URL = 'http://192.168.0.20:47989';

function serverInfo({ state = 'SUNSHINE_SERVER_FREE', currentgame = 0, uniqueid = HOST_UUID, status = 200 } = {}) {
  return `<?xml version="1.0" encoding="utf-8"?><root status_code="${status}"><hostname>PC</hostname>`
    + `<uniqueid>${uniqueid}</uniqueid><currentgame>${currentgame}</currentgame><state>${state}</state></root>`;
}

function fakeFetch(handler) {
  const calls = [];
  const impl = async (url, init) => {
    calls.push({ url: String(url), init });
    const out = await handler(String(url));
    if (out instanceof Error) throw out;
    return new Response(out.body, { status: out.status ?? 200 });
  };
  return { impl, calls };
}

let dir;
let catalogFile;

before(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'nexus-gaming-'));
  catalogFile = path.join(dir, 'games.json');
  fs.writeFileSync(path.join(dir, 'hades.png'), Buffer.from([0x89, 0x50, 0x4e, 0x47]));
  fs.writeFileSync(catalogFile, JSON.stringify({
    version: 1,
    games: [
      { id: 'hades-2', title: 'Hades II', platform: 'Steam', sunshineAppName: 'Hades II', art: 'hades.png' },
      { id: 'elden-ring', title: 'Elden Ring', sunshineAppId: 4242 },
    ],
  }));
});

after(() => fs.rmSync(dir, { recursive: true, force: true }));

function service({ fetchHandler = () => ({ body: serverInfo() }), env = {}, sendWake, now } = {}) {
  const fetcher = fakeFetch(fetchHandler);
  const svc = createGamingService({
    env: { NEXUS_GAMING_HOST_URL: HOST_URL, NEXUS_GAMING_CATALOG_FILE: catalogFile, ...env },
    fetchImpl: fetcher.impl,
    sendWake,
    now,
    log: () => {},
  });
  return { svc, fetcher };
}

describe('Sunshine app IDs', () => {
  it('matches CRC-32 of the name as an absolute signed 32-bit value', () => {
    // Vectors computed independently with Python zlib.crc32 + ctypes.c_int32.
    assert.equal(computeSunshineAppId('Hades II'), 525381883);
    assert.equal(computeSunshineAppId('Elden Ring'), 1375002459);
    assert.equal(computeSunshineAppId('Rocket League'), 1512292881);
  });
});

describe('catalogue validation', () => {
  const ok = (games) => parseCatalog({ version: 1, games }, '/catalog');

  it('accepts names and explicit IDs and resolves art inside the catalogue folder', () => {
    const games = ok([
      { id: 'a', title: 'A', sunshineAppName: 'Hades II', art: 'a.webp' },
      { id: 'b', title: 'B', sunshineAppId: 7 },
    ]);
    assert.equal(games[0].appId, 525381883);
    assert.equal(games[0].artType, 'image/webp');
    assert.equal(path.basename(games[0].artPath), 'a.webp');
    assert.equal(games[1].appId, 7);
  });

  it('rejects unsafe or ambiguous entries', () => {
    const bad = [
      [{ id: 'A', title: 'x', sunshineAppId: 1 }],
      [{ id: '../x', title: 'x', sunshineAppId: 1 }],
      [{ id: 'a', title: '', sunshineAppId: 1 }],
      [{ id: 'a', title: 'bad\u0007', sunshineAppId: 1 }],
      [{ id: 'a', title: 'x' }],
      [{ id: 'a', title: 'x', sunshineAppId: 0 }],
      [{ id: 'a', title: 'x', sunshineAppId: 1.5 }],
      [{ id: 'a', title: 'x', sunshineAppId: 2 ** 31 }],
      [{ id: 'a', title: 'x', sunshineAppId: 1, art: '../secret.png' }],
      [{ id: 'a', title: 'x', sunshineAppId: 1, art: 'sub/a.png' }],
      [{ id: 'a', title: 'x', sunshineAppId: 1, art: 'a.svg' }],
      [{ id: 'a', title: 'x', sunshineAppId: 1 }, { id: 'a', title: 'y', sunshineAppId: 2 }],
      [{ id: 'a', title: 'x', sunshineAppId: 9 }, { id: 'b', title: 'y', sunshineAppId: 9 }],
    ];
    for (const games of bad) assert.throws(() => ok(games), { code: 'catalog_invalid' }, JSON.stringify(games));
    assert.throws(() => parseCatalog({ version: 2, games: [] }, '/c'), { code: 'catalog_invalid' });
    assert.throws(() => parseCatalog([], '/c'), { code: 'catalog_invalid' });
  });
});

describe('serverinfo parsing', () => {
  it('reads identity, state and the running app', () => {
    assert.deepEqual(parseServerInfo(serverInfo()), { uniqueId: HOST_UUID, busy: false, currentAppId: 0 });
    assert.deepEqual(
      parseServerInfo(serverInfo({ state: 'SUNSHINE_SERVER_BUSY', currentgame: 4242 })),
      { uniqueId: HOST_UUID, busy: true, currentAppId: 4242 },
    );
  });

  it('rejects malformed, failed or oversized replies', () => {
    assert.equal(parseServerInfo(serverInfo({ uniqueid: 'not-a-uuid' })), null);
    assert.equal(parseServerInfo(serverInfo({ status: 503 })), null);
    assert.equal(parseServerInfo(serverInfo({ state: 'OTHER' })), null);
    assert.equal(parseServerInfo('x'.repeat(20000)), null);
    assert.equal(parseServerInfo(undefined), null);
  });
});

describe('gaming configuration', () => {
  it('builds a 102-byte magic packet and rejects bad MACs', () => {
    const packet = buildMagicPacket('AA:bb:CC:00:11:22');
    assert.equal(packet.length, 102);
    assert.deepEqual([...packet.subarray(0, 6)], [255, 255, 255, 255, 255, 255]);
    assert.deepEqual([...packet.subarray(96)], [0xaa, 0xbb, 0xcc, 0x00, 0x11, 0x22]);
    assert.equal(buildMagicPacket('AA:BB:CC:00:11'), null);
    assert.equal(buildMagicPacket(undefined), null);
  });

  it('only accepts a private plain-HTTP host and a private or limited broadcast address', () => {
    assert.equal(readGamingConfig({ NEXUS_GAMING_HOST_URL: 'http://8.8.8.8:47989' }).hostUrl, null);
    assert.equal(readGamingConfig({ NEXUS_GAMING_HOST_URL: 'https://192.168.0.20:47984' }).hostUrl, null);
    assert.ok(readGamingConfig({ NEXUS_GAMING_HOST_URL: HOST_URL }).hostUrl);
    assert.equal(readGamingConfig({ NEXUS_GAMING_HOST_URL: 'http://192.168.0.20' }).hostUrl.port, '47989');
    assert.equal(readGamingConfig({ NEXUS_GAMING_HOST_URL: 'http://192.168.0.20:8080' }).hostUrl.port, '8080');
    const mac = 'aa:bb:cc:00:11:22';
    assert.ok(readGamingConfig({ NEXUS_GAMING_WOL_MAC: mac }).wake);
    assert.ok(readGamingConfig({ NEXUS_GAMING_WOL_MAC: mac, NEXUS_GAMING_WOL_BROADCAST: '192.168.0.255' }).wake);
    assert.equal(readGamingConfig({ NEXUS_GAMING_WOL_MAC: mac, NEXUS_GAMING_WOL_BROADCAST: '8.8.8.255' }).wake, null);
    assert.equal(readGamingConfig({ NEXUS_GAMING_WOL_MAC: mac, NEXUS_GAMING_WOL_BROADCAST: '127.0.0.1' }).wake, null);
  });
});

describe('gaming service', () => {
  it('lists the catalogue with live host state and calls only /serverinfo', async () => {
    const { svc, fetcher } = service();
    const body = await svc.catalog();
    assert.equal(body.catalog, 'ok');
    assert.deepEqual(body.games, [
      { id: 'hades-2', title: 'Hades II', platform: 'Steam', hasArt: true },
      { id: 'elden-ring', title: 'Elden Ring', platform: null, hasArt: false },
    ]);
    assert.deepEqual(body.host, { state: 'free', currentGame: null });
    assert.equal(body.canWake, false);
    assert.equal(fetcher.calls[0].url, `${HOST_URL}/serverinfo`);
    assert.equal(fetcher.calls[0].init.redirect, 'error');
  });

  it('names the running game only when it is in the catalogue', async () => {
    const known = service({ fetchHandler: () => ({ body: serverInfo({ state: 'SUNSHINE_SERVER_BUSY', currentgame: 4242 }) }) });
    assert.deepEqual((await known.svc.catalog()).host, { state: 'busy', currentGame: { id: 'elden-ring', title: 'Elden Ring' } });
    const unknown = service({ fetchHandler: () => ({ body: serverInfo({ state: 'SUNSHINE_SERVER_BUSY', currentgame: 99 }) }) });
    assert.deepEqual((await unknown.svc.catalog()).host, { state: 'busy', currentGame: { id: null, title: null } });
  });

  it('reports an invalid catalogue without exposing the reason', async () => {
    const badFile = path.join(dir, 'bad.json');
    fs.writeFileSync(badFile, '{"version":1,"games":[{"id":"x"}]}');
    const { svc } = service({ env: { NEXUS_GAMING_CATALOG_FILE: badFile } });
    const body = await svc.catalog();
    assert.equal(body.catalog, 'invalid');
    assert.deepEqual(body.games, []);
  });

  it('returns Moonlight TV launch parameters for a free host', async () => {
    const { svc } = service();
    const result = await svc.launch({ gameId: 'hades-2' });
    assert.equal(result.status, 200);
    assert.deepEqual(result.data, {
      status: 'ready',
      resuming: false,
      launch: { appId: MOONLIGHT_WEBOS_APP_ID, params: { host_uuid: HOST_UUID, host_app_id: 525381883 } },
    });
  });

  it('resumes the same game but refuses to replace a different one', async () => {
    const busy = () => ({ body: serverInfo({ state: 'SUNSHINE_SERVER_BUSY', currentgame: 4242 }) });
    const { svc } = service({ fetchHandler: busy });
    const same = await svc.launch({ gameId: 'elden-ring' });
    assert.equal(same.data.resuming, true);
    const other = await svc.launch({ gameId: 'hades-2' });
    assert.equal(other.error.status, 409);
    assert.equal(other.error.code, 'host_busy');
    assert.deepEqual(other.error.details.currentGame, { id: 'elden-ring', title: 'Elden Ring' });
  });

  it('validates input and configuration before contacting the host', async () => {
    const { svc, fetcher } = service();
    assert.equal((await svc.launch({})).error.status, 400);
    assert.equal((await svc.launch({ gameId: '../x' })).error.status, 400);
    assert.equal((await svc.launch({ gameId: 'missing' })).error.status, 404);
    assert.equal(fetcher.calls.length, 0);
    const unconfigured = service({ env: { NEXUS_GAMING_HOST_URL: '' } });
    assert.equal((await unconfigured.svc.launch({ gameId: 'hades-2' })).error.code, 'gaming_unconfigured');
  });

  it('fails closed when the host is offline and no wake is configured', async () => {
    const { svc } = service({ fetchHandler: () => new Error('ECONNREFUSED') });
    assert.equal((await svc.launch({ gameId: 'hades-2' })).error.code, 'host_offline');
    const garbage = service({ fetchHandler: () => ({ body: '<html>not sunshine</html>' }) });
    assert.equal((await garbage.svc.launch({ gameId: 'hades-2' })).error.code, 'host_offline');
  });

  it('sends one wake packet per cooldown and asks the TV to retry', async () => {
    let clock = 1_000_000;
    const wakes = [];
    const { svc } = service({
      fetchHandler: () => new Error('offline'),
      env: { NEXUS_GAMING_WOL_MAC: 'aa:bb:cc:00:11:22', NEXUS_GAMING_WOL_BROADCAST: '192.168.0.255' },
      sendWake: async (wake) => { wakes.push(wake); },
      now: () => clock,
    });
    const first = await svc.launch({ gameId: 'hades-2' });
    assert.equal(first.status, 202);
    assert.deepEqual(first.data, { status: 'waking', retryAfterSeconds: 15 });
    await svc.launch({ gameId: 'hades-2' });
    assert.equal(wakes.length, 1);
    assert.equal(wakes[0].broadcast, '192.168.0.255');
    clock += 30_000;
    await svc.launch({ gameId: 'hades-2' });
    assert.equal(wakes.length, 2);
  });

  it('lets a failed wake be retried at once', async () => {
    let fail = true;
    const wakes = [];
    const { svc } = service({
      fetchHandler: () => new Error('offline'),
      env: { NEXUS_GAMING_WOL_MAC: 'aa:bb:cc:00:11:22' },
      sendWake: async (wake) => {
        if (fail) throw new Error('EPERM');
        wakes.push(wake);
      },
      now: () => 5_000_000,
    });
    assert.equal((await svc.launch({ gameId: 'hades-2' })).error.code, 'wake_failed');
    fail = false;
    assert.equal((await svc.launch({ gameId: 'hades-2' })).status, 202);
    assert.equal(wakes.length, 1);
  });

  it('reloads the catalogue when the file changes', async () => {
    const file = path.join(dir, 'reload.json');
    const write = (games, mtime) => {
      fs.writeFileSync(file, JSON.stringify({ version: 1, games }));
      fs.utimesSync(file, mtime, mtime);
    };
    write([{ id: 'one', title: 'One', sunshineAppId: 1 }], new Date('2026-01-01T00:00:00Z'));
    const { svc } = service({ env: { NEXUS_GAMING_CATALOG_FILE: file } });
    assert.deepEqual((await svc.catalog()).games.map((g) => g.id), ['one']);
    write([{ id: 'two', title: 'Two', sunshineAppId: 2 }], new Date('2026-01-02T00:00:00Z'));
    assert.deepEqual((await svc.catalog()).games.map((g) => g.id), ['two']);
  });

  it('refuses art that is too large or not a file, and logs it once', async () => {
    const artDir = fs.mkdtempSync(path.join(dir, 'art-'));
    const file = path.join(artDir, 'games.json');
    fs.writeFileSync(path.join(artDir, 'big.png'), Buffer.alloc(2 * 1024 * 1024 + 1));
    fs.mkdirSync(path.join(artDir, 'folder.png'));
    fs.writeFileSync(file, JSON.stringify({ version: 1, games: [
      { id: 'big', title: 'Big', sunshineAppId: 1, art: 'big.png' },
      { id: 'dir', title: 'Dir', sunshineAppId: 2, art: 'folder.png' },
    ] }));
    const logs = [];
    const svc = createGamingService({
      env: { NEXUS_GAMING_CATALOG_FILE: file },
      log: (line) => logs.push(line),
    });
    assert.equal(await svc.art('big'), null);
    assert.equal(await svc.art('big'), null);
    assert.equal(await svc.art('dir'), null);
    assert.equal(logs.length, 2);
  });

  it('serves art only for catalogue entries that name a file', async () => {
    const { svc } = service();
    const art = await svc.art('hades-2');
    assert.equal(art.contentType, 'image/png');
    assert.equal(art.body.length, 4);
    assert.equal(await svc.art('elden-ring'), null);
    assert.equal(await svc.art('../games'), null);
  });
});

describe('gaming routes', () => {
  async function withServer(options, fn) {
    const server = createGatewayServer({ iptvRefresh: false, ...options });
    await listenOnLoopback(server, 0);
    const { address, port } = server.address();
    try {
      await fn(`http://${address}:${port}`);
    } finally {
      await new Promise((resolve) => server.close(resolve));
    }
  }

  it('serves catalogue and art, and requires the local UI header to launch', async () => {
    const { svc } = service();
    await withServer({ env: {}, gaming: svc }, async (url) => {
      const catalog = await fetch(`${url}/api/v1/gaming/catalog`);
      assert.equal(catalog.status, 200);
      assert.equal(catalog.headers.get('cache-control'), 'no-store');
      assert.equal((await catalog.json()).games.length, 2);

      const art = await fetch(`${url}/api/v1/gaming/art/hades-2`);
      assert.equal(art.status, 200);
      assert.equal(art.headers.get('content-type'), 'image/png');
      assert.equal((await fetch(`${url}/api/v1/gaming/art/elden-ring`)).status, 404);

      const launch = (headers) => fetch(`${url}/api/v1/gaming/launch`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...headers },
        body: JSON.stringify({ gameId: 'hades-2' }),
      });
      const forbidden = await launch({});
      assert.equal(forbidden.status, 403);
      const ok = await launch({ 'X-Nexus-Playback': '1' });
      assert.equal(ok.status, 200);
      assert.equal((await ok.json()).launch.params.host_app_id, 525381883);
      assert.equal((await fetch(`${url}/api/v1/gaming/launch`)).status, 405);
    });
  });

  it('returns the running game in the 409 body', async () => {
    const { svc } = service({ fetchHandler: () => ({ body: serverInfo({ state: 'SUNSHINE_SERVER_BUSY', currentgame: 4242 }) }) });
    await withServer({ env: {}, gaming: svc }, async (url) => {
      const res = await fetch(`${url}/api/v1/gaming/launch`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-Nexus-Playback': '1' },
        body: JSON.stringify({ gameId: 'hades-2' }),
      });
      assert.equal(res.status, 409);
      assert.deepEqual(await res.json(), {
        error: {
          code: 'host_busy',
          message: 'Another game is running on the PC. Quit it in Moonlight first.',
          currentGame: { id: 'elden-ring', title: 'Elden Ring' },
        },
      });
    });
  });

  it('requires a paired token on every gaming route when LAN auth is on', async () => {
    const { svc, fetcher } = service();
    const store = path.join(dir, 'auth.json');
    await withServer({ env: { NEXUS_LAN_AUTH_REQUIRED: 'true' }, authStorePath: store, gaming: svc }, async (url) => {
      assert.equal((await fetch(`${url}/api/v1/gaming/catalog`)).status, 401);
      assert.equal((await fetch(`${url}/api/v1/gaming/art/hades-2`)).status, 401);
      assert.equal((await fetch(`${url}/api/v1/gaming/art/hades-2?token=x`)).status, 401);
      const launch = await fetch(`${url}/api/v1/gaming/launch`, { method: 'POST', body: '{"gameId":"hades-2"}' });
      assert.equal(launch.status, 401);
      assert.equal(fetcher.calls.length, 0);
    });
  });
});
