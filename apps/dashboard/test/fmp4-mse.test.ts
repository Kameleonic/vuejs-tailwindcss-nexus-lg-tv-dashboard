import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { playFmp4Feed, mseMimeType, parseAudioCodec, parseAvcCodec, playWithSoundFallback, splitInitSegment } from '../src/media/fmp4-mse.ts';

// Init segment (ftyp + moov) from a 320x240 H.264 baseline 3.0 clip, made with ffmpeg
// -movflags frag_keyframe+empty_moov+default_base_moof.
const INIT_BASE64 = 'AAAAHGZ0eXBpc281AAACAGlzbzVpc282bXA0MQAAAultb292AAAAbG12aGQAAAAAAAAAAAAAAAAAAAPoAAAAAAABAAABAAAAAAAAAAAAAAAAAQAAAAAAAAAAAAAAAAAAAAEAAAAAAAAAAAAAAAAAAEAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAACAAAB63RyYWsAAABcdGtoZAAAAAMAAAAAAAAAAAAAAAEAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAQAAAAAAAAAAAAAAAAAAAAEAAAAAAAAAAAAAAAAAAEAAAAABQAAAAPAAAAAAAYdtZGlhAAAAIG1kaGQAAAAAAAAAAAAAAAAAACgAAAAAAFXEAAAAAAAtaGRscgAAAAAAAAAAdmlkZQAAAAAAAAAAAAAAAFZpZGVvSGFuZGxlcgAAAAEybWluZgAAABR2bWhkAAAAAQAAAAAAAAAAAAAAJGRpbmYAAAAcZHJlZgAAAAAAAAABAAAADHVybCAAAAABAAAA8nN0YmwAAACmc3RzZAAAAAAAAAABAAAAlmF2YzEAAAAAAAAAAQAAAAAAAAAAAAAAAAAAAAABQADwAEgAAABIAAAAAAAAAAEVTGF2YzYyLjI4LjEwMCBsaWJ4MjY0AAAAAAAAAAAAAAAY//8AAAAwYXZjQwFCwB7/4QAYZ0LAHtkBQfsBEAAAAwAQAAADAKDxYuSAAQAFaMuDyyAAAAAQcGFzcAAAAAEAAAABAAAAEHN0dHMAAAAAAAAAAAAAABBzdHNjAAAAAAAAAAAAAAAUc3RzegAAAAAAAAAAAAAAAAAAABBzdGNvAAAAAAAAAAAAAAAobXZleAAAACB0cmV4AAAAAAAAAAEAAAABAAAAAAAAAAAAAAAAAAAAYnVkdGEAAABabWV0YQAAAAAAAAAhaGRscgAAAAAAAAAAbWRpcmFwcGwAAAAAAAAAAAAAAAAtaWxzdAAAACWpdG9vAAAAHWRhdGEAAAABAAAAAExhdmY2Mi4xMi4xMDA=';
const INIT = Uint8Array.from(Buffer.from(INIT_BASE64, 'base64'));

