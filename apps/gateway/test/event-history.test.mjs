import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, it } from 'node:test';
import { createEventHistory, rangeStartMs } from '../src/event-history.mjs';

const DAY = 24 * 60 * 60 * 1000;

function tempFile() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'nexus-history-'));
  return { dir, file: path.join(dir, 'events.jsonl') };
}

describe('doorbell event history', () => {
  it('lists today newest first and leaves out older events; 7d and 30d widen the window', () => {
    const now = new Date(2026, 11, 13, 15, 0, 0).getTime(); // local 15:00
    const history = createEventHistory({ now: () => now });
    const midnight = new Date(2026, 11, 13, 0, 0, 0).getTime();
    history.record({ type: 'ring', at: new Date(midnight + 60_000).toISOString() });
    history.record({ type: 'motion', at: new Date(midnight + 120_000).toISOString() });
    history.record({ type: 'ring', at: new Date(now - 3 * DAY).toISOString() });
    history.record({ type: 'ring', at: new Date(now - 20 * DAY).toISOString() });

    const today = history.list({ range: 'today' });
    assert.deepEqual(today.events.map((e) => e.type), ['motion', 'ring']);
    assert.equal(today.total, 2);
    assert.equal(today.since, new Date(midnight).toISOString());

    assert.equal(history.list({ range: '7d' }).total, 3);
    assert.equal(history.list({ range: '30d' }).total, 4);
  });

  it('caps the number of events returned and never exceeds 1000', () => {
    const now = Date.now();
    const history = createEventHistory({ now: () => now });
    for (let i = 0; i < 5; i += 1) history.record({ type: 'motion', at: new Date(now - i * 1000).toISOString() });
    const limited = history.list({ range: '30d', limit: 2 });
    assert.equal(limited.events.length, 2);
    assert.equal(limited.total, 5);
    assert.equal(history.list({ range: '30d', limit: 99999 }).events.length, 5);
  });

  it('persists events to a file and reloads them after a restart', () => {
    const { dir, file } = tempFile();
    try {
      const now = Date.now();
      const first = createEventHistory({ filePath: file, now: () => now });
      first.record({ type: 'stream_stopped', reason: 'user_stopped', at: new Date(now).toISOString() });
      const second = createEventHistory({ filePath: file, now: () => now });
      const events = second.list({ range: 'today' }).events;
      assert.equal(events.length, 1);
      assert.equal(events[0].reason, 'user_stopped');
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  it('drops entries older than the retention window when loading, and skips corrupt lines', () => {
    const { dir, file } = tempFile();
    try {
      const now = Date.now();
      const lines = [
        JSON.stringify({ id: 'old', type: 'ring', at: new Date(now - 40 * DAY).toISOString() }),
        'not json at all',
        JSON.stringify({ id: 'new', type: 'motion', at: new Date(now - 1000).toISOString() }),
      ];
      fs.writeFileSync(file, lines.join('\n') + '\n', 'utf8');
      const history = createEventHistory({ filePath: file, now: () => now });
      assert.deepEqual(history.list({ range: '30d' }).events.map((e) => e.type), ['motion']);
      const rewritten = fs.readFileSync(file, 'utf8').trim().split('\n');
      assert.equal(rewritten.length, 1);
      assert.equal(JSON.parse(rewritten[0]).type, 'motion');
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  it('rangeStartMs gives local midnight for today and rolling windows otherwise', () => {
    const now = new Date(2026, 11, 13, 9, 30).getTime();
    assert.equal(rangeStartMs('today', now), new Date(2026, 11, 13).getTime());
    assert.equal(rangeStartMs('7d', now), now - 7 * DAY);
    assert.equal(rangeStartMs('30d', now), now - 30 * DAY);
  });
});

describe('GET /api/v1/doorbell/history', () => {
  it('returns today events newest first, and rejects bad range or limit', async () => {
    const { createGatewayServer, listenOnLoopback } = await import('../src/server.mjs');
    const { dir, file } = tempFile();
    const server = createGatewayServer({
      env: { NEXUS_DOORBELL_MODE: 'mock' },
      wakeDelayMs: 10,
      maxStreamSeconds: 60,
      eventHistoryPath: file,
    });
    try {
      await listenOnLoopback(server, 0);
      const base = `http://127.0.0.1:${server.address().port}`;
      await fetch(`${base}/api/v1/doorbell/mock/ring`, { method: 'POST' });
      await fetch(`${base}/api/v1/doorbell/stream/start`, { method: 'POST' });
      await fetch(`${base}/api/v1/doorbell/stream/stop`, { method: 'POST' });

      const res = await fetch(`${base}/api/v1/doorbell/history?range=today`);
      assert.equal(res.status, 200);
      const body = await res.json();
      assert.equal(body.range, 'today');
      const types = body.events.map((e) => e.type);
      assert.equal(types[0], 'stream_stopped');
      assert.ok(types.includes('ring'));
      assert.ok(types.includes('stream_live'));
      for (const e of body.events) {
        assert.equal(typeof e.at, 'string');
        assert.equal(e.streamUrl, undefined, 'history must not expose stream URLs');
        assert.equal(e.token, undefined);
      }

      const persisted = fs.readFileSync(file, 'utf8');
      assert.ok(persisted.includes('"type":"ring"'));
      assert.ok(!/token|upstream|go2rtc|stream\.mp4/i.test(persisted), 'persisted history must stay non-secret');

      const badRange = await fetch(`${base}/api/v1/doorbell/history?range=year`);
      assert.equal(badRange.status, 400);
      assert.equal((await badRange.json()).error.code, 'bad_range');
      const badLimit = await fetch(`${base}/api/v1/doorbell/history?limit=0`);
      assert.equal(badLimit.status, 400);
      assert.equal((await badLimit.json()).error.code, 'bad_limit');
    } finally {
      await new Promise((resolve) => server.close(resolve));
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });
});
