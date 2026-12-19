import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { createIptvRelay } from '../src/iptv-relay.mjs';
import { __testing } from '../src/iptv-fetch.mjs';

const CHANNEL = 'https://stream.example.test/live/channel.m3u8';

describe('IPTV failure reason codes', () => {
  it('reports the upstream HTTP status, not a URL', async () => {
    const relay = createIptvRelay(async () => ({
      url: CHANNEL, status: 404, body: Buffer.from('not found'), contentType: 'text/plain',
    }));
    await assert.rejects(relay.start(CHANNEL), (error) => {
      assert.equal(error.reason, 'upstream_404');
      assert.doesNotMatch(error.message, /stream\.example|https?:/);
      return true;
    });
  });

  it('reports a reason for a URL that fails validation', async () => {
    const relay = createIptvRelay(async () => { throw new Error('should not be called'); });
    await assert.rejects(relay.start('http://user:pass@stream.example.test/x.m3u8'), (error) => {
      assert.ok(typeof error.reason === 'string' && error.reason.length > 0);
      assert.doesNotMatch(error.reason, /pass|stream\.example/);
      return true;
    });
  });

  it('the fetch module exposes its helpers for tests, unchanged', () => {
    assert.equal(typeof __testing.validateUrl, 'function');
  });
});
