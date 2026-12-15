// Plays a fragmented-MP4 stream from the gateway through Media Source Extensions.
//
// webOS does not play a fragmented MP4 that is set as a plain <video src>: the TV reports
// MEDIA_ERR_SRC_NOT_SUPPORTED (Format error) before decoding a frame. Desktop Chromium accepts
// the same URL. Feeding the bytes into a SourceBuffer avoids that path.

const BOX_HEADER_BYTES = 8

function fourcc(bytes: Uint8Array, offset: number): string {
  return String.fromCharCode(bytes[offset], bytes[offset + 1], bytes[offset + 2], bytes[offset + 3])
}

function readU32(bytes: Uint8Array, offset: number): number {
  return ((bytes[offset] << 24) >>> 0) + (bytes[offset + 1] << 16) + (bytes[offset + 2] << 8) + bytes[offset + 3]
}

/**
 * Returns the init segment (ftyp + moov) and any bytes after it, or null while the moov box is
 * still incomplete. Only top-level boxes are read; a 64-bit box size is handled.
 */
export function splitInitSegment(bytes: Uint8Array): { init: Uint8Array; rest: Uint8Array } | null {
  let offset = 0
  while (offset + BOX_HEADER_BYTES <= bytes.length) {
    let size = readU32(bytes, offset)
    let headerBytes = BOX_HEADER_BYTES
    if (size === 1) {
      if (offset + 16 > bytes.length) return null
      size = readU32(bytes, offset + 8) * 2 ** 32 + readU32(bytes, offset + 12)
      headerBytes = 16
    }
    if (size < headerBytes) return null
    if (offset + size > bytes.length) return null
    if (fourcc(bytes, offset + 4) === 'moov') {
      const end = offset + size
      return { init: bytes.subarray(0, end), rest: bytes.subarray(end) }
    }
    offset += size
  }
  return null
}

/**
 * Builds the MIME codec string (avc1.PPCCLL) from the avcC box inside an init segment.
 * Returns null when the init segment has no H.264 configuration record.
 */
export function parseAvcCodec(init: Uint8Array): string | null {
  for (let i = 0; i + 8 <= init.length; i += 1) {
    if (fourcc(init, i) !== 'avcC') continue
    // avcC payload: configurationVersion, AVCProfileIndication, profile_compatibility, AVCLevelIndication.
    const payload = i + 4
    if (payload + 4 > init.length) return null
    const hex = (value: number) => value.toString(16).padStart(2, '0')
    return `avc1.${hex(init[payload + 1])}${hex(init[payload + 2])}${hex(init[payload + 3])}`
  }
  return null
}

/** Reads an MPEG-4 descriptor length: 1 to 4 bytes of 7 bits, high bit set while more follow. */
function readDescriptorLength(bytes: Uint8Array, offset: number): { length: number; next: number } | null {
  let length = 0
  for (let i = 0; i < 4; i += 1) {
    if (offset + i >= bytes.length) return null
    const byte = bytes[offset + i]
    length = (length << 7) | (byte & 0x7f)
    if ((byte & 0x80) === 0) return { length, next: offset + i + 1 }
  }
  return null
}

const AAC_LC_CODEC = 'mp4a.40.2'

/**
 * Builds the MIME codec string for the init segment's audio track: `mp4a.OO.A` from the esds box
 * (object type indication, then the AAC audio object type), or `opus` for an Opus sample entry.
 * Returns null when there is no audio track. An mp4a entry whose esds cannot be read is reported
 * as AAC-LC, the only audio the doorbell bridge produces.
 */
