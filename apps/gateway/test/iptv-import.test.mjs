import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { gzipSync } from 'node:zlib';
import { createIptvService } from '../src/iptv.mjs';
import { buildSnapshot, parsePlaylist, parseXmltvProgrammes } from '../src/iptv-source.mjs';

const script = fileURLToPath(new URL('../../../scripts/import-iptv.ps1', import.meta.url));

test('local IPTV import matches XMLTV offsets and preserves the previous guide on failure', async t => {
  const directory = await mkdtemp(join(tmpdir(), 'nexus-import-'));
  t.after(() => rm(directory, { recursive: true, force: true }));
  const playlist = join(directory, 'channels.m3u');
  const guide = join(directory, 'guide.xml.gz');
  const output = join(directory, 'iptv.json');
  const run = (...args) => spawnSync('pwsh', ['-NoProfile', '-NonInteractive', '-File', script,
    '-Playlist', playlist, '-Guide', guide, '-Output', output, ...args], { encoding: 'utf8', timeout: 20000 });
  await writeFile(playlist, '#EXTM3U\n#EXTINF:-1 tvg-id="one" group-title="News;Local",TV One\nhttps://example.invalid/?token=secret');
  await writeFile(guide, gzipSync('<tv><programme channel="one" start="20261214210000 +0100" stop="20261214220000 +0100"><title>Evening &amp; Night</title></programme></tv>'));
  const result = run();
  if (result.error?.code === 'ENOENT') return t.skip('PowerShell 7 unavailable');
  assert.equal(result.status, 0, result.stderr);
  const original = await readFile(output, 'utf8');
  assert.doesNotMatch(original, /example\.invalid|token|secret/);
  const data = await createIptvService(output).snapshot(Date.parse('2026-12-14T20:30:00Z'));
  assert.equal(data.channels[0].now.title, 'Evening & Night');
  assert.equal(data.channels[0].group, 'News;Local');
  await writeFile(playlist, '#EXTM3U');
  assert.equal(run().status, 1);
  assert.equal(await readFile(output, 'utf8'), original);
  const source = 'https://example.invalid/live.m3u8?token=secret';
  await writeFile(playlist, '#EXTM3U\n#EXTINF:-1 tvg-id="one",TV One\n' + source);
  assert.equal(run('-EnablePlayback').status, 0);
  const service = createIptvService(output);
  const snapshot = await service.snapshot();
  assert.equal(snapshot.channels[0].playable, true);
  assert.equal(await service.source(data.channels[0].id), source);
  assert.doesNotMatch(JSON.stringify(snapshot), /example\.invalid|token|secret/);
});

// The importer and the gateway refresh must produce the same channels from the same files (ADR 0010).
const PARITY_PLAYLIST = [
  '#EXTM3U',
  '#EXTINF:-1 tvg-id="Exact.us@SD" group-title="News",Exact',
  'https://example.invalid/1.ts',
  '#EXTINF:-1 tvg-id="caseless.US@SD" group-title="News",Caseless',
  'https://example.invalid/2.ts',
  '#EXTINF:-1 tvg-id="Net.us@KAAA" group-title="News",Net KAAA (1080p)',
  'https://example.invalid/3.ts',
  '#EXTINF:-1 tvg-id="Westerns.us@SD" group-title="Movies",Classic Westerns HD [Geo-blocked]',
  'https://example.invalid/4.ts',
  '#EXTINF:-1 tvg-id="History.pl@SD" group-title="Docs",History (Poland)',
  'https://example.invalid/5.ts',
  '#EXTINF:-1 tvg-id="Split.us@Local" group-title="Docs",Split',
  'https://example.invalid/6.ts',
  '#EXTINF:-1 group-title="News",Fox HD',
  'https://example.invalid/7.ts',
  '#EXTINF:-1 tvg-id="bbc1.uk" group-title="News",BBC One',
  'https://example.invalid/8.ts',
  '#EXTINF:-1 tvg-id="TeleHD.fr@SD" group-title="News",TéléHD',
  'https://example.invalid/9.ts',
].join('\n');

