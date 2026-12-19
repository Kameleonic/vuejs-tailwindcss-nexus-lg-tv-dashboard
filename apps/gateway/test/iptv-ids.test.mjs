import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import zlib from 'node:zlib';
import { after, before, describe, it } from 'node:test';
import { createProviderStore } from '../src/iptv-store.mjs';
import { refreshProvider } from '../src/iptv-refresh.mjs';
import { channelIdsFile, mergeGuides, parsePlaylist } from '../src/iptv-source.mjs';
import { buildEpgChannels, chooseSite, parseIds, splitTvgId } from '../../../scripts/build-epg-channels.mjs';

const PLAYLIST_URL = 'https://provider.example.test/get.php?username=alice&password=hunter2';
const GUIDE_URL = 'https://guide.example.test/xmltv.xml.gz?token=secret123';
const NOW = Date.parse('2026-12-14T20:30:00Z');

let dir;
before(() => { dir = fs.mkdtempSync(path.join(os.tmpdir(), 'nexus-iptv-ids-')); });
after(() => { fs.rmSync(dir, { recursive: true, force: true }); });

const PLAYLIST = [
  '#EXTM3U',
  '#EXTINF:-1 tvg-id="cnn.us" group-title="News",CNN',
  'https://stream.example.test/live/cnn.m3u8',
  '#EXTINF:-1 tvg-id="ITV.uk@SD" group-title="UK",ITV',
  'https://stream.example.test/itv.ts',
  '#EXTINF:-1 tvg-id="https://evil.example.test/x" group-title="Odd",Odd',
  'https://stream.example.test/odd.ts',
  '#EXTINF:-1 tvg-id="a/b" group-title="Odd",Slash',
  'https://stream.example.test/slash.ts',
  '#EXTINF:-1 group-title="Nope",No id',
  'https://stream.example.test/noid.ts',
].join('\n');

const GUIDE = `<?xml version="1.0"?><tv>
<programme start="20261214200000 +0000" stop="20261214210000 +0000" channel="cnn.us"><title>Evening News</title></programme>
</tv>`;

function response(body) {
  return { url: 'https://example.test/', status: 200, contentType: 'text/plain', body: Buffer.from(body) };
}

describe('channelIdsFile', () => {
  it('lists only public tvg-ids with their match method and no addresses', () => {
    const channels = parsePlaylist(PLAYLIST, { playback: true });
    channels[0].guideMethod = 'exact';
    const text = channelIdsFile({ channels, guided: true, generatedAt: '2026-12-14T20:30:00.000Z' });
    const data = JSON.parse(text);
    assert.equal(data.version, 1);
    assert.equal(data.guided, true);
    assert.deepEqual(data.channels, [
      { tvgId: 'cnn.us', method: 'exact' },
      { tvgId: 'ITV.uk@SD', method: 'none' },
    ]);
    assert.doesNotMatch(text, /https?:|stream\.example|hunter2|token|password|secret/i);
  });

  it('marks everything none when there is no guide', () => {
    const channels = parsePlaylist(PLAYLIST, { playback: false });
    const data = JSON.parse(channelIdsFile({ channels, guided: false, generatedAt: 'x' }));
    assert.equal(data.guided, false);
    assert.ok(data.channels.every((item) => item.method === 'none'));
  });
});

