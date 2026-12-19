import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, before, describe, it } from 'node:test';
import { createIptvService } from '../src/iptv.mjs';
import { createProviderStore } from '../src/iptv-store.mjs';

const SECRET_URL = 'https://provider.example.test/get.php?username=alice&password=hunter2';
const LOGO_URL = 'https://logos.example.test/cnn.png';
const HLS_URL = 'https://stream.example.test/live/cnn.m3u8';
const CHANNEL = '0123456789abcdef01234567';
const NOW = Date.parse('2026-12-14T20:30:00Z');

let dir;
before(() => { dir = fs.mkdtempSync(path.join(os.tmpdir(), 'nexus-iptv-providers-')); });
after(() => { fs.rmSync(dir, { recursive: true, force: true }); });

function snapshot(version, channels) {
  return { version, importedAt: '2026-12-14T20:00:00.000Z', channels };
}

async function rejectsWith(promise, code) {
  await assert.rejects(promise, (error) => error.code === code);
}

describe('IPTV provider store', () => {
  it('creates providers whose public records never contain source URLs', async () => {
    const store = createProviderStore({ dir: path.join(dir, 'store-a') });
    const record = await store.create({ name: 'Family pack', playlistUrl: SECRET_URL, guideUrl: 'https://guide.example.test/x.xml.gz' });

    assert.match(record.id, /^[a-f0-9]{8}$/);
    assert.equal(record.sourceConfigured, true);
    assert.equal(record.guideConfigured, true);
    assert.equal(record.enabled, true);
    assert.equal(record.playback, false);
    assert.equal(record.refreshHours, 12);
    const listed = JSON.stringify(await store.list());
    const single = JSON.stringify(await store.get(record.id));
    assert.equal(listed.includes('hunter2'), false);
    assert.equal(listed.includes('provider.example.test'), false);
    assert.equal(single.includes('alice'), false);
    assert.equal((await store.sourceFor(record.id)).playlistUrl, SECRET_URL);
  });

  it('rejects invalid names, credentials in URLs, and out-of-range refresh intervals', async () => {
    const store = createProviderStore({ dir: path.join(dir, 'store-b') });
    await rejectsWith(store.create({ name: '   ' }), 'invalid_provider');
    await rejectsWith(store.create({ name: 'bad\u0007name' }), 'invalid_provider');
    await rejectsWith(store.create({ name: 'x'.repeat(81) }), 'invalid_provider');
    await rejectsWith(store.create({ name: 'p', playlistUrl: 'https://user:pass@example.test/a.m3u' }), 'invalid_provider');
    await rejectsWith(store.create({ name: 'p', playlistUrl: 'ftp://example.test/a.m3u' }), 'invalid_provider');
    await rejectsWith(store.create({ name: 'p', playlistUrl: 'https://example.test/a b' }), 'invalid_provider');
    await rejectsWith(store.create({ name: 'p', refreshHours: 0 }), 'invalid_provider');
    await rejectsWith(store.create({ name: 'p', refreshHours: 169 }), 'invalid_provider');
    await rejectsWith(store.create({ name: 'p', playback: 'yes' }), 'invalid_provider');
    assert.deepEqual(await store.list(), []);
  });

  it('updates flags and clears a source without exposing it', async () => {
    const store = createProviderStore({ dir: path.join(dir, 'store-c') });
    const record = await store.create({ name: 'Old', playlistUrl: SECRET_URL });
    const updated = await store.update(record.id, { name: 'New name', enabled: false, playback: true, refreshHours: 6, playlistUrl: null });

    assert.equal(updated.name, 'New name');
    assert.equal(updated.enabled, false);
    assert.equal(updated.playback, true);
    assert.equal(updated.refreshHours, 6);
    assert.equal(updated.sourceConfigured, false);
    assert.equal(await store.update('ffffffff', { name: 'missing' }), null);
  });

  it('removes a provider and its private files', async () => {
    const storeDir = path.join(dir, 'store-d');
    const store = createProviderStore({ dir: storeDir });
    const record = await store.create({ name: 'Gone', playlistUrl: SECRET_URL });
    fs.writeFileSync(path.join(storeDir, `${record.id}.json`), JSON.stringify(snapshot(1, [])));

    assert.equal(await store.remove(record.id), true);
    assert.equal(await store.remove(record.id), false);
    assert.equal(fs.existsSync(path.join(storeDir, `${record.id}.source.json`)), false);
    assert.equal(fs.existsSync(path.join(storeDir, `${record.id}.json`)), false);
  });

  it('reports a corrupt index as unavailable rather than empty', async () => {
    const storeDir = path.join(dir, 'store-e');
    fs.mkdirSync(storeDir, { recursive: true });
    fs.writeFileSync(path.join(storeDir, 'providers.json'), '{not json');
    await rejectsWith(createProviderStore({ dir: storeDir }).list(), 'providers_unavailable');
  });
});

