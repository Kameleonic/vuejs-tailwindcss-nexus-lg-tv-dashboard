import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { gzipSync } from 'node:zlib';
import { createIptvService } from '../src/iptv.mjs';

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