describe('refresh writes the IDs file', () => {
  it('writes it beside the snapshot on success and removes it with the provider', async () => {
    const store = createProviderStore({ dir });
    const record = await store.create({ name: 'Test', playlistUrl: PLAYLIST_URL, guideUrl: GUIDE_URL });
    const fetchImpl = async (url) => response(url === PLAYLIST_URL ? PLAYLIST : zlib.gzipSync(GUIDE));
    const result = await refreshProvider({ store, id: record.id, now: NOW, fetchImpl });
    assert.equal(result.ok, true);

    const idsPath = store.idsPath(record.id);
    assert.equal(path.basename(idsPath), `${record.id}.ids.json`);
    const text = fs.readFileSync(idsPath, 'utf8');
    assert.doesNotMatch(text, /https?:|hunter2|secret123/);
    assert.equal(JSON.parse(text).channels.find((item) => item.tvgId === 'cnn.us').method, 'exact');

    assert.equal(await store.remove(record.id), true);
    assert.equal(fs.existsSync(idsPath), false);
  });

  it('keeps the previous IDs file when a later refresh fails', async () => {
    const store = createProviderStore({ dir });
    const record = await store.create({ name: 'Keep', playlistUrl: PLAYLIST_URL, guideUrl: GUIDE_URL });
    await refreshProvider({ store, id: record.id, now: NOW, fetchImpl: async (url) => response(url === PLAYLIST_URL ? PLAYLIST : zlib.gzipSync(GUIDE)) });
    const before = fs.readFileSync(store.idsPath(record.id), 'utf8');
    const failing = await refreshProvider({ store, id: record.id, now: NOW + 1000, fetchImpl: async () => ({ status: 500, body: Buffer.alloc(0) }) });
    assert.equal(failing.ok, false);
    assert.equal(fs.readFileSync(store.idsPath(record.id), 'utf8'), before);
  });
});

describe('build-epg-channels', () => {
  const ids = [
    { tvgId: 'cnn.us', method: 'exact' },
    { tvgId: 'BBCOne.uk', method: 'none' },
    { tvgId: 'ITV.uk@SD', method: 'feed' },
    { tvgId: 'Blocked.uk', method: 'none' },
    { tvgId: 'Nowhere.xx', method: 'none' },
    { tvgId: 'BBCOne.uk', method: 'none' },
  ];
  const guides = [
    { channel: 'BBCOne.uk', feed: null, site: 'site-b.example', site_id: '2', site_name: 'BBC One', lang: 'eng' },
    { channel: 'BBCOne.uk', feed: null, site: 'site-a.example', site_id: '1', site_name: 'BBC One', lang: 'eng' },
    { channel: 'BBCOne.uk', feed: null, site: 'site-c.example', site_id: '3', site_name: 'BBC Eins', lang: 'deu' },
    { channel: 'ITV.uk', feed: 'SD', site: 'site-a.example', site_id: '9', site_name: 'ITV & Friends <HD>', lang: 'eng' },
    { channel: 'Blocked.uk', feed: null, site: 'site-a.example', site_id: '5', site_name: 'Blocked', lang: 'eng' },
    { channel: 'cnn.us', feed: null, site: 'site-a.example', site_id: '7', site_name: 'CNN', lang: 'eng' },
  ];
  const blocklist = [{ channel: 'Blocked.uk', feed: null }];
  const allowedSites = ['site-a.example', 'site-b.example', 'site-c.example'];

  it('splits tvg-ids into channel and feed', () => {
    assert.deepEqual(splitTvgId('ITV.uk@SD'), { channel: 'ITV.uk', feed: 'SD' });
    assert.deepEqual(splitTvgId('BBCOne.uk'), { channel: 'BBCOne.uk', feed: null });
  });

  it('prefers English, then allowlist order, and never picks a site outside the allowlist', () => {
    const pick = chooseSite('BBCOne.uk', guides, allowedSites);
    assert.equal(pick.site, 'site-a.example');
    assert.equal(chooseSite('BBCOne.uk', guides, ['site-c.example']).site, 'site-c.example');
    assert.equal(chooseSite('BBCOne.uk', guides, []), null);
  });

  it('keeps only none, feed and name matches, skips blocklisted and unknown channels', () => {
    const { rows, summary, xml } = buildEpgChannels({ ids: ids.map((item) => ({ ...item })), guides, allowedSites, blocklist });
    assert.deepEqual(rows.map((row) => row.xmltvId), ['BBCOne.uk', 'ITV.uk@SD']);
    assert.equal(summary.kept, 2);
    assert.equal(summary.covered, 1);
    assert.equal(summary.blocked, 1);
    assert.equal(summary.noSite, 1);
    assert.match(xml, /xmltv_id="ITV\.uk@SD" site_id="9"/);
    assert.match(xml, />ITV &amp; Friends &lt;HD&gt;<\/channel>/);
    assert.doesNotMatch(xml, /cnn\.us/);
    assert.equal((xml.match(/<channel /g) ?? []).length, 2);
  });

  it('parses only version 1 IDs files and drops unknown methods', () => {
    const text = JSON.stringify({
      version: 1,
      channels: [{ tvgId: 'A.uk', method: 'none' }, { tvgId: 'B.uk', method: 'exact' }, { tvgId: 'C.uk', method: 'weird' }],
    });
    assert.deepEqual(parseIds(text), [{ tvgId: 'A.uk', method: 'none' }]);
    assert.throws(() => parseIds(JSON.stringify({ version: 2, channels: [] })), /version 1/);
  });

  it('writes an empty list when the allowlist is empty', () => {
    const { xml, rows } = buildEpgChannels({ ids, guides, allowedSites: [], blocklist });
    assert.equal(rows.length, 0);
    assert.match(xml, /<channels>\n<\/channels>\n$/);
  });
});

