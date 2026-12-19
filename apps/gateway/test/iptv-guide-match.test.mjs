import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, before, describe, it } from 'node:test';
import { createIptvService } from '../src/iptv.mjs';
import { createGatewayServer, listenOnLoopback } from '../src/server.mjs';
import {
  LIMITS, buildSnapshot, parseXmltvChannels, safeLabel, countryOf, episodeLabel, feedBase, normaliseChannelName, parsePlaylist,
  parseXmltvProgrammes, programmeDetails,
} from '../src/iptv-source.mjs';

// Guide matching fallbacks, programme details, the matched-only programme limit, and the schedule route.
// All hosts are reserved example names; nothing is fetched.

const NOW = Date.parse('2026-12-14T20:30:00Z');
const STREAM = 'https://stream.example.test/';

function playlist(entries) {
  return ['#EXTM3U', ...entries.flatMap(([id, name], index) => [
    `#EXTINF:-1${id ? ` tvg-id="${id}"` : ''} group-title="Test",${name}`, `${STREAM}${index}.ts`,
  ])].join('\n');
}

function programme(channel, title, extra = '', start = '20261214200000', stop = '20261214210000') {
  return `<programme start="${start} +0000" stop="${stop} +0000" channel="${channel}"><title>${title}</title>${extra}</programme>`;
}

function parse(entries, guide) {
  const channels = parsePlaylist(playlist(entries));
  const counts = parseXmltvProgrammes(Buffer.from(`<tv>${guide}</tv>`), channels);
  const byName = Object.fromEntries(channels.map((channel) => [channel.name, channel]));
  return { channels, counts, byName };
}

describe('guide matching fallbacks', () => {
  it('normalises names, feeds and countries', () => {
    assert.equal(normaliseChannelName('BBC One HD (1080p) [Geo-blocked]'), normaliseChannelName('BBC One'));
    assert.notEqual(normaliseChannelName('ITV +1'), normaliseChannelName('ITV'));
    assert.equal(normaliseChannelName('Law & Order'), normaliseChannelName('Law and Order'));
    assert.equal(feedBase('Fox.us@KMSPTV'), 'fox.us');
    assert.equal(countryOf('Fox.us@East'), 'us');
    assert.equal(countryOf('BBCOne.uk'), 'uk');
    assert.equal(countryOf('64149a3c238e21f260e7844c'), null);
  });

  it('matches exact, case-insensitive, feed-suffix and display-name IDs in that order', () => {
    const guide = [
      '<channel id="Exact.us@SD"><display-name>Exact</display-name></channel>',
      '<channel id="Caseless.us@SD"><display-name>Caseless</display-name></channel>',
      '<channel id="Network.us@East"><display-name>Network National</display-name></channel>',
      '<channel id="64149a3c238e21f260e7844c"><display-name>Classic Westerns</display-name></channel>',
      programme('Exact.us@SD', 'E'), programme('Caseless.us@SD', 'C'),
      programme('Network.us@East', 'F'), programme('64149a3c238e21f260e7844c', 'N'),
    ].join('');
    const { counts, byName } = parse([
      ['Exact.us@SD', 'Exact'], ['caseless.US@SD', 'Caseless TV'], ['Network.us@KAAA', 'Network KAAA (1080p)'],
      ['ClassicWesterns.us@SD', 'Classic Westerns HD'], ['Nothing.us@SD', 'Nothing'],
    ], guide);
    assert.deepEqual(counts, { exact: 1, caseless: 1, feed: 1, name: 1, none: 1 });
    assert.equal(byName.Exact.programmes[0].title, 'E');
    assert.equal(byName.Exact.guideMatch, undefined);
    assert.equal(byName['Caseless TV'].programmes[0].title, 'C');
    assert.equal(byName['Network KAAA (1080p)'].programmes[0].title, 'F');
    assert.equal(byName['Network KAAA (1080p)'].guideMatch, 'feed');
    assert.equal(byName['Network KAAA (1080p)'].guideName, 'Network National');
    assert.equal(byName['Classic Westerns HD'].guideMatch, 'name');
    assert.equal(byName.Nothing.programmes.length, 0);
  });

  it('skips ambiguous fallbacks but prefers a feed-less guide ID', () => {
    const guide = [
      '<channel id="Split.us@East"/>', '<channel id="Split.us@West"/>',
      '<channel id="Plain.us"/>', '<channel id="Plain.us@West"/>',
      programme('Split.us@East', 'East'), programme('Plain.us', 'Plain'),
    ].join('');
    const { byName } = parse([['Split.us@Local', 'Split'], ['Plain.us@Local', 'Plain']], guide);
    assert.equal(byName.Split.programmes.length, 0);
    assert.equal(byName.Plain.programmes[0].title, 'Plain');
  });

  it('never matches a display name across iptv-org countries', () => {
    const guide = [
      '<channel id="History.us@East"><display-name>History</display-name></channel>',
      programme('History.us@East', 'US show'),
    ].join('');
    const { byName } = parse([['History.pl@SD', 'History (Poland) (576i)'], ['', 'History']], guide);
    assert.equal(byName['History (Poland) (576i)'].programmes.length, 0);
    assert.equal(byName.History.programmes[0].title, 'US show');
  });

  it('keeps exact matching for undeclared guide IDs and lets several channels share one guide channel', () => {
    const { byName } = parse([['a.uk', 'One'], ['a.uk@HD', 'One HD']], programme('a.uk', 'Shared'));
    assert.equal(byName.One.programmes[0].title, 'Shared');
    assert.equal(byName['One HD'].programmes.length, 0, 'no declared channels means no fallback');
    const declared = `<channel id="b.uk"><display-name>Two</display-name></channel>${programme('b.uk', 'Shared')}`;
    const shared = parse([['b.uk', 'Two'], ['b.uk@HD', 'Two HD']], declared).byName;
    assert.equal(shared.Two.programmes[0].title, 'Shared');
    assert.equal(shared['Two HD'].programmes[0].title, 'Shared');
  });
});