// Init segment from the doorbell bridge's muxer: Constrained Baseline H.264 (copied) plus AAC-LC
// (re-encoded from Opus RTP), from a generated test pattern and tone.
const AV_INIT_BASE64 = 'AAAAHGZ0eXBpc281AAACAGlzbzVpc282bXA0MQAABMhtb292AAAAbG12aGQAAAAAAAAAAAAAAAAAAAPoAAAAAAABAAABAAAAAAAAAAAAAAAAAQAAAAAAAAAAAAAAAAAAAAEAAAAAAAAAAAAAAAAAAEAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAACAAAB63RyYWsAAABcdGtoZAAAAAMAAAAAAAAAAAAAAAEAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAQAAAAAAAAAAAAAAAAAAAAEAAAAAAAAAAAAAAAAAAEAAAAABQAAAAPAAAAAAAYdtZGlhAAAAIG1kaGQAAAAAAAAAAAAAAAAAEk+AAAAAAFXEAAAAAAAtaGRscgAAAAAAAAAAdmlkZQAAAAAAAAAAAAAAAFZpZGVvSGFuZGxlcgAAAAEybWluZgAAABR2bWhkAAAAAQAAAAAAAAAAAAAAJGRpbmYAAAAcZHJlZgAAAAAAAAABAAAADHVybCAAAAABAAAA8nN0YmwAAACmc3RzZAAAAAAAAAABAAAAlmF2YzEAAAAAAAAAAQAAAAAAAAAAAAAAAAAAAAABQADwAEgAAABIAAAAAAAAAAEAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAY//8AAAAwYXZjQwFCwB//4QAYZ0LAH9kBQfsBEAAAAwAQAAADAeDxgySAAQAFaMuDyyAAAAAQcGFzcAAAAAEAAAABAAAAEHN0dHMAAAAAAAAAAAAAABBzdHNjAAAAAAAAAAAAAAAUc3RzegAAAAAAAAAAAAAAAAAAABBzdGNvAAAAAAAAAAAAAAG/dHJhawAAAFx0a2hkAAAAAwAAAAAAAAAAAAAAAgAAAAAAAAAAAAAAAAAAAAAAAAABAQAAAAABAAAAAAAAAAAAAAAAAAAAAQAAAAAAAAAAAAAAAAAAQAAAAAAAAAAAAAAAAAABW21kaWEAAAAgbWRoZAAAAAAAAAAAAAAAAAAAu4AAAAAAVcQAAAAAAC1oZGxyAAAAAAAAAABzb3VuAAAAAAAAAAAAAAAAU291bmRIYW5kbGVyAAAAAQZtaW5mAAAAEHNtaGQAAAAAAAAAAAAAACRkaW5mAAAAHGRyZWYAAAAAAAAAAQAAAAx1cmwgAAAAAQAAAMpzdGJsAAAAfnN0c2QAAAAAAAAAAQAAAG5tcDRhAAAAAAAAAAEAAAAAAAAAAAACABAAAAAAu4AAAAAAADZlc2RzAAAAAAOAgIAlAAIABICAgBdAFQAAAAABdwAAAXcABYCAgAURkFblAAaAgIABAgAAABRidHJ0AAAAAAABdwAAAXcAAAAAEHN0dHMAAAAAAAAAAAAAABBzdHNjAAAAAAAAAAAAAAAUc3RzegAAAAAAAAAAAAAAAAAAABBzdGNvAAAAAAAAAAAAAABIbXZleAAAACB0cmV4AAAAAAAAAAEAAAABAAAAAAAAAAAAAAAAAAAAIHRyZXgAAAAAAAAAAgAAAAEAAAAAAAAAAAAAAAAAAABidWR0YQAAAFptZXRhAAAAAAAAACFoZGxyAAAAAAAAAABtZGlyYXBwbAAAAAAAAAAAAAAAAC1pbHN0AAAAJal0b28AAAAdZGF0YQAAAAEAAAAATGF2ZjYyLjEyLjEwMA==';
const AV_INIT = Uint8Array.from(Buffer.from(AV_INIT_BASE64, 'base64'));

describe('fragmented MP4 init segment', () => {
  it('reads the H.264 codec string from the avcC box', () => {
    assert.equal(parseAvcCodec(INIT), 'avc1.42c01e');
  });

  it('splits the init segment from the media bytes that follow it', () => {
    const media = Uint8Array.from([0, 0, 0, 8, 0x6d, 0x6f, 0x6f, 0x66]);
    const combined = new Uint8Array(INIT.length + media.length);
    combined.set(INIT, 0);
    combined.set(media, INIT.length);
    const split = splitInitSegment(combined);
    assert.ok(split);
    assert.equal(split.init.length, INIT.length);
    assert.deepEqual(Array.from(split.rest), Array.from(media));
  });

  it('waits while the moov box is still incomplete', () => {
    assert.equal(splitInitSegment(INIT.subarray(0, 400)), null);
    assert.equal(splitInitSegment(INIT.subarray(0, 4)), null);
  });

  it('reports no codec when the bytes have no avcC box', () => {
    assert.equal(parseAvcCodec(Uint8Array.from([1, 2, 3, 4, 5, 6, 7, 8, 9, 10])), null);
  });
});

