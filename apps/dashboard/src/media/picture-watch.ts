export type PictureState = 'connecting' | 'moving' | 'waiting' | 'paused' | 'no_video' | 'stalled'

export interface PictureLimits { waitingMs: number; stalledMs: number; firstPictureMs: number }

// The gateway ends a dead feed first (65 s without a first picture, then 15 s without data). These
// are a little longer, so the TV only steps in when it cannot see what the gateway sees.
export const PICTURE_LIMITS: PictureLimits = { waitingMs: 5000, stalledMs: 20000, firstPictureMs: 75000 }

/** Judges from the playback position whether a picture is really moving. Call about once a second. */
export function createPictureWatch(startedAt: number, limits: PictureLimits = PICTURE_LIMITS) {
  let position = 0
  let movedAt = startedAt
  return function check(video: { currentTime: number; paused: boolean; seen: boolean }, now: number): PictureState {
    if (video.currentTime !== position || (video.paused && video.seen)) movedAt = now
    position = video.currentTime
    const still = now - movedAt
    if (!video.seen) return now - startedAt >= limits.firstPictureMs ? 'no_video' : 'connecting'
    if (video.paused) return 'paused'
    if (still >= limits.stalledMs) return 'stalled'
    return still >= limits.waitingMs ? 'waiting' : 'moving'
  }
}