describe('merged IPTV guide', () => {
  it('namespaces provider channels, hides disabled providers and keeps logo and HLS URLs private', async () => {
    const storeDir = path.join(dir, 'merge');
    const store = createProviderStore({ dir: storeDir });
    const provider = await store.create({ name: 'Pack', playback: true });
    fs.writeFileSync(path.join(storeDir, `${provider.id}.json`), JSON.stringify(snapshot(2, [{
      id: CHANNEL, name: 'CNN', group: 'News', logo: LOGO_URL, hls: HLS_URL,
      programmes: [{ title: 'Live', start: NOW - 60_000, end: NOW + 60_000 }],
    }])));
    const legacy = path.join(dir, 'legacy.json');
    fs.writeFileSync(legacy, JSON.stringify(snapshot(1, [{ id: 'fedcba9876543210fedcba98', name: 'Legacy', group: '', programmes: [] }])));

    const service = createIptvService({ legacyFile: legacy, store });
    const data = await service.snapshot(NOW);
    const ids = data.channels.map((channel) => channel.id).sort();
    assert.deepEqual(ids, ['fedcba9876543210fedcba98', provider.id + CHANNEL].sort());

    const cnn = data.channels.find((channel) => channel.name === 'CNN');
    assert.equal(cnn.logo, true);
    assert.equal(cnn.playable, true);
    const json = JSON.stringify(data);
    assert.equal(json.includes(LOGO_URL), false);
    assert.equal(json.includes(HLS_URL), false);

    assert.equal(await service.source(provider.id + CHANNEL), HLS_URL);
    assert.equal(await service.logoSource(provider.id + CHANNEL), LOGO_URL);
    assert.equal(await service.source(CHANNEL), null, 'unprefixed provider ID does not resolve');

    await store.update(provider.id, { enabled: false });
    const after = await service.snapshot(NOW);
    assert.deepEqual(after.channels.map((channel) => channel.name), ['Legacy']);
  });

  it('stops serving HLS links as soon as a provider\'s playback is turned off', async () => {
    const storeDir = path.join(dir, 'playback-off');
    const store = createProviderStore({ dir: storeDir });
    const provider = await store.create({ name: 'Playable', playback: true });
    fs.writeFileSync(path.join(storeDir, `${provider.id}.json`), JSON.stringify({
      version: 2, importedAt: '2026-12-14T20:00:00.000Z',
      channels: [{ id: CHANNEL, name: 'CNN', group: '', hls: HLS_URL, programmes: [] }],
    }));
    const service = createIptvService({ store });
    assert.equal(await service.source(provider.id + CHANNEL), HLS_URL);
    await store.update(provider.id, { playback: false });
    assert.equal(await service.source(provider.id + CHANNEL), null);
    assert.equal((await service.snapshot(NOW)).channels[0].playable, undefined);
  });

  it('changes the revision when a provider snapshot changes and skips a corrupt provider', async () => {
    const storeDir = path.join(dir, 'revision');
    const store = createProviderStore({ dir: storeDir });
    const good = await store.create({ name: 'Good' });
    const bad = await store.create({ name: 'Bad' });
    const goodFile = path.join(storeDir, `${good.id}.json`);
    fs.writeFileSync(goodFile, JSON.stringify(snapshot(1, [{ id: CHANNEL, name: 'One', group: '', programmes: [] }])));
    fs.writeFileSync(path.join(storeDir, `${bad.id}.json`), '{corrupt');

    const service = createIptvService({ store });
    const first = await service.revision();
    const data = await service.snapshot(NOW);
    assert.equal(data.channels.length, 1, 'the corrupt provider contributes nothing');

    fs.writeFileSync(goodFile, JSON.stringify(snapshot(1, [{ id: CHANNEL, name: 'Two', group: '', programmes: [] }, { id: 'fedcba9876543210fedcba98', name: 'Extra', group: '', programmes: [] }])));
    assert.notEqual(await service.revision(), first);
  });

  it('keeps the legacy single-file behaviour when only a path is given', async () => {
    const legacy = path.join(dir, 'only-legacy.json');
    fs.writeFileSync(legacy, JSON.stringify(snapshot(1, [{ id: CHANNEL, name: 'Only', group: '', programmes: [] }])));
    const service = createIptvService(legacy);
    assert.equal((await service.snapshot(NOW)).channels[0].name, 'Only');
    assert.equal(await createIptvService(path.join(dir, 'missing.json')).snapshot(NOW), null);
  });
});