export function parseAudioCodec(init: Uint8Array): string | null {
  let mp4a = -1
  for (let i = 0; i + 4 <= init.length; i += 1) {
    const type = fourcc(init, i)
    if (type === 'Opus') return 'opus'
    if (type === 'mp4a') {
      mp4a = i
      break
    }
  }
  if (mp4a < 0) return null
  let esds = -1
  for (let i = mp4a; i + 4 <= init.length; i += 1) {
    if (fourcc(init, i) === 'esds') {
      esds = i
      break
    }
  }
  if (esds < 0) return AAC_LC_CODEC
  // esds payload: version and flags (4 bytes), then the ES_Descriptor (tag 0x03).
  let p = esds + 8
  if (init[p] !== 0x03) return AAC_LC_CODEC
  let length = readDescriptorLength(init, p + 1)
  if (!length) return AAC_LC_CODEC
  p = length.next
  // ES_ID (2 bytes) and flags, then optional dependency, URL and OCR fields.
  const flags = init[p + 2]
  p += 3
  if (flags & 0x80) p += 2
  if (flags & 0x40) p += 1 + (init[p] ?? 0)
  if (flags & 0x20) p += 2
  // DecoderConfigDescriptor (tag 0x04): objectTypeIndication, then 12 bytes before its children.
  if (init[p] !== 0x04) return AAC_LC_CODEC
  length = readDescriptorLength(init, p + 1)
  if (!length || length.next >= init.length) return AAC_LC_CODEC
  p = length.next
  const objectType = init[p]
  if (objectType !== 0x40) return `mp4a.${objectType.toString(16)}`
  p += 13
  // DecoderSpecificInfo (tag 0x05): the AudioSpecificConfig, whose first 5 bits are the object type.
  if (init[p] !== 0x05) return AAC_LC_CODEC
  length = readDescriptorLength(init, p + 1)
  if (!length || length.next >= init.length) return AAC_LC_CODEC
  const first = init[length.next]
  let audioObjectType = first >> 3
  if (audioObjectType === 31) {
    if (length.next + 1 >= init.length) return AAC_LC_CODEC
    audioObjectType = 32 + (((first & 0x07) << 3) | (init[length.next + 1] >> 5))
  }
  return `mp4a.40.${audioObjectType}`
}

/**
 * The SourceBuffer MIME type for an init segment. It must name every track: a SourceBuffer opened
 * for video alone rejects an init segment that also carries audio.
 */
export function mseMimeType(init: Uint8Array): string {
  const codecs = [parseAvcCodec(init) ?? 'avc1.42E01E']
  const audio = parseAudioCodec(init)
  if (audio) codecs.push(audio)
  return `video/mp4; codecs="${codecs.join(', ')}"`
}

/**
 * Starts playback with sound. When the browser refuses audible autoplay, mutes and tries again so
 * the picture still plays; the user can unmute from the controls.
 */
export async function playWithSoundFallback(video: HTMLVideoElement): Promise<'playing' | 'muted' | 'failed'> {
  try {
    // Older webOS builds return undefined rather than a promise.
    await video.play()
    return 'playing'
  } catch (error) {
    if ((error as { name?: string } | null)?.name !== 'NotAllowedError') return 'failed'
  }
  video.muted = true
  try {
    await video.play()
    return 'muted'
  } catch {
    return 'failed'
  }
}

export interface MseFeedOptions {
  signal: AbortSignal
  fetchImpl?: typeof fetch
  onError?: (reason: string) => void
}

function waitForUpdateEnd(sourceBuffer: SourceBuffer): Promise<void> {
  if (!sourceBuffer.updating) return Promise.resolve()
  return new Promise((resolve, reject) => {
    const done = () => {
      sourceBuffer.removeEventListener('updateend', done)
      sourceBuffer.removeEventListener('error', failed)
      resolve()
    }
    const failed = () => {
      sourceBuffer.removeEventListener('updateend', done)
      sourceBuffer.removeEventListener('error', failed)
      reject(new Error('source_buffer_error'))
    }
    sourceBuffer.addEventListener('updateend', done)
    sourceBuffer.addEventListener('error', failed)
  })
}

