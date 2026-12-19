import { ref } from 'vue'

// Channels this TV has played, newest first. Kept on the device only, like favourites:
// the gateway never sees it, and only the opaque channel ID and display name are stored.

export interface RecentChannel { id: string; name: string; watchedAt: number }
export interface RecentStorage { getItem(key: string): string | null; setItem(key: string, value: string): void }

export const RECENT_KEY = 'nexus.iptv.recent.v1'
export const RECENT_LIMIT = 8
const NAME_LIMIT = 120
const idPattern = /^[a-f0-9]{16,64}$/i

function cleanName(name: unknown) {
  return typeof name === 'string' ? name.trim().slice(0, NAME_LIMIT) : ''
}

function validEntry(entry: unknown): entry is RecentChannel {
  const item = entry as RecentChannel
  return typeof item?.id === 'string' && idPattern.test(item.id) && cleanName(item.name) !== ''
    && Number.isSafeInteger(item.watchedAt) && item.watchedAt > 0
}

// Unreadable or tampered storage gives an empty list rather than an error on Home.
export function parseRecent(raw: string | null): RecentChannel[] {
  let data: unknown
  try { data = JSON.parse(raw || '[]') } catch { return [] }
  if (!Array.isArray(data)) return []
  const seen = new Set<string>()
  return data.filter(validEntry)
    .map(({ id, name, watchedAt }) => ({ id, name: cleanName(name), watchedAt }))
    .sort((a, b) => b.watchedAt - a.watchedAt)
    .filter(({ id }) => !seen.has(id) && Boolean(seen.add(id)))
    .slice(0, RECENT_LIMIT)
}

export function addRecent(list: RecentChannel[], channel: { id: string; name: string }, now: number): RecentChannel[] {
  const name = cleanName(channel.name)
  if (!idPattern.test(channel.id) || !name) return list
  return [{ id: channel.id, name, watchedAt: now }, ...list.filter(({ id }) => id !== channel.id)].slice(0, RECENT_LIMIT)
}

function defaultStorage(): RecentStorage | undefined {
  try { return globalThis.localStorage } catch { return undefined }
}

export function readRecent(storage = defaultStorage()): RecentChannel[] {
  try { return parseRecent(storage?.getItem(RECENT_KEY) ?? null) } catch { return [] }
}

// Returns false when the device refuses to store it; playback carries on regardless.
export function recordRecentChannel(channel: { id: string; name: string }, storage = defaultStorage(), now = Date.now()) {
  try {
    if (!storage) return false
    storage.setItem(RECENT_KEY, JSON.stringify(addRecent(readRecent(storage), channel, now)))
    return true
  } catch { return false }
}

export function watchedAgo(watchedAt: number, now: number) {
  const minutes = Math.floor(Math.max(0, now - watchedAt) / 60_000)
  if (minutes < 1) return 'Just now'
  if (minutes < 60) return `${minutes} min ago`
  const hours = Math.floor(minutes / 60)
  if (hours < 24) return `${hours} h ago`
  const days = Math.floor(hours / 24)
  return days === 1 ? 'Yesterday' : `${days} days ago`
}

export type ResumeTarget = { kind: 'wait' } | { kind: 'play'; id: string } | { kind: 'missing' }

// What a ?channel=<id> link should do with the guide as loaded so far.
// An empty guide means it has not loaded (or the gateway is away), so the link waits.
export function resumeTarget(channels: ReadonlyArray<{ id: string; playable?: boolean }>, wanted: unknown): ResumeTarget {
  if (typeof wanted !== 'string' || !channels.length) return { kind: 'wait' }
  const channel = channels.find(({ id }) => id === wanted)
  return channel?.playable === true ? { kind: 'play', id: channel.id } : { kind: 'missing' }
}

// The same query without one key, so clearing the resume link keeps any other parameters.
export function withoutQueryKey<T extends Record<string, unknown>>(query: T, key: string) {
  const next = { ...query }
  delete next[key]
  return next
}

export function useIptvRecent() {
  const channels = ref(readRecent())
  return { channels, reload: () => { channels.value = readRecent() } }
}
