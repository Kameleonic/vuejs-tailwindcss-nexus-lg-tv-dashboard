import { randomBytes } from 'node:crypto';
import { readFile, rename, stat, writeFile, rm } from 'node:fs/promises';
import { fetchPublicMedia } from './iptv-fetch.mjs';
import {
  LIMITS, SourceError, buildSnapshot, channelIdsFile, inflateGuide, mergeGuides, parsePlaylist,
} from './iptv-source.mjs';

// Operator-set local XMLTV file (NEXUS_EPG_FILE). Read-only, size-limited. Any problem means
// it is skipped, so remote listings still apply. The path is never returned or logged.
async function readLocalGuide(file) {
  if (!file || !file.trim()) return null;
  try {
    const info = await stat(file);
    if (!info.isFile() || info.size > LIMITS.guideBytes) return null;
    return inflateGuide(await readFile(file));
  } catch {
    return null;
  }
}

// Refreshes one provider from its private source URLs. A failed refresh keeps the previous
// snapshot and records only an error kind; URLs and provider responses are never logged or stored.

const PLAYLIST_TIMEOUT_MS = 30_000;
const GUIDE_TIMEOUT_MS = 60_000;
const HOUR_MS = 3_600_000;
const SCHEDULER_TICK_MS = 10 * 60_000;
const ERROR_KINDS = new Set(['no_source', 'fetch_failed', 'invalid_source', 'limit', 'hls_playlist', 'empty']);

function errorKind(error) {
  if (error instanceof SourceError) return error.kind.replace(/-/g, '_');
  return 'fetch_failed';
}

async function download(fetchImpl, url, maxBytes, timeoutMs) {
  const result = await fetchImpl(url, { maxBytes, timeoutMs });
  if (result.status !== 200 || !Buffer.isBuffer(result.body)) throw new Error('fetch failed');
  return result.body;
}

async function writeSnapshotAtomic(path, json) {
  const temporary = `${path}.${randomBytes(6).toString('hex')}.tmp`;
  try {
    await writeFile(temporary, json, { encoding: 'utf8', mode: 0o600 });
    await rename(temporary, path);
  } finally {
    await rm(temporary, { force: true });
  }
}

// Returns { ok: true, channels, guide? } or { ok: false, error } with an error kind.
// guide counts how channels matched the XMLTV listings: exact, caseless, feed, name or none.
export async function refreshProvider({ store, id, now = Date.now(), fetchImpl = fetchPublicMedia, epgFile = process.env.NEXUS_EPG_FILE }) {
  const entry = (await store.entries()).find((item) => item.id === id);
  if (!entry) return { ok: false, error: 'no_source', missing: true };
  const source = await store.sourceFor(id);
  if (!source?.playlistUrl) return { ok: false, error: 'no_source' };
  const path = store.snapshotPath(id);
  const at = new Date(now).toISOString();
  try {
    const playlistText = (await download(fetchImpl, source.playlistUrl, LIMITS.playlistBytes, PLAYLIST_TIMEOUT_MS)).toString('utf8');
    const channels = parsePlaylist(playlistText, { playback: entry.playback });
    if (channels.length === 0) throw new SourceError('empty');
    // Local source first, so an operator-built exact listing beats an approximate remote one.
    const guideSources = [];
    const local = await readLocalGuide(epgFile);
    if (local) guideSources.push({ bytes: local, optional: true });
    if (source.guideUrl) {
      const guideBytes = await download(fetchImpl, source.guideUrl, LIMITS.guideBytes, GUIDE_TIMEOUT_MS);
      guideSources.push({ bytes: inflateGuide(guideBytes), optional: false });
    }
    const guide = guideSources.length ? mergeGuides(channels, guideSources) : null;
    const json = buildSnapshot({ channels, playback: entry.playback, importedAt: at });
    await writeSnapshotAtomic(path, json);
    // Best effort: a missing IDs file only leaves the offline builder on its previous list.
    const idsPath = store.idsPath(id);
    if (idsPath) {
      await writeSnapshotAtomic(idsPath, channelIdsFile({ channels, guided: Boolean(guide), generatedAt: at }))
        .catch(() => {});
    }
    await store.recordRefresh(id, { at, error: null });
    return { ok: true, channels: channels.length, ...(guide ? { guide } : {}) };
  } catch (error) {
    const kind = ERROR_KINDS.has(errorKind(error)) ? errorKind(error) : 'fetch_failed';
    await store.recordRefresh(id, { at, error: kind });
    return { ok: false, error: kind };
  }
}

export function isRefreshDue(entry, now = Date.now()) {
  if (!entry.enabled || !entry.sourceConfigured) return false;
  if (!entry.lastRefreshAt) return true;
  const last = Date.parse(entry.lastRefreshAt);
  if (!Number.isFinite(last)) return true;
  return now - last >= entry.refreshHours * HOUR_MS;
}

// Runs due refreshes one at a time. Returns a stop function. The timer is unref'd so it never keeps the process alive.
export function startRefreshScheduler({ store, intervalMs = SCHEDULER_TICK_MS, fetchImpl, log = () => {} }) {
  let running = false;
  async function tick() {
    if (running) return;
    running = true;
    try {
      for (const entry of await store.entries()) {
        if (!isRefreshDue(entry)) continue;
        const result = await refreshProvider({ store, id: entry.id, fetchImpl });
        log(result.ok ? 'iptv refresh ok' : `iptv refresh failed: ${result.error}`);
      }
    } catch {
      log('iptv refresh scheduler error');
    } finally {
      running = false;
    }
  }
  const timer = setInterval(() => { void tick(); }, intervalMs);
  timer.unref?.();
  return () => clearInterval(timer);
}