/** Appends one chunk, trimming old media and retrying once if the buffer is full. */
async function appendNow(video: HTMLVideoElement, buffer: SourceBuffer, data: Uint8Array): Promise<void> {
  await waitForUpdateEnd(buffer)
  try {
    buffer.appendBuffer(data as BufferSource)
  } catch {
    // Usually QuotaExceededError: keep a short back buffer and retry once.
    const keepFrom = video.currentTime - 6
    if (keepFrom > 0 && buffer.buffered.length && buffer.buffered.start(0) < keepFrom) {
      buffer.remove(0, keepFrom)
      await waitForUpdateEnd(buffer)
    }
    buffer.appendBuffer(data as BufferSource)
  }
  await waitForUpdateEnd(buffer)
  // Stay at the live edge if the player fell behind.
  if (buffer.buffered.length) {
    const liveEdge = buffer.buffered.end(buffer.buffered.length - 1)
    if (liveEdge - video.currentTime > 1.5) video.currentTime = liveEdge - 0.25
  }
}

/**
 * Starts playback of `url` in `video` and resolves when the stream ends or is aborted.
 * Falls back to a plain src only when MediaSource is unavailable.
 */
export async function playFmp4Feed(video: HTMLVideoElement, url: string, options: MseFeedOptions): Promise<void> {
  const fetchImpl = options.fetchImpl ?? globalThis.fetch
  const MediaSourceCtor = globalThis.MediaSource
  if (typeof MediaSourceCtor === 'undefined') {
    video.src = url
    return
  }

  const mediaSource = new MediaSourceCtor()
  const objectUrl = URL.createObjectURL(mediaSource)
  video.src = objectUrl

  const cleanup = () => {
    options.signal.removeEventListener('abort', onAbort)
    URL.revokeObjectURL(objectUrl)
    if (mediaSource.readyState === 'open') {
      try {
        mediaSource.endOfStream()
      } catch {
        // Already closing.
      }
    }
    video.removeAttribute('src')
    video.load()
  }
  let reader: ReadableStreamDefaultReader<Uint8Array> | null = null
  const onAbort = () => {
    void reader?.cancel().catch(() => undefined)
  }
  options.signal.addEventListener('abort', onAbort, { once: true })

  try {
    await new Promise<void>((resolve) => {
      if (mediaSource.readyState === 'open') resolve()
      else mediaSource.addEventListener('sourceopen', () => resolve(), { once: true })
    })

    const response = await fetchImpl(url, { signal: options.signal, cache: 'no-store' })
    if (!response.ok || !response.body) {
      options.onError?.(`feed_http_${response.status}`)
      return
    }
    reader = response.body.getReader()

    let pending = new Uint8Array(0)
    let sourceBuffer: SourceBuffer | null = null
    // Appends run one at a time, in order. A failed append is remembered and ends the loop.
    let chain: Promise<void> = Promise.resolve()
    let failure: unknown = null
    const enqueue = (task: () => Promise<void>) => {
      chain = chain
        .then(() => (failure ? undefined : task()))
        .catch((error) => {
          failure = failure ?? error
        })
    }

    for (;;) {
      if (failure) throw failure
      const { done, value } = await reader.read()
      if (done) break
      if (!value || value.length === 0) continue
      const merged = new Uint8Array(pending.length + value.length)
      merged.set(pending, 0)
      merged.set(value, pending.length)
      pending = merged

      if (!sourceBuffer) {
        const split = splitInitSegment(pending)
        if (!split) continue
        const mime = mseMimeType(split.init)
        if (!MediaSourceCtor.isTypeSupported(mime)) {
          options.onError?.('codec_unsupported')
          return
        }
        const buffer = mediaSource.addSourceBuffer(mime)
        sourceBuffer = buffer
        enqueue(() => appendNow(video, buffer, split.init))
        if (split.rest.length) enqueue(() => appendNow(video, buffer, split.rest))
        pending = new Uint8Array(0)
        void playWithSoundFallback(video)
        continue
      }

      const chunk = pending
      pending = new Uint8Array(0)
      enqueue(() => appendNow(video, sourceBuffer as SourceBuffer, chunk))
    }

    await chain
    if (failure) throw failure
    if (mediaSource.readyState === 'open') mediaSource.endOfStream()
  } catch (error) {
    if (!options.signal.aborted) {
      options.onError?.(error instanceof Error ? error.name : 'feed_failed')
    }
  } finally {
    cleanup()
  }
}