describe('fragmented MP4 audio track', () => {
  it('reads the AAC object type from the esds box', () => {
    assert.equal(parseAudioCodec(AV_INIT), 'mp4a.40.2');
  });

  it('reports no audio codec for a video-only init segment', () => {
    assert.equal(parseAudioCodec(INIT), null);
  });

  it('names every track in the SourceBuffer type', () => {
    assert.equal(mseMimeType(INIT), 'video/mp4; codecs="avc1.42c01e"');
    assert.match(mseMimeType(AV_INIT), /^video\/mp4; codecs="avc1\.42c0[0-9a-f]{2}, mp4a\.40\.2"$/);
  });

  it('falls back to AAC-LC when the esds box is cut short', () => {
    const esds = Buffer.from(AV_INIT).indexOf('esds');
    assert.ok(esds > 0);
    assert.equal(parseAudioCodec(AV_INIT.subarray(0, esds + 10)), 'mp4a.40.2');
  });

  it('recognises an Opus sample entry', () => {
    const entry = Uint8Array.from([0, 0, 0, 8, 0x4f, 0x70, 0x75, 0x73]);
    assert.equal(parseAudioCodec(entry), 'opus');
  });
});

describe('playback with sound', () => {
  const fakeVideo = (results: Array<'ok' | string>) => {
    const video = { muted: false, calls: 0, play() {
      const result = results[video.calls];
      video.calls += 1;
      if (result === 'ok') return Promise.resolve();
      return Promise.reject(Object.assign(new Error(result), { name: result }));
    } };
    return video;
  };

  it('plays with sound when the browser allows it', async () => {
    const video = fakeVideo(['ok']);
    assert.equal(await playWithSoundFallback(video as unknown as HTMLVideoElement), 'playing');
    assert.equal(video.muted, false);
  });

  it('mutes and retries when audible autoplay is refused', async () => {
    const video = fakeVideo(['NotAllowedError', 'ok']);
    assert.equal(await playWithSoundFallback(video as unknown as HTMLVideoElement), 'muted');
    assert.equal(video.muted, true);
    assert.equal(video.calls, 2);
  });

  it('does not mute for other playback failures', async () => {
    const video = fakeVideo(['AbortError']);
    assert.equal(await playWithSoundFallback(video as unknown as HTMLVideoElement), 'failed');
    assert.equal(video.muted, false);
    assert.equal(video.calls, 1);
  });
});

describe('the player itself catches up', () => {
  it('jumps forward once when a real backlog has built up', async (t) => {
    let now = 0;
    t.mock.method(Date, 'now', () => now);
    t.mock.method(URL, 'createObjectURL', () => 'blob:x');
    t.mock.method(URL, 'revokeObjectURL', () => {});
    let end = 0;
    const buffer = {
      updating: false,
      buffered: { get length() { return end ? 1 : 0; }, start: () => 0, end: () => end },
      appendBuffer(data: Uint8Array) { if (data.length < 100) end += 1; else end = 10; },
      addEventListener() {}, removeEventListener() {}, remove() {},
    };
    const before = Object.getOwnPropertyDescriptor(globalThis, 'MediaSource');
    t.after(() => { if (before) Object.defineProperty(globalThis, 'MediaSource', before); else delete (globalThis as Record<string, unknown>).MediaSource; });
    Object.defineProperty(globalThis, 'MediaSource', { configurable: true, value: class extends EventTarget {
      readyState = 'open';
      static isTypeSupported() { return true; }
      addSourceBuffer() { return buffer; }
      endOfStream() {}
    } });
    const jumps: number[] = [];
    let position = 0;
    const video = {
      get currentTime() { return position; },
      set currentTime(to: number) { jumps.push(to - position); position = to; },
      play: () => Promise.resolve(), removeAttribute() {}, load() {},
    } as unknown as HTMLVideoElement;
    let piece = 0;
    // The first piece leaves 10 s unplayed; after that one second plays for each second that arrives.
    const body = new ReadableStream<Uint8Array>({
      async pull(controller) {
        await new Promise((resolve) => setImmediate(resolve));
        if (piece > 0) { now += 1000; position += piece > 1 ? 1 : 0; }
        if (piece > 20) return controller.close();
        controller.enqueue(piece === 0 ? INIT : new Uint8Array(8));
        piece += 1;
      },
    }, { highWaterMark: 0 });
    await playFmp4Feed(video, '/feed', { signal: new AbortController().signal, fetchImpl: async () => new Response(body), onError() {} });
    assert.equal(jumps.length, 1, jumps.join());
    assert.ok(jumps[0] > 7, String(jumps[0]));
  });
});