describe('review fixes', () => {
  it('reads channel elements in linear time and refuses an unclosed one', () => {
    const many = '<channel id="x">'.repeat(200_000);
    const started = Date.now();
    assert.throws(() => parseXmltvChannels(`<tv>${many}</tv>`), { kind: 'invalid' });
    assert.ok(Date.now() - started < 1000, 'unclosed channel tags must not be rescanned');
    assert.deepEqual(parseXmltvChannels('<tv><channels/><channel id="a"/><channel id=\'b\'><display-name>B</display-name></channel></tv>'),
      [{ id: 'a', names: [] }, { id: 'b', names: ['B'] }]);
  });

  it('treats two different stations with one display name as ambiguous', () => {
    const guide = [
      '<channel id="KTTV.us"><display-name>FOX</display-name></channel>',
      '<channel id="WNYW.us@HD"><display-name>FOX</display-name></channel>',
      programme('KTTV.us', 'LA'), programme('WNYW.us@HD', 'NY'),
    ].join('');
    const { byName } = parse([['', 'Fox HD']], guide);
    assert.equal(byName['Fox HD'].programmes.length, 0);
  });

  it('keeps a tvg-id that has its own programmes but no channel element', () => {
    const guide = [
      '<channel id="BBCOneLondon.uk"><display-name>BBC One</display-name></channel>',
      programme('BBCOneLondon.uk', 'London'), programme('bbc1.uk', 'Own'),
    ].join('');
    const { byName, counts } = parse([['bbc1.uk', 'BBC One']], guide);
    assert.equal(byName['BBC One'].programmes[0].title, 'Own');
    assert.equal(byName['BBC One'].guideMatch, undefined);
    assert.equal(counts.exact, 1);
  });

  it('strips markup nested in text, uses ASCII word boundaries and never splits a surrogate pair', () => {
    assert.equal(programmeDetails('<desc>A <b>bold</b> move</desc>').desc, 'A bold move');
    // Boundaries are ASCII in both implementations, so a non-ASCII letter before HD still ends the word.
    assert.equal(normaliseChannelName('TéléHD'), 'télé');
    assert.equal(normaliseChannelName('BHD'), 'bhd');
    assert.equal(safeLabel('a'.repeat(4) + '😀', 5), 'aaaa');
  });

  it('scans programme tags and element bodies in linear time', () => {
    const channels = parsePlaylist(playlist([['a.uk', 'One']]));
    let started = Date.now();
    assert.throws(() => parseXmltvProgrammes(Buffer.from(`<tv>${'<programme channel="a.uk"'.repeat(200_000)}`), channels), { kind: 'invalid' });
    assert.ok(Date.now() - started < 1000, 'unclosed programme tags must not be rescanned');
    const hostile = programme('a.uk', 'T', '<desc><category>'.repeat(3_500)).repeat(200);
    started = Date.now();
    const { byName } = parse([['a.uk', 'One']], hostile);
    assert.ok(Date.now() - started < 2000, 'element extraction must be linear in the body');
    assert.equal(byName.One.programmes[0].title, 'T');
  });

  it('skips an oversized programme body instead of scanning it', () => {
    const huge = `<desc>${'<desc'.repeat(20_000)}</desc>`;
    const { byName } = parse([['a.uk', 'One']], programme('a.uk', 'Big', huge) + programme('a.uk', 'Small', '', '20261214210000', '20261214220000'));
    assert.deepEqual(byName.One.programmes.map((item) => item.title), ['Small']);
  });
});

