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
        const codec = parseAvcCodec(split.init)
        const mime = codec ? `video/mp4; codecs="${codec}"` : 'video/mp4; codecs="avc1.42E01E"'
        if (!MediaSourceCtor.isTypeSupported(mime)) {
          options.onError?.('codec_unsupported')
          return
        }
        const buffer = mediaSource.addSourceBuffer(mime)
        sourceBuffer = buffer
        enqueue(() => appendNow(video, buffer, split.init))
        if (split.rest.length) enqueue(() => appendNow(video, buffer, split.rest))
        pending = new Uint8Array(0)
        void video.play().catch(() => undefined)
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
