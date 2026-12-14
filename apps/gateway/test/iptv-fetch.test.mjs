import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { __testing, fetchPublicMedia, isPublicIPv4 } from '../src/iptv-fetch.mjs';

describe('public media fetch boundaries', () => {
  it('allows globally routed IPv4 and rejects special-use ranges', () => {
    for (const address of ['1.1.1.1', '8.8.8.8', '93.184.216.34']) assert.equal(isPublicIPv4(address), true);
    for (const address of ['0.1.2.3', '10.0.0.1', '100.64.0.1', '127.0.0.1', '169.254.1.2', '172.31.0.1', '192.0.2.1', '192.168.99.1', '198.18.0.1', '203.0.113.1', '224.0.0.1', '255.255.255.255', '::1']) assert.equal(isPublicIPv4(address), false);
  });

  it('accepts bounded, open-ended and suffix byte ranges and refuses malformed ones', () => {
    assert.equal(__testing.parseRange(undefined), undefined);
    assert.equal(__testing.parseRange('bytes=0-1023'), 'bytes=0-1023');
    assert.equal(__testing.parseRange('bytes=10-'), 'bytes=10-');
    assert.equal(__testing.parseRange('bytes=-500'), 'bytes=-500');
    for (const range of ['bytes=-0', 'bytes=-', 'bytes=10-9', 'bytes=0-1,4-8', 'bytes=010-020', 'items=0-1', ' bytes=0-1', 'bytes=9007199254740992-', 'bytes=-9007199254740992', 'bytes=9007199254740992-9007199254740993']) {
      assert.throws(() => __testing.parseRange(range), { message: 'Media fetch failed.' });
    }
  });

  it('rejects userinfo, non-HTTP schemes and nonstandard ports without a network request', () => {
    for (const url of ['ftp://example.test/file', 'http://user:pass@example.test/a', 'http://example.test:8080/a', 'https://example.test:80/a']) {
      assert.throws(() => __testing.validateUrl(url), { message: 'Media fetch failed.' });
    }
    assert.equal(__testing.validateUrl('https://example.test/video').hostname, 'example.test');
  });

  it('rejects literal private addresses before opening a socket and exposes only generic errors', async () => {
    await assert.rejects(fetchPublicMedia('http://127.0.0.1/secret?token=hidden'), { message: 'Media fetch failed.' });
    await assert.rejects(fetchPublicMedia('http://[::1]/secret'), { message: 'Media fetch failed.' });
  });
});