describe('programme details', () => {
  it('keeps sub-title, description, episode and categories within bounds', () => {
    const details = programmeDetails([
      '<sub-title>The Pilot</sub-title>',
      '<desc lang="en">Line one\n  line two &amp; more. See https://example.test/x</desc>',
      '<episode-num system="xmltv_ns">1.4/10.</episode-num>',
      ...['Drama', 'Drama', 'Crime', 'Thriller', 'Mystery', 'Extra'].map((name) => `<category>${name}</category>`),
    ].join(''));
    assert.equal(details.subTitle, 'The Pilot');
    assert.equal(details.desc, 'Line one line two & more. See [link removed]');
    assert.equal(details.episode, 'S2 E5');
    assert.deepEqual(details.categories, ['Drama', 'Crime', 'Thriller', 'Mystery']);
    assert.equal(programmeDetails('<desc>' + 'x'.repeat(900) + '</desc>').desc.length, 500);
    assert.deepEqual(programmeDetails(''), {});
  });

  it('prefers on-screen episode numbers', () => {
    assert.equal(episodeLabel('<episode-num system="xmltv_ns">0.1.</episode-num><episode-num system="onscreen">S01E02</episode-num>'), 'S01E02');
    assert.equal(episodeLabel('<episode-num system="xmltv_ns">.7.</episode-num>'), 'E8');
    assert.equal(episodeLabel('<episode-num system="dd_progid">EP1</episode-num>'), '');
  });

  it('drops descriptions before refusing an oversized snapshot', () => {
    const { channels } = parse([['a.uk', 'One']], programme('a.uk', 'Show', `<desc>${'d'.repeat(400)}</desc>`));
    const full = buildSnapshot({ channels, playback: false, importedAt: new Date(NOW).toISOString() });
    assert.match(full, /"desc"/);
    const trimmed = buildSnapshot({ channels, playback: false, importedAt: new Date(NOW).toISOString(), maxBytes: full.length - 100 });
    assert.doesNotMatch(trimmed, /"desc"/);
    assert.match(trimmed, /"title":"Show"/);
    assert.throws(() => buildSnapshot({ channels, playback: false, importedAt: new Date(NOW).toISOString(), maxBytes: 10 }), { kind: 'limit' });
  });
});

describe('programme limits', () => {
  it('counts only matched programmes towards the kept limit', () => {
    const unmatched = programme('other.us', 'x').repeat(LIMITS.programmes + 1);
    const { byName } = parse([['a.uk', 'One']], unmatched + programme('a.uk', 'Kept'));
    assert.equal(byName.One.programmes[0].title, 'Kept');
  });
});

