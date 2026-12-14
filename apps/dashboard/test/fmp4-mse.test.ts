import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { parseAvcCodec, splitInitSegment } from '../src/media/fmp4-mse.ts';

// Init segment (ftyp + moov) from a 320x240 H.264 baseline 3.0 clip, made with ffmpeg
// -movflags frag_keyframe+empty_moov+default_base_moof.
const INIT_BASE64 = 'AAAAHGZ0eXBpc281AAACAGlzbzVpc282bXA0MQAAAultb292AAAAbG12aGQAAAAAAAAAAAAAAAAAAAPoAAAAAAABAAABAAAAAAAAAAAAAAAAAQAAAAAAAAAAAAAAAAAAAAEAAAAAAAAAAAAAAAAAAEAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAACAAAB63RyYWsAAABcdGtoZAAAAAMAAAAAAAAAAAAAAAEAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAQAAAAAAAAAAAAAAAAAAAAEAAAAAAAAAAAAAAAAAAEAAAAABQAAAAPAAAAAAAYdtZGlhAAAAIG1kaGQAAAAAAAAAAAAAAAAAACgAAAAAAFXEAAAAAAAtaGRscgAAAAAAAAAAdmlkZQAAAAAAAAAAAAAAAFZpZGVvSGFuZGxlcgAAAAEybWluZgAAABR2bWhkAAAAAQAAAAAAAAAAAAAAJGRpbmYAAAAcZHJlZgAAAAAAAAABAAAADHVybCAAAAABAAAA8nN0YmwAAACmc3RzZAAAAAAAAAABAAAAlmF2YzEAAAAAAAAAAQAAAAAAAAAAAAAAAAAAAAABQADwAEgAAABIAAAAAAAAAAEVTGF2YzYyLjI4LjEwMCBsaWJ4MjY0AAAAAAAAAAAAAAAY//8AAAAwYXZjQwFCwB7/4QAYZ0LAHtkBQfsBEAAAAwAQAAADAKDxYuSAAQAFaMuDyyAAAAAQcGFzcAAAAAEAAAABAAAAEHN0dHMAAAAAAAAAAAAAABBzdHNjAAAAAAAAAAAAAAAUc3RzegAAAAAAAAAAAAAAAAAAABBzdGNvAAAAAAAAAAAAAAAobXZleAAAACB0cmV4AAAAAAAAAAEAAAABAAAAAAAAAAAAAAAAAAAAYnVkdGEAAABabWV0YQAAAAAAAAAhaGRscgAAAAAAAAAAbWRpcmFwcGwAAAAAAAAAAAAAAAAtaWxzdAAAACWpdG9vAAAAHWRhdGEAAAABAAAAAExhdmY2Mi4xMi4xMDA=';
const INIT = Uint8Array.from(Buffer.from(INIT_BASE64, 'base64'));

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
