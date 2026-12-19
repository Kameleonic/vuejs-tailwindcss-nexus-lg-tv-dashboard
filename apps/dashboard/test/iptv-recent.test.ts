import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  RECENT_KEY, RECENT_LIMIT, addRecent, parseRecent, readRecent, recordRecentChannel, resumeTarget, watchedAgo, withoutQueryKey,
} from '../src/composables/useIptvRecent.ts';

const A = '0123456789abcdef01234567';
const B = 'abcdef0123456789abcdef01';

function memory(initial?: string) {
  const data = new Map<string, string>(initial === undefined ? [] : [[RECENT_KEY, initial]]);
  return { getItem: (key: string) => data.get(key) ?? null, setItem: (key: string, value: string) => { data.set(key, value); }, data };
}

describe('IPTV recent channels', () => {
  it('records newest first and moves a re-watched channel to the front', () => {
    const storage = memory();
    assert.equal(recordRecentChannel({ id: A, name: 'Alpha' }, storage, 1_000), true);
    recordRecentChannel({ id: B, name: 'Beta' }, storage, 2_000);
    recordRecentChannel({ id: A, name: 'Alpha HD' }, storage, 3_000);
    assert.deepEqual(readRecent(storage), [
      { id: A, name: 'Alpha HD', watchedAt: 3_000 },
      { id: B, name: 'Beta', watchedAt: 2_000 },
    ]);
  });

  it(`keeps at most ${RECENT_LIMIT} channels`, () => {
    let list = parseRecent(null);
    for (let i = 0; i < RECENT_LIMIT + 3; i++) list = addRecent(list, { id: i.toString(16).padStart(24, '0'), name: `C${i}` }, i + 1);
    assert.equal(list.length, RECENT_LIMIT);
    assert.equal(list[0].name, `C${RECENT_LIMIT + 2}`);
  });

  it('ignores invalid IDs and blank names, and trims long names', () => {
    assert.deepEqual(addRecent([], { id: 'not-hex', name: 'X' }, 1), []);
    assert.deepEqual(addRecent([], { id: A, name: '   ' }, 1), []);
    assert.equal(addRecent([], { id: A, name: 'x'.repeat(500) }, 1)[0].name.length, 120);
  });

  it('reads tampered or corrupt storage as an empty or filtered list', () => {
    assert.deepEqual(parseRecent('{'), []);
    assert.deepEqual(parseRecent('{"id":1}'), []);
    const raw = JSON.stringify([
      { id: A, name: 'Old', watchedAt: 1 },
      { id: '../x', name: 'Bad', watchedAt: 5 },
      { id: B, name: 'Beta', watchedAt: 'soon' },
      { id: A, name: 'New', watchedAt: 9 },
    ]);
    assert.deepEqual(parseRecent(raw), [{ id: A, name: 'New', watchedAt: 9 }]);
  });

  it('reports false instead of throwing when the device refuses to store', () => {
    const refusing = { getItem: () => null, setItem: () => { throw new Error('quota'); } };
    assert.equal(recordRecentChannel({ id: A, name: 'Alpha' }, refusing, 1), false);
    assert.equal(recordRecentChannel({ id: A, name: 'Alpha' }, undefined, 1), false);
  });

  it('describes how long ago a channel was watched', () => {
    const now = 10 * 86_400_000;
    assert.equal(watchedAgo(now - 20_000, now), 'Just now');
    assert.equal(watchedAgo(now - 5 * 60_000, now), '5 min ago');
    assert.equal(watchedAgo(now - 3 * 3_600_000, now), '3 h ago');
    assert.equal(watchedAgo(now - 30 * 3_600_000, now), 'Yesterday');
    assert.equal(watchedAgo(now - 4 * 86_400_000, now), '4 days ago');
    assert.equal(watchedAgo(now + 60_000, now), 'Just now');
  });

  it('waits for a loaded guide before acting on a resume link', () => {
    assert.deepEqual(resumeTarget([], A), { kind: 'wait' });
    assert.deepEqual(resumeTarget([{ id: A, playable: true }], undefined), { kind: 'wait' });
    assert.deepEqual(resumeTarget([{ id: A, playable: true }], [A]), { kind: 'wait' });
  });

  it('plays a playable channel and reports a missing or unplayable one', () => {
    const list = [{ id: A, playable: true }, { id: B, playable: false }, { id: 'c'.repeat(24) }];
    assert.deepEqual(resumeTarget(list, A), { kind: 'play', id: A });
    assert.deepEqual(resumeTarget(list, B), { kind: 'missing' });
    assert.deepEqual(resumeTarget(list, 'c'.repeat(24)), { kind: 'missing' });
    assert.deepEqual(resumeTarget(list, 'f'.repeat(24)), { kind: 'missing' });
  });

  it('clears only the resume parameter from the query', () => {
    const query = { channel: A, tab: 'news' };
    assert.deepEqual(withoutQueryKey(query, 'channel'), { tab: 'news' });
    assert.deepEqual(query, { channel: A, tab: 'news' });
  });
});
