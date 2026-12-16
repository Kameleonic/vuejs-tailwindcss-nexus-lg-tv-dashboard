import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { createIptvRelay } from '../src/iptv-relay.mjs';

const PLAYLIST = 'https://stream.example.test/live/subs.m3u8';
const SEGMENT = 'https://stream.example.test/live/sub0.vtt';
const MANIFEST = '#EXTM3U\n#EXT-X-TARGETDURATION:4\n#EXTINF:4.0,\nsub0.vtt\n#EXT-X-ENDLIST\n';

// Returns a relay whose upstream serves a subtitle playlist and then the given segment body.
async function relayFor(segmentBody) {
  const fetchMedia = async (url) => {
    if (url === PLAYLIST) return { url, status: 200, body: Buffer.from(MANIFEST), contentType: 'application/vnd.apple.mpegurl' };
    if (url === SEGMENT) return { url, status: 200, body: segmentBody, contentType: 'text/vtt' };
    throw new Error('unexpected url in test');
  };
  const relay = createIptvRelay(fetchMedia);
  const manifest = await relay.start(PLAYLIST);
  const line = manifest.body.toString().split(/\r?\n/).find((item) => item && !item.startsWith('#'));
  const id = /([a-f0-9]{32})/.exec(line)?.[1];
  assert.ok(id, 'rewritten manifest should point at an opaque segment id');
  return relay.read(id);
}

describe('WebVTT subtitle segments', () => {
  it('serves a WebVTT segment as text/vtt', async () => {
    const result = await relayFor(Buffer.from('WEBVTT\n\n00:00.000 --> 00:02.000\nHello\n'));
    assert.equal(result.status, 200);
    assert.equal(result.contentType, 'text/vtt; charset=utf-8');
  });

  it('accepts a byte-order mark and a bare header', async () => {
    const withBom = await relayFor(Buffer.concat([Buffer.from([0xef, 0xbb, 0xbf]), Buffer.from('WEBVTT\r\n\r\n')]));
    assert.equal(withBom.contentType, 'text/vtt; charset=utf-8');
    const bare = await relayFor(Buffer.from('WEBVTT'));
    assert.equal(bare.contentType, 'text/vtt; charset=utf-8');
  });

  it('still refuses text that is not WebVTT, with a reason and no content', async () => {
    await assert.rejects(relayFor(Buffer.from('<html>not a subtitle</html>')), (error) => {
      assert.equal(error.reason, 'unknown_container');
      return true;
    });
  });

  it('does not treat a longer word as WebVTT', async () => {
    await assert.rejects(relayFor(Buffer.from('WEBVTTX not a header')), (error) => {
      assert.equal(error.reason, 'unknown_container');
      return true;
    });
  });
});