const PARITY_GUIDE = `<?xml version="1.0" encoding="UTF-8"?><tv>
<channel id="Exact.us@SD"><display-name>Exact</display-name><icon src="https://example.invalid/i.png"/></channel>
<channel id="Caseless.us@SD"><display-name>Caseless</display-name></channel>
<channel id="Net.us@East"><display-name>Net &amp; National</display-name></channel>
<channel id="64149a3c238e21f260e7844c"><display-name>Classic Westerns</display-name></channel>
<channel id="History.us@East"><display-name>History</display-name></channel>
<channel id="Split.us@East"/><channel id="Split.us@West"/>
<channel id="KTTV.us"><display-name>FOX</display-name></channel><channel id="WNYW.us@HD"><display-name>FOX</display-name></channel>
<channel id="BBCOneLondon.uk"><display-name>BBC One</display-name></channel>
<channel id="Tele.fr"><display-name>Télé</display-name></channel>
<programme start="20261214200000 +0000" stop="20261214210000 +0000" channel="Exact.us@SD"><title>Evening</title>
  <sub-title>Part <![CDATA[One]]></sub-title><desc lang="en">First line
    second line, see https://example.invalid/more</desc><credits><actor>Someone</actor></credits>
  <category>News</category><category>News</category><category>Local</category>
  <episode-num system="xmltv_ns">0.4.</episode-num><episode-num system="onscreen">S1 E5</episode-num></programme>
<programme start="20261214210000 +0000" stop="20261214220000 +0000" channel="Exact.us@SD"><title>Late</title>
  <episode-num system="xmltv_ns">2.9/10.</episode-num></programme>
<programme start="20261214200000 +0000" stop="20261214210000 +0000" channel="Caseless.us@SD"><title>C</title></programme>
<programme start="20261214200000 +0000" stop="20261214210000 +0000" channel="Net.us@East"><title>F</title><desc>Network</desc></programme>
<programme start="20261214200000 +0000" stop="20261214210000 +0000" channel="64149a3c238e21f260e7844c"><title>N</title></programme>
<programme start="20261214200000 +0000" stop="20261214210000 +0000" channel="History.us@East"><title>US only</title></programme>
<programme start="20261214200000 +0000" stop="20261214210000 +0000" channel="Split.us@East"><title>Ambiguous</title></programme>
<programme start="20261214200000 +0000" stop="20261214210000 +0000" channel="Nobody"><title>Unmatched</title></programme>
<programme start="20261214200000 +0000" stop="20261214210000 +0000" channel="KTTV.us"><title>LA</title></programme>
<programme start="20261214200000 +0000" stop="20261214210000 +0000" channel="BBCOneLondon.uk"><title>London</title></programme>
<programme start="20261214200000 +0000" stop="20261214210000 +0000" channel="bbc1.uk"><title>Own</title><desc>A <b>bold</b> move</desc></programme>
<programme start="20261214200000 +0000" stop="20261214210000 +0000" channel="Tele.fr"><title>Télé show</title></programme>
</tv>`;

function canonical(json) {
  const data = JSON.parse(json);
  return data.channels.map(({ id, name, group, guideMatch, guideName, programmes }) => ({
    id, name, group, guideMatch, guideName,
    programmes: programmes.map((item) => Object.fromEntries(Object.entries(item).sort(([a], [b]) => a.localeCompare(b)))),
  }));
}

test('importer and gateway refresh match guide channels and details identically', async t => {
  const directory = await mkdtemp(join(tmpdir(), 'nexus-parity-'));
  t.after(() => rm(directory, { recursive: true, force: true }));
  const playlist = join(directory, 'channels.m3u');
  const guide = join(directory, 'guide.xml.gz');
  const output = join(directory, 'iptv.json');
  await writeFile(playlist, PARITY_PLAYLIST);
  await writeFile(guide, gzipSync(PARITY_GUIDE));
  const result = spawnSync('pwsh', ['-NoProfile', '-NonInteractive', '-File', script,
    '-Playlist', playlist, '-Guide', guide, '-Output', output], { encoding: 'utf8', timeout: 30000 });
  if (result.error?.code === 'ENOENT') return t.skip('PowerShell 7 unavailable');
  assert.equal(result.status, 0, result.stderr);

  const channels = parsePlaylist(PARITY_PLAYLIST);
  parseXmltvProgrammes(Buffer.from(PARITY_GUIDE), channels);
  const gateway = canonical(buildSnapshot({ channels, playback: false, importedAt: new Date().toISOString() }));
  const imported = canonical(await readFile(output, 'utf8'));
  assert.deepEqual(imported, gateway);

  const exact = gateway.find((channel) => channel.name === 'Exact');
  assert.deepEqual(exact.programmes[0], {
    categories: ['News', 'Local'], desc: 'First line second line, see [link removed]', end: Date.parse('2026-12-14T21:00:00Z'),
    episode: 'S1 E5', start: Date.parse('2026-12-14T20:00:00Z'), subTitle: 'Part One', title: 'Evening',
  });
  assert.equal(exact.programmes[1].episode, 'S3 E10');
  assert.equal(gateway.find((channel) => channel.name === 'Net KAAA (1080p)').guideName, 'Net & National');
  assert.equal(gateway.find((channel) => channel.name.startsWith('Classic')).guideMatch, 'name');
  assert.equal(gateway.find((channel) => channel.name === 'History (Poland)').programmes.length, 0);
  assert.equal(gateway.find((channel) => channel.name === 'Split').programmes.length, 0);
  assert.equal(gateway.find((channel) => channel.name === 'Fox HD').programmes.length, 0);
  const bbc = gateway.find((channel) => channel.name === 'BBC One');
  assert.equal(bbc.programmes[0].title, 'Own');
  assert.equal(bbc.programmes[0].desc, 'A bold move');
  assert.equal(gateway.find((channel) => channel.name === 'TéléHD').programmes[0].title, 'Télé show', 'same normalised name in both');
  assert.equal(gateway.filter((channel) => channel.programmes.length).length, 6);
});