describe('guide reader and schedule route', () => {
  let dir;
  before(() => { dir = fs.mkdtempSync(path.join(os.tmpdir(), 'nexus-iptv-match-')); });
  after(() => { fs.rmSync(dir, { recursive: true, force: true }); });

  // `at` anchors the two hourly programmes around that instant (UTC, hour-aligned).
  // The schedule route reads the real clock, so its test anchors to Date.now().
  function writeGuide(name, at = NOW) {
    const hourStart = Math.floor(at / 3600000) * 3600000;
    const stamp = (ms) => new Date(ms).toISOString().replace(/[-:T]/g, '').slice(0, 14);
    const hours = (h) => stamp(hourStart + h * 3600000);
    const guide = [
      '<channel id="Net.us@East"><display-name>Net National</display-name></channel>',
      programme('Net.us@East', 'Now show', '<sub-title>Part 1</sub-title><desc>Long text</desc><category>News</category><episode-num system="onscreen">E1</episode-num>', hours(0), hours(1)),
      programme('Net.us@East', 'Next show', '<desc>Later</desc>', hours(1), hours(2)),
      programme('Net.us@East', 'Far future', '', '20261216200000', '20261216210000'),
    ].join('');
    const { channels } = parse([['Net.us@KAAA', 'Net KAAA']], guide);
    const file = path.join(dir, name);
    fs.writeFileSync(file, buildSnapshot({ channels, playback: false, importedAt: new Date(at).toISOString() }));
    return { file, id: channels[0].id };
  }

  it('serves short now/next fields and a 24-hour detailed schedule', async () => {
    const { file, id } = writeGuide('reader.json');
    const service = createIptvService(file);
    const [row] = (await service.snapshot(NOW)).channels;
    assert.deepEqual(row.now, { title: 'Now show', start: Date.parse('2026-12-14T20:00:00Z'), end: Date.parse('2026-12-14T21:00:00Z'), subTitle: 'Part 1', episode: 'E1' });
    assert.equal(row.next.desc, undefined);
    assert.equal(row.guideMatch, 'feed');
    assert.equal(row.guideName, 'Net National');
    const schedule = await service.schedule(id, NOW);
    assert.deepEqual(schedule.programmes.map((item) => item.title), ['Now show', 'Next show']);
    assert.equal(schedule.programmes[0].desc, 'Long text');
    assert.deepEqual(schedule.programmes[0].categories, ['News']);
    assert.equal(schedule.guideName, 'Net National');
    assert.equal(await service.schedule('0'.repeat(24), NOW), null);
  });

  it('rejects an unknown guide match kind and invalid detail fields', async () => {
    const file = path.join(dir, 'bad.json');
    const base = { version: 1, importedAt: new Date(NOW).toISOString() };
    const channel = { id: '0123456789abcdef01234567', name: 'X', group: '', programmes: [] };
    fs.writeFileSync(file, JSON.stringify({ ...base, channels: [{ ...channel, guideMatch: 'guess' }] }));
    await assert.rejects(createIptvService(file).snapshot(NOW));
    const bad = path.join(dir, 'bad-detail.json');
    fs.writeFileSync(bad, JSON.stringify({ ...base, channels: [{ ...channel, programmes: [{ title: 'T', start: 1, end: 2, desc: 7 }] }] }));
    await assert.rejects(createIptvService(bad).snapshot(NOW));
  });

  it('serves the schedule route under the gateway auth rule', async () => {
    const { file, id } = writeGuide('route.json', Date.now());
    const start = async (env) => {
      const server = createGatewayServer({
        env: { NEXUS_IPTV_FILE: file, NEXUS_IPTV_DIR: path.join(dir, 'providers'), ...env },
        authStorePath: path.join(dir, `auth-${Math.random().toString(16).slice(2)}.json`),
        wakeDelayMs: 10, iptvRefresh: false,
      });
      await listenOnLoopback(server, 0);
      const { address, port } = server.address();
      return { server, base: `http://${address}:${port}` };
    };
    const open = await start({});
    try {
      const ok = await fetch(`${open.base}/api/v1/iptv/schedule/${id}`);
      assert.equal(ok.status, 200);
      const body = await ok.json();
      assert.equal(body.id, id);
      assert.equal(body.programmes.length > 0, true);
      assert.equal((await fetch(`${open.base}/api/v1/iptv/schedule/${'f'.repeat(24)}`)).status, 404);
      assert.equal((await fetch(`${open.base}/api/v1/iptv/schedule/not-hex`)).status, 404);
      assert.equal((await fetch(`${open.base}/api/v1/iptv/schedule/${id}`, { method: 'POST' })).status, 405);
    } finally { await new Promise((resolve) => open.server.close(resolve)); }
    const locked = await start({ NEXUS_LAN_AUTH_REQUIRED: 'true' });
    try {
      assert.equal((await fetch(`${locked.base}/api/v1/iptv/schedule/${id}`)).status, 401);
    } finally { await new Promise((resolve) => locked.server.close(resolve)); }
  });
});
