import assert from 'node:assert/strict';
import { mkdtemp, rm, truncate, unlink, utimes, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { createIptvService } from '../src/iptv.mjs';

const importedAt = '2027-01-01T00:00:00Z';
const start = Date.parse(importedAt);
const programme = (title, from, to) => ({ title, start: start + from, end: start + to });
const first = programme('Morning News', 0, 1000);
const second = programme('Evening News', 2000, 3000);
const sample = {
  version: 1, importedAt,
  channels: [
    { id: 'aabbccddeeff0011', name: 'Nexus One', group: 'News', programmes: [second, first] },
    { id: '0011aabbccddeeff', name: 'Nexus Two', group: '', programmes: [] },
  ],
};

async function fixture(t) {
  const directory = await mkdtemp(join(tmpdir(), 'nexus-iptv-'));
  t.after(() => rm(directory, { recursive: true, force: true }));
  const path = join(directory, 'schedule.json');
  return { path, write: value => writeFile(path, JSON.stringify(value)), service: createIptvService(path) };
}

test('builds now and next from unsorted programmes and handles gaps and expired guides', async t => {
  const { service, write } = await fixture(t);
  await write(sample);
  assert.deepEqual(await service.snapshot(start), {
    importedAt, programmeCount: 2, guideEnd: second.end,
    channels: [
      { id: sample.channels[0].id, name: 'Nexus One', group: 'News', now: first, next: second, hasGuide: true },
      { id: sample.channels[1].id, name: 'Nexus Two', group: '', now: null, next: null, hasGuide: false },
    ],
  });
  const gap = (await service.snapshot(first.end)).channels[0];
  assert.equal(gap.now, null);
  assert.deepEqual(gap.next, second);
  const expired = (await service.snapshot(second.end)).channels[0];
  assert.equal(expired.now, null);
  assert.equal(expired.next, null);
  assert.equal(expired.hasGuide, true);
});

test('refreshes cached data after a change and treats a removed file as unavailable', async t => {
  const { path, service, write } = await fixture(t);
  assert.equal(await service.snapshot(start), null);
  await write(sample);
  const initial = await service.snapshot(start);
  initial.channels[0].now.title = 'Changed by caller';
  assert.equal((await service.snapshot(start)).channels[0].now.title, first.title);
  await write({ ...sample, channels: [] });
  await utimes(path, new Date(start), new Date(start));
  assert.deepEqual(await service.snapshot(start), { importedAt, programmeCount: 0, guideEnd: null, channels: [] });
  await unlink(path);
  assert.equal(await service.snapshot(start), null);
});

test('strips private fields and redacts URLs and paths in display metadata', async t => {
  const { service, write } = await fixture(t);
  await write({
    ...sample, source: 'https://private.test/guide.xml', filePath: '/private/guide.xml',
    channels: [{
      ...sample.channels[0],
      name: 'News https://user:secret@private.test/live username=private',
      group: String.raw`Media C:\library\recordings`,
      url: 'https://private.test/stream', xmltvId: 'private-xml-id',
      programmes: [{ ...first, title: 'Morning /private/guide.xml', iconUrl: 'https://private.test/icon.png' }],
    }],
  });
  const snapshot = await service.snapshot(start);
  assert.deepEqual(snapshot.channels[0], {
    id: sample.channels[0].id, name: 'News [redacted] [redacted]', group: 'Media [redacted]',
    now: { ...first, title: 'Morning [redacted]' }, next: null, hasGuide: true,
  });
  assert.doesNotMatch(JSON.stringify(snapshot), /private|secret|library/);
});

test('rejects invalid schedule data and bounds the file read without leaking its path', async t => {
  const { path, service, write } = await fixture(t);
  const invalid = [
    { ...sample, version: 3 },
    { ...sample, importedAt: '2027-02-31T00:00:00Z' },
    { ...sample, channels: [...sample.channels, sample.channels[0]] },
    { ...sample, channels: [{ ...sample.channels[0], id: 'not-an-opaque-id' }] },
    { ...sample, channels: [{ ...sample.channels[0], programmes: [{ ...first, end: first.start }] }] },
  ];
  for (const value of invalid) {
    await write(value);
    await assert.rejects(service.snapshot(start), { message: 'Invalid IPTV guide' });
  }
  await writeFile(path, '{broken');
  await assert.rejects(service.snapshot(start), { message: 'Invalid IPTV guide' });
  await truncate(path, 32 * 1024 * 1024 + 1);
  await assert.rejects(service.snapshot(start), { message: 'Invalid IPTV guide' });
  await assert.rejects(createIptvService('https://example.test/guide.json').snapshot(start), { message: 'Invalid IPTV guide' });
  await assert.rejects(createIptvService(String.raw`\\example.test\guide.json`).snapshot(start), { message: 'Invalid IPTV guide' });
});
