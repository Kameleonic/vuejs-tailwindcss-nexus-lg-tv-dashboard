import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import zlib from 'node:zlib';
import { after, before, describe, it } from 'node:test';
import { createIptvService } from '../src/iptv.mjs';
import { createProviderStore } from '../src/iptv-store.mjs';
import { isRefreshDue, refreshProvider } from '../src/iptv-refresh.mjs';
import { LIMITS, buildSnapshot, inflateGuide, parsePlaylist, parseXmltvProgrammes, xmltvTime } from '../src/iptv-source.mjs';

const PLAYLIST_URL = 'https://provider.example.test/get.php?username=alice&password=hunter2';
const GUIDE_URL = 'https://guide.example.test/xmltv.xml.gz?token=secret123';
const HLS = 'https://stream.example.test/live/cnn.m3u8';
const NOW = Date.parse('2026-12-14T20:30:00Z');

let dir;
before(() => { dir = fs.mkdtempSync(path.join(os.tmpdir(), 'nexus-iptv-refresh-')); });
after(() => { fs.rmSync(dir, { recursive: true, force: true }); });

const PLAYLIST = [
  '#EXTM3U',
  '#EXTINF:-1 tvg-id="cnn.us" tvg-logo="https://logos.example.test/cnn.png" group-title="News",CNN',
  HLS,
  '#EXTINF:-1 tvg-id="bbc.uk" group-title="News",BBC One',
  'https://stream.example.test/bbc.ts',
].join('\n');

const GUIDE = `<?xml version="1.0"?><tv>
<programme start="20261214200000 +0000" stop="20261214210000 +0000" channel="cnn.us"><title lang="en">Evening &amp; News</title></programme>
<programme start="20261214210000 +0000" stop="20261214220000 +0000" channel="cnn.us"><title><![CDATA[Late show]]></title></programme>
<programme start="bogus" stop="20261214220000" channel="cnn.us"><title>Bad time</title></programme>
<programme start="20261214200000" stop="20261214200000" channel="cnn.us"><title>Zero length</title></programme>
<programme start="20261214200000" stop="20261214210000" channel="unknown.channel"><title>Not listed</title></programme>
</tv>`;

function response(status, body) {
  return { url: 'https://example.test/', status, contentType: 'text/plain', body: Buffer.from(body) };
}

function fakeFetch(map) {
  return async (url) => {
    const entry = map[url];
    if (entry instanceof Error) throw entry;
    if (!entry) throw new Error('unexpected url');
    return response(entry.status ?? 200, entry.body);
  };
}

describe('XMLTV time and label rules', () => {
  it('parses offsets and rejects impossible dates', () => {
    assert.equal(xmltvTime('20261214200000 +0000'), Date.parse('2026-12-14T20:00:00Z'));
    assert.equal(xmltvTime('20261214200000 +0100'), Date.parse('2026-12-14T19:00:00Z'));
    assert.equal(xmltvTime('20261214200000'), Date.parse('2026-12-14T20:00:00Z'));
    assert.equal(xmltvTime('20261314200000'), null);
    assert.equal(xmltvTime('20260231200000'), null);
    assert.equal(xmltvTime('20261214200000 +1500'), null);
  });

  it('inflates gzip and refuses oversized output', () => {
    assert.equal(inflateGuide(zlib.gzipSync(Buffer.from('<tv/>'))).toString(), '<tv/>');
    assert.throws(() => inflateGuide(Buffer.alloc(LIMITS.guideBytes + 1)), { kind: 'limit' });
  });
});