describe('guide sources and merge order', () => {
  // Each programme also declares its channel, so feed and name matching has candidates.
  const programme = (channel, title) => (
    `<channel id="${channel}"><display-name>${channel}</display-name></channel>`
    + `<programme start="20261214200000 +0000" stop="20261214210000 +0000" channel="${channel}"><title>${title}</title></programme>`
  );
  const xml = (...items) => `<?xml version="1.0"?><tv>${items.join('')}</tv>`;
  const playlistFor = (...tvgIds) => ['#EXTM3U', ...tvgIds.flatMap((id) => [
    `#EXTINF:-1 tvg-id="${id}" group-title="G",${id}`,
    `https://stream.example.test/${encodeURIComponent(id)}.ts`,
  ])].join('\n');

  it('takes an exact local listing over an approximate remote one, without mixing', () => {
    const channels = parsePlaylist(playlistFor('CNN.us@SD'), { playback: false });
    const remote = inflateBytes(xml(programme('CNN.us@West', 'Remote West')));
    const local = inflateBytes(xml(programme('CNN.us@SD', 'Local SD')));
    const counts = mergeGuides(channels, [local, remote].map((bytes) => ({ bytes, optional: false })));
    assert.equal(channels[0].guideMethod, 'exact');
    assert.deepEqual(channels[0].programmes.map((item) => item.title), ['Local SD']);
    assert.equal(counts.exact, 1);
  });

  it('uses an approximate match only when no source has an exact one', () => {
    const channels = parsePlaylist(playlistFor('CNN.us@SD'), { playback: false });
    const remote = inflateBytes(xml(programme('CNN.us@West', 'Remote West')));
    const counts = mergeGuides(channels, [remote].map((bytes) => ({ bytes, optional: false })));
    assert.equal(channels[0].guideMethod, 'feed');
    assert.equal(channels[0].guideMatch, 'feed');
    assert.equal(counts.feed, 1);
  });

  it('keeps the first exact source when two sources both match exactly', () => {
    const channels = parsePlaylist(playlistFor('CNN.us'), { playback: false });
    const first = inflateBytes(xml(programme('CNN.us', 'First')));
    const second = inflateBytes(xml(programme('CNN.us', 'Second')));
    mergeGuides(channels, [first, second].map((bytes) => ({ bytes, optional: false })));
    assert.deepEqual(channels[0].programmes.map((item) => item.title), ['First']);
  });

  it('a missing local file keeps the remote listings', async () => {
    const dirForStore = fs.mkdtempSync(path.join(os.tmpdir(), 'nexus-iptv-epg-'));
    try {
      const store = createProviderStore({ dir: dirForStore });
      const record = await store.create({ name: 'Local', playlistUrl: PLAYLIST_URL, guideUrl: GUIDE_URL });
      const remoteGuide = zlib.gzipSync(xml(programme('CNN.us', 'Remote')));
      const fetchImpl = async (url) => response(url === PLAYLIST_URL ? playlistFor('CNN.us') : remoteGuide);
      const result = await refreshProvider({
        store, id: record.id, now: NOW, fetchImpl, epgFile: path.join(dirForStore, 'does-not-exist.xml'),
      });
      assert.equal(result.ok, true);
      const snapshot = JSON.parse(fs.readFileSync(store.snapshotPath(record.id), 'utf8'));
      assert.deepEqual(snapshot.channels[0].programmes.map((item) => item.title), ['Remote']);
    } finally {
      fs.rmSync(dirForStore, { recursive: true, force: true });
    }
  });

  it('a local file alone can supply listings when the provider has no guide URL', async () => {
    const dirForStore = fs.mkdtempSync(path.join(os.tmpdir(), 'nexus-iptv-epg-'));
    try {
      const localFile = path.join(dirForStore, 'custom.xml');
      fs.writeFileSync(localFile, xml(programme('CNN.us', 'Local only')));
      const store = createProviderStore({ dir: dirForStore });
      const record = await store.create({ name: 'LocalOnly', playlistUrl: PLAYLIST_URL });
      const fetchImpl = async () => response(playlistFor('CNN.us'));
      const result = await refreshProvider({ store, id: record.id, now: NOW, fetchImpl, epgFile: localFile });
      assert.equal(result.ok, true);
      assert.equal(result.guide.exact, 1);
      const snapshot = JSON.parse(fs.readFileSync(store.snapshotPath(record.id), 'utf8'));
      assert.deepEqual(snapshot.channels[0].programmes.map((item) => item.title), ['Local only']);
    } finally {
      fs.rmSync(dirForStore, { recursive: true, force: true });
    }
  });
});

