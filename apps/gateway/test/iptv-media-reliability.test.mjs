import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, before, describe, it } from 'node:test';
import { createMediaFailureLog, createMediaHandler } from '../src/routes.mjs';
import { createIptvService } from '../src/iptv.mjs';
import { createProviderStore } from '../src/iptv-store.mjs';
import { buildSnapshot, parsePlaylist } from '../src/iptv-source.mjs';

const CHANNEL_URL = 'https://stream.example.test/live/channel.m3u8';
const MANIFEST = '#EXTM3U\n#EXT-X-TARGETDURATION:4\n#EXTINF:4.0,\nseg0.ts\n';
const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

function fakeResponse() {
  const res = { status: 0, headers: {}, body: undefined, listeners: {} };
  res.once = (event, listener) => { res.listeners[event] = listener; return res; };
  res.writeHead = (status, headers = {}) => { res.status = status; res.headers = { ...res.headers, ...headers }; return res; };
  res.setHeader = (name, value) => { res.headers[name] = value; };
  res.end = (body) => { res.body = body; res.ended = true; };
  return res;
}

describe('media failure log', () => {
  it('logs the first failure at once and collapses repeats into one count', async () => {
    const lines = [];
    const record = createMediaFailureLog({ intervalMs: 20, log: (line) => lines.push(line) });
    record('request failed (segment, timeout), returning 502');
    record('request failed (segment, timeout), returning 502');
    record('request failed (segment, timeout), returning 502');
    record('busy (8 requests in flight), returning 503');
    assert.equal(lines.length, 2);
    await wait(50);
    assert.deepEqual(lines.slice(2), ['Nexus IPTV media request failed (segment, timeout), returning 502: 2 more in the last 0.02s.']);
    record('request failed (segment, timeout), returning 502');
    assert.equal(lines.length, 4, 'a new interval logs the first failure again');
  });
});

describe('media handler busy response', () => {
  it('answers 503 with Retry-After when the limit is reached, so players retry', async () => {
    let release;
    const pending = new Promise((resolve) => { release = resolve; });
    const fetchMedia = () => pending;
    const iptv = { revision: async () => 'r1', source: async () => CHANNEL_URL };
    const logged = [];
    const handle = createMediaHandler(iptv, { fetchMedia, maxActive: 1, logFailure: (key) => logged.push(key) });
    const match = ['/api/v1/iptv/media/0123456789abcdef.m3u8', '0123456789abcdef', undefined];

    const first = fakeResponse();
    const firstDone = handle(match, { headers: {} }, first, {});
    await wait(5);
    const second = fakeResponse();
    await handle(match, { headers: {} }, second, {});
    assert.equal(second.status, 503);
    assert.equal(second.headers['Retry-After'], '1');
    assert.match(logged[0], /^busy/);

    release({ url: CHANNEL_URL, status: 200, body: Buffer.from(MANIFEST), contentType: 'application/vnd.apple.mpegurl' });
    await firstDone;
    assert.equal(first.status, 200);
  });
});

describe('guide revision and cache', () => {
  let dir;
  before(() => { dir = fs.mkdtempSync(path.join(os.tmpdir(), 'nexus-iptv-revision-')); });
  after(() => { fs.rmSync(dir, { recursive: true, force: true }); });

  it('keeps the revision while nothing changes and changes it when playback is switched off', async () => {
    const store = createProviderStore({ dir });
    const record = await store.create({ name: 'Rev', playlistUrl: 'https://provider.example.test/list.m3u', playback: true });
    const channels = parsePlaylist(`#EXTM3U\n#EXTINF:-1 tvg-id="a.us",A\n${CHANNEL_URL}\n`, { playback: true });
    fs.writeFileSync(store.snapshotPath(record.id), buildSnapshot({ channels, playback: true, importedAt: '2026-12-16T00:00:00.000Z' }));
    const service = createIptvService({ store });
    const channelId = record.id + channels[0].id;

    const first = await service.revision();
    assert.equal(await service.revision(), first);
    assert.equal(await service.source(channelId), CHANNEL_URL);

    await store.update(record.id, { playback: false });
    const second = await service.revision();
    assert.notEqual(second, first, 'switching playback off must reset relay links');
    assert.equal(await service.source(channelId), null);
  });
});