describe('playlist and guide parsing', () => {
  it('accepts a channel playlist that carries HLS tags, as the importer does', () => {
    const channels = parsePlaylist('#EXTM3U\n#EXT-X-KEY:METHOD=AES-128\n' + PLAYLIST, { playback: true });
    assert.equal(channels.length, 2);
  });

  it('keeps HLS only when playback is enabled and drops DRM or dynamic tags', () => {
    const off = parsePlaylist(PLAYLIST, { playback: false });
    assert.equal(off.every((channel) => channel.hls === undefined), true);
    const on = parsePlaylist(PLAYLIST, { playback: true });
    assert.equal(on[0].hls, HLS);
    assert.equal(on[0].logo, 'https://logos.example.test/cnn.png');
    assert.throws(() => parsePlaylist('#EXTM3U\n#EXT-X-KEY:METHOD=SAMPLE-AES\n'), { kind: 'hls-playlist' });
    assert.throws(() => parsePlaylist('#EXTM3U\n#EXT-X-SESSION-KEY:METHOD=AES-128\n'), { kind: 'hls-playlist' });
  });

  it('attaches programmes by source ID, skipping invalid and unknown rows', () => {
    const channels = parsePlaylist(PLAYLIST, { playback: true });
    const bytes = Buffer.from(GUIDE, 'utf8');
    parseXmltvProgrammes(bytes, channels);
    const cnn = channels.find((channel) => channel.sourceId === 'cnn.us');
    assert.deepEqual(cnn.programmes.map((programme) => programme.title), ['Evening & News', 'Late show']);
    assert.equal(channels.find((channel) => channel.sourceId === 'bbc.uk').programmes.length, 0);
  });

  it('refuses DOCTYPE in XMLTV', () => {
    const channels = parsePlaylist(PLAYLIST);
    assert.throws(() => parseXmltvProgrammes(Buffer.from('<!DOCTYPE tv [<!ENTITY x "y">]><tv/>'), channels), { kind: 'invalid' });
  });

  it('redacts credentials and links in labels', () => {
    const channels = parsePlaylist('#EXTM3U\n#EXTINF:-1 group-title="x",Name password=hunter2 http://evil.test/a\nhttps://stream.example.test/a.ts\n');
    assert.equal(channels[0].name.includes('hunter2'), false);
    assert.equal(channels[0].name.includes('evil.test'), false);
  });

  it('builds a stable snapshot with a version matching playback', () => {
    const channels = parsePlaylist(PLAYLIST, { playback: true });
    const json = JSON.parse(buildSnapshot({ channels, playback: true, importedAt: '2026-12-14T20:00:00.000Z' }));
    assert.equal(json.version, 2);
    assert.equal(json.channels[0].hls, HLS);
    const legacy = JSON.parse(buildSnapshot({ channels, playback: false, importedAt: '2026-12-14T20:00:00.000Z' }));
    assert.equal(legacy.version, 1);
    assert.equal('hls' in legacy.channels[0], false);
  });
});