function inflateBytes(text) {
  return Buffer.from(text, 'utf8');
}

describe('empty matches', () => {
  it('a declared channel with no programmes in one source takes the next source that has them', () => {
    const channels = parsePlaylist('#EXTM3U\n#EXTINF:-1 tvg-id="CNN.us",CNN\nhttps://stream.example.test/cnn.ts', { playback: false });
    const empty = Buffer.from('<?xml version="1.0"?><tv><channel id="CNN.us"><display-name>CNN</display-name></channel></tv>');
    const withProgrammes = Buffer.from(`<?xml version="1.0"?><tv><channel id="CNN.us"><display-name>CNN</display-name></channel><programme start="20261214200000 +0000" stop="20261214210000 +0000" channel="CNN.us"><title>Later</title></programme></tv>`);
    const counts = mergeGuides(channels, [empty, withProgrammes].map((bytes) => ({ bytes, optional: false })));
    assert.equal(channels[0].guideMethod, 'exact');
    assert.equal(counts.exact, 1);
    assert.deepEqual(channels[0].programmes.map((item) => item.title), ['Later']);
  });
});

describe('review fixes', () => {
  const PLAYLIST_TEXT = '#EXTM3U\n#EXTINF:-1 tvg-id="CNN.us@SD",CNN\nhttps://stream.example.test/cnn.ts';
  const REMOTE = Buffer.from('<?xml version="1.0"?><tv><channel id="CNN.us@West"><display-name>CNN West</display-name></channel><programme start="20261214200000 +0000" stop="20261214210000 +0000" channel="CNN.us@West"><title>Remote West</title></programme></tv>');

  it('a malformed optional local file is skipped and the refresh still succeeds with remote listings', async () => {
    const dirForStore = fs.mkdtempSync(path.join(os.tmpdir(), 'nexus-iptv-bad-local-'));
    try {
      const localFile = path.join(dirForStore, 'bad.xml');
      fs.writeFileSync(localFile, '<?xml version="1.0"?><!DOCTYPE tv><tv></tv>');
      const store = createProviderStore({ dir: dirForStore });
      const record = await store.create({ name: 'BadLocal', playlistUrl: PLAYLIST_URL, guideUrl: GUIDE_URL });
      const fetchImpl = async (url) => response(url === PLAYLIST_URL ? PLAYLIST_TEXT : zlib.gzipSync(REMOTE));
      const result = await refreshProvider({ store, id: record.id, now: NOW, fetchImpl, epgFile: localFile });
      assert.equal(result.ok, true);
      assert.equal(result.guide.feed, 1);
      const snapshot = JSON.parse(fs.readFileSync(store.snapshotPath(record.id), 'utf8'));
      assert.deepEqual(snapshot.channels[0].programmes.map((item) => item.title), ['Remote West']);
    } finally {
      fs.rmSync(dirForStore, { recursive: true, force: true });
    }
  });

  it('a malformed required remote guide still fails the refresh', () => {
    const channels = parsePlaylist(PLAYLIST_TEXT, { playback: false });
    assert.throws(() => mergeGuides(channels, [{ bytes: Buffer.from('<?xml version="1.0"?><!DOCTYPE tv><tv></tv>'), optional: false }]));
  });

  it('an exact match with no programmes does not hide a feed match that has listings', () => {
    const channels = parsePlaylist(PLAYLIST_TEXT, { playback: false });
    const localEmptyExact = Buffer.from('<?xml version="1.0"?><tv><channel id="CNN.us@SD"><display-name>CNN</display-name></channel></tv>');
    const counts = mergeGuides(channels, [{ bytes: localEmptyExact, optional: true }, { bytes: REMOTE, optional: false }]);
    assert.equal(channels[0].guideMethod, 'feed');
    assert.equal(channels[0].programmes.length, 1);
    assert.equal(counts.feed, 1);
    assert.equal(counts.exact, 0);
  });

  it('carries the approximate display name through to the channel', () => {
    const channels = parsePlaylist(PLAYLIST_TEXT, { playback: false });
    mergeGuides(channels, [{ bytes: REMOTE, optional: false }]);
    assert.equal(channels[0].guideMatch, 'feed');
    assert.equal(channels[0].guideName, 'CNN West');
  });

  it('an IDs file that cannot be written does not fail the refresh', async () => {
    const dirForStore = fs.mkdtempSync(path.join(os.tmpdir(), 'nexus-iptv-ids-fail-'));
    try {
      const store = createProviderStore({ dir: dirForStore });
      const record = await store.create({ name: 'IdsFail', playlistUrl: PLAYLIST_URL });
      // A directory where the IDs file should go makes its write fail.
      fs.mkdirSync(store.idsPath(record.id));
      const fetchImpl = async () => response(PLAYLIST_TEXT);
      const result = await refreshProvider({ store, id: record.id, now: NOW, fetchImpl, epgFile: '' });
      assert.equal(result.ok, true);
      assert.ok(fs.existsSync(store.snapshotPath(record.id)));
    } finally {
      fs.rmSync(dirForStore, { recursive: true, force: true });
    }
  });
});

describe('build-epg-channels with real iptv-org language codes', () => {
  it('treats the two-letter en code as English, ahead of allowlist order', () => {
    const guides = [
      { channel: 'News.uk', feed: null, site: 'site-a.example', site_id: '1', site_name: 'News', lang: 'de' },
      { channel: 'News.uk', feed: null, site: 'site-b.example', site_id: '2', site_name: 'News', lang: 'en' },
    ];
    assert.equal(chooseSite('News.uk', guides, ['site-a.example', 'site-b.example']).site, 'site-b.example');
  });

  it('writes the two-letter default when a guide entry has no language', () => {
    const { xml } = buildEpgChannels({
      ids: [{ tvgId: 'Quiet.uk', method: 'none' }],
      guides: [{ channel: 'Quiet.uk', feed: null, site: 'site-a.example', site_id: '3', site_name: 'Quiet' }],
      allowedSites: ['site-a.example'],
    });
    assert.match(xml, /lang="en"/);
  });
});
