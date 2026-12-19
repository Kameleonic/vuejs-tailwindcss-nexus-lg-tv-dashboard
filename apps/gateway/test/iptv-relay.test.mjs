import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createIptvRelay } from '../src/iptv-relay.mjs';

const root = 'https://tv.example.invalid/root.m3u8?token=upstream-secret';
const redirected = 'https://cdn.example.invalid/live/root.m3u8?token=redirect-secret';
const playlist = (...lines) => Buffer.from(['#EXTM3U', ...lines, ''].join('\n'));
const sample = (body, url = redirected, extra = {}) => ({ body, url, status: 200, contentType: 'application/octet-stream', ...extra });
const idPattern = /(?:^|URI=")([a-f0-9]{32})(?="(?:,|$)|$)/gm;

function ids(body) {
  return [...body.toString().matchAll(idPattern)].map(match => match[1]);
}

function tsPacket() {
  const bytes = Buffer.alloc(188);
  bytes[0] = 0x47;
  bytes[3] = 0x10;
  return bytes;
}

function mp4Box(type, payload = Buffer.alloc(4)) {
  const box = Buffer.alloc(8 + payload.length);
  box.writeUInt32BE(box.length);
  box.write(type, 4);
  payload.copy(box, 8);
  return box;
}

test('rewrites master and nested playlist references and drops private metadata', async () => {
  const calls = [];
  const relay = createIptvRelay(async url => {
    calls.push(url);
    if (url === root) return sample(playlist(
      '# upstream comments contain https://cdn.example.invalid/private',
      '#EXT-X-MEDIA:TYPE=AUDIO,GROUP-ID="user-group",NAME="https://hidden.example.invalid/audio",URI="audio.m3u8?auth=audio-secret"',
      '#EXT-X-SESSION-DATA:DATA-ID="com.example.info",URI="https://cdn.example.invalid/metadata"',
      '#EXT-X-STREAM-INF:BANDWIDTH=500000,CODECS="avc1.64001f,mp4a.40.2",AUDIO="user-group"',
      'variant.m3u8?auth=variant-secret',
    ));
    return sample(playlist(
      '#EXT-X-MAP:URI="init.mp4",BYTERANGE="12@0"',
      '#EXTINF:5.5,private https://cdn.example.invalid/title',
      'segment.m4s?auth=segment-secret',
    ), url);
  });
  const master = await relay.start(root);
  const [audio, variant] = ids(master.body);
  assert.notEqual(audio, variant);
  assert.equal(master.contentType, 'application/vnd.apple.mpegurl');
  assert.deepEqual(Object.keys(master), ['body', 'status', 'contentType']);
  assert.equal(ids(master.body).length, 2);
  assert.doesNotMatch(master.body.toString(), /https:|secret|user-group|SESSION-DATA/);
  assert.equal(ids((await relay.read(audio)).body).length, 2);
  const child = await relay.read(variant);
  assert.equal(ids(child.body).length, 2);
  assert.match(child.body.toString(), /#EXTINF:5\.5,\n/);
  assert.doesNotMatch(child.body.toString(), /https:|secret|private|\.mp4|\.m4s/);
  assert.deepEqual(calls, [root, 'https://cdn.example.invalid/live/audio.m3u8?auth=audio-secret',
    'https://cdn.example.invalid/live/variant.m3u8?auth=variant-secret']);
  assert.deepEqual(ids((await relay.start(root)).body), [audio, variant]);
});

test('rejects DRM, dynamic request destinations and malformed URI fields', async () => {
  const invalid = [
    ['#EXT-X-KEY:METHOD=NONE,URI="unexpected"', 'video.ts'],
    ['#EXT-X-KEY:METHOD=AES-128,URI="http://example.invalid/key"'],
    ['#EXT-X-KEY:METHOD=AES-128,URI="key",KEYFORMAT="private"'],
    ['#EXT-X-KEY:METHOD=SAMPLE-AES,URI="key"'],
    ['#ext-x-key:METHOD=AES-128,URI="key"'],
    ['#EXT-X-SESSION-KEY:METHOD=SAMPLE-AES,URI="skd://private"'],
    ['#EXT-X-DEFINE:NAME="path",VALUE="secret"', '{$path}/stream.ts'],
    ['#EXT-X-CONTENT-STEERING:SERVER-URI="https://alternate.invalid"'],
    ['#EXT-X-MAP:URI=file:///private'],
    ['#EXT-X-MAP:URI="file:///private"'],
    ['#EXT-X-MAP:URI="http://cdn.example.invalid/init.mp4"'],
    ['#EXTINF:5,', 'http://cdn.example.invalid/video.ts'],
    ['#EXT-X-MAP:URI="part.mp4",URI="private.mp4"'],
    ['#EXT-X-STREAM-INF:BANDWIDTH=1000'],
  ];
  for (const tags of invalid) {
    const relay = createIptvRelay(async () => sample(playlist(...tags)));
    await assert.rejects(relay.start(root), { message: 'IPTV media unavailable' });
  }
  const relay = createIptvRelay(async () => { throw new Error('private upstream details'); });
  await assert.rejects(relay.start(root), { message: 'IPTV media unavailable' });
  await assert.rejects(relay.read('a'.repeat(32)), { message: 'IPTV media unavailable' });
});

test('validates segment bytes, forwards byte ranges, and emits safe media types', async () => {
  const segment = tsPacket();
  const aac = Buffer.from([0xff, 0xf1, 0x50, 0x80, 0x01, 0x1f, 0xfc, 0]);
  let seenRange;
  const relay = createIptvRelay(async (url, options) => {
    if (url === root) return sample(playlist('video.ts', 'video.mp4', 'audio.aac', 'invalid.ts', 'encrypted.m4s'));
    if (url.endsWith('invalid.ts')) return sample(Buffer.from('<html>private</html>'), url);
    if (url.endsWith('encrypted.m4s')) return sample(mp4Box('moof', mp4Box('senc')), url);
    if (url.endsWith('video.mp4')) return sample(mp4Box('ftyp'), url);
    if (url.endsWith('audio.aac')) return sample(aac, url);
    seenRange = options.range;
    return sample(segment, url, { status: 206, contentRange: 'bytes 188-375/564', contentType: 'text/html' });
  });
  const [ts, mp4, audio, bad, encrypted] = ids((await relay.start(root)).body);
  assert.deepEqual(await relay.read(ts, { range: 'bytes=188-375' }), {
    body: segment, status: 206, contentType: 'video/mp2t', contentRange: 'bytes 188-375/564',
  });
  assert.equal(seenRange, 'bytes=188-375');
  assert.equal((await relay.read(mp4)).contentType, 'video/mp4');
  assert.equal((await relay.read(audio)).contentType, 'audio/aac');
  for (const id of [bad, encrypted]) await assert.rejects(relay.read(id), { message: 'IPTV media unavailable' });
  await assert.rejects(relay.read(ts, { range: 'bytes=0-187' }), { message: 'IPTV media unavailable' });
  await assert.rejects(relay.read(ts, { range: 'bytes=0-187,188-375' }), { message: 'IPTV media unavailable' });
});

test('keeps identity HLS signalling for the player with opaque HTTPS resources', async () => {
  const relay = createIptvRelay(async url => url === root
    ? sample(playlist('#EXT-X-KEY:METHOD=AES-128,URI="private",IV=0x12', 'video.ts',
      '#EXT-X-KEY:METHOD=NONE', 'plain.ts'))
    : sample(url.endsWith('plain.ts') ? tsPacket() : Buffer.alloc(url.endsWith('private') ? 16 : 32), url));
  const { body } = await relay.start(root);
  assert.doesNotMatch(body.toString(), /private|https:/);
  assert.match(body.toString(), /AES-128,URI="[a-f0-9]{32}",IV=0x12/);
  const [key, segment, plain] = ids(body);
  assert.equal((await relay.read(key)).body.length, 16);
  assert.equal((await relay.read(segment)).body.length, 32);
  assert.equal((await relay.read(plain)).contentType, 'video/mp2t');
  await assert.rejects(relay.read(key, { range: 'bytes=0-15' }));
});

test('bounds manifest bytes and expires unused opaque links', async ({ mock }) => {
  mock.timers.enable({ apis: ['Date'], now: 0 });
  const relay = createIptvRelay(async url =>
    sample(url === root ? playlist('video.ts') : tsPacket(), redirected));
  const [id] = ids((await relay.start(root)).body);
  mock.timers.tick(10 * 60 * 1000);
  await assert.rejects(relay.read(id), { message: 'IPTV media unavailable' });
  assert.notEqual(ids((await relay.start(root)).body)[0], id);
  const oversized = createIptvRelay(async () => sample(playlist('# '.repeat(256 * 1024))));
  await assert.rejects(oversized.start(root), { message: 'IPTV media unavailable' });
});

test('serves open-ended and suffix ranges only when the upstream window matches the request', async () => {
  const seen = [];
  let answer;
  const relay = createIptvRelay(async (url, options) => {
    if (url === root) return sample(playlist('video.ts'));
    seen.push(options.range);
    return answer(url);
  });
  const [ts] = ids((await relay.start(root)).body);
  const two = Buffer.concat([tsPacket(), tsPacket()]);
  const one = tsPacket();

  answer = () => sample(two, redirected, { status: 206, contentRange: 'bytes 188-563/564' });
  assert.deepEqual(await relay.read(ts, { range: 'bytes=188-' }), {
    body: two, status: 206, contentType: 'video/mp2t', contentRange: 'bytes 188-563/564',
  });

  answer = () => sample(one, redirected, { status: 206, contentRange: 'bytes 376-563/564' });
  assert.deepEqual(await relay.read(ts, { range: 'bytes=-188' }), {
    body: one, status: 206, contentType: 'video/mp2t', contentRange: 'bytes 376-563/564',
  });
  assert.deepEqual(seen, ['bytes=188-', 'bytes=-188']);

  answer = () => sample(one, redirected, { status: 206, contentRange: 'bytes 0-187/564' });
  await assert.rejects(relay.read(ts, { range: 'bytes=-188' }), { message: 'IPTV media unavailable' });

  answer = () => sample(two, redirected, { status: 206, contentRange: 'bytes 0-375/564' });
  await assert.rejects(relay.read(ts, { range: 'bytes=188-' }), { message: 'IPTV media unavailable' });

  answer = () => sample(two, redirected, { status: 206, contentRange: 'bytes 188-563/564' });
  await assert.rejects(relay.read(ts, { range: 'bytes=-188' }), { message: 'IPTV media unavailable' }, 'suffix start must equal total minus length');
  answer = () => sample(two, redirected, { status: 206, contentRange: 'bytes 188-563/564' });
  await assert.rejects(relay.read(ts, { range: 'bytes=188-375' }), { message: 'IPTV media unavailable' }, 'bounded end may not exceed the request');

  answer = () => sample(one, redirected, { status: 206, contentRange: 'bytes 376-563/*' });
  await assert.rejects(relay.read(ts, { range: 'bytes=-188' }), { message: 'IPTV media unavailable' });
});