describe('provider refresh', () => {
  it('writes a snapshot that the merged guide serves, with no URLs in public output', async () => {
    const storeDir = path.join(dir, 'refresh-ok');
    const store = createProviderStore({ dir: storeDir });
    const provider = await store.create({ name: 'Pack', playback: true, playlistUrl: PLAYLIST_URL, guideUrl: GUIDE_URL });
    const fetchImpl = fakeFetch({
      [PLAYLIST_URL]: { body: PLAYLIST },
      [GUIDE_URL]: { body: zlib.gzipSync(Buffer.from(GUIDE)) },
    });
    const result = await refreshProvider({ store, id: provider.id, now: NOW, fetchImpl });
    assert.deepEqual(result, { ok: true, channels: 2, guide: { exact: 2, caseless: 0, feed: 0, name: 0, none: 0 } });

    const service = createIptvService({ store });
    const data = await service.snapshot(NOW);
    const cnn = data.channels.find((channel) => channel.name === 'CNN');
    assert.equal(cnn.now.title, 'Evening & News');
    assert.equal(cnn.playable, true);
    const json = JSON.stringify(data) + JSON.stringify(await store.list());
    for (const secret of ['hunter2', 'secret123', 'provider.example.test', 'guide.example.test', HLS]) {
      assert.equal(json.includes(secret), false, `public output leaked ${secret}`);
    }
    const record = await store.get(provider.id);
    assert.equal(record.lastError, null);
    assert.equal(record.lastRefreshAt, new Date(NOW).toISOString());
  });

  it('keeps the previous snapshot and records only an error kind when a refresh fails', async () => {
    const storeDir = path.join(dir, 'refresh-fail');
    const store = createProviderStore({ dir: storeDir });
    const provider = await store.create({ name: 'Flaky', playlistUrl: PLAYLIST_URL });
    await refreshProvider({ store, id: provider.id, now: NOW, fetchImpl: fakeFetch({ [PLAYLIST_URL]: { body: PLAYLIST } }) });
    const before = fs.readFileSync(path.join(storeDir, `${provider.id}.json`), 'utf8');

    const failed = await refreshProvider({ store, id: provider.id, now: NOW + 1000, fetchImpl: fakeFetch({ [PLAYLIST_URL]: { status: 503, body: 'no' } }) });
    assert.deepEqual(failed, { ok: false, error: 'fetch_failed' });
    assert.equal(fs.readFileSync(path.join(storeDir, `${provider.id}.json`), 'utf8'), before);

    const record = await store.get(provider.id);
    assert.equal(record.lastError, 'fetch_failed');
    assert.equal(JSON.stringify(record).includes('example.test'), false);
  });

  it('refuses an empty playlist and an HLS-only playlist without replacing the snapshot', async () => {
    const storeDir = path.join(dir, 'refresh-empty');
    const store = createProviderStore({ dir: storeDir });
    const provider = await store.create({ name: 'Empty', playlistUrl: PLAYLIST_URL });
    const empty = await refreshProvider({ store, id: provider.id, now: NOW, fetchImpl: fakeFetch({ [PLAYLIST_URL]: { body: '#EXTM3U\n' } }) });
    assert.equal(empty.error, 'empty');
    const hls = await refreshProvider({ store, id: provider.id, now: NOW, fetchImpl: fakeFetch({ [PLAYLIST_URL]: { body: '#EXTM3U\n#EXT-X-KEY:METHOD=AES-128\n' } }) });
    assert.equal(hls.error, 'hls_playlist');
    assert.equal(fs.existsSync(path.join(storeDir, `${provider.id}.json`)), false);
  });

  it('reports a provider without a source as no_source and an unknown provider as missing', async () => {
    const store = createProviderStore({ dir: path.join(dir, 'refresh-none') });
    const provider = await store.create({ name: 'Manual only' });
    assert.equal((await refreshProvider({ store, id: provider.id, fetchImpl: fakeFetch({}) })).error, 'no_source');
    assert.equal((await refreshProvider({ store, id: 'ffffffff', fetchImpl: fakeFetch({}) })).missing, true);
  });

  it('decides due refreshes from the interval and skips disabled or source-less providers', () => {
    const base = { enabled: true, sourceConfigured: true, refreshHours: 12, lastRefreshAt: null };
    assert.equal(isRefreshDue(base, NOW), true);
    assert.equal(isRefreshDue({ ...base, lastRefreshAt: new Date(NOW - 11 * 3600_000).toISOString() }, NOW), false);
    assert.equal(isRefreshDue({ ...base, lastRefreshAt: new Date(NOW - 12 * 3600_000).toISOString() }, NOW), true);
    assert.equal(isRefreshDue({ ...base, enabled: false }, NOW), false);
    assert.equal(isRefreshDue({ ...base, sourceConfigured: false }, NOW), false);
  });
});

describe('provider store refresh interval bounds', () => {
  it('accepts the 1 hour and 168 hour bounds and rejects values outside them', async () => {
    const store = createProviderStore({ dir: path.join(dir, 'bounds') });
    assert.equal((await store.create({ name: 'Low', refreshHours: 1 })).refreshHours, 1);
    assert.equal((await store.create({ name: 'High', refreshHours: 168 })).refreshHours, 168);
    await assert.rejects(store.create({ name: 'Too fast', refreshHours: 0 }));
  });
});
