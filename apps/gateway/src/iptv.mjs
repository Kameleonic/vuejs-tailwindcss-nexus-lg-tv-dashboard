import { constants } from 'node:fs';
import { open, stat } from 'node:fs/promises';

const MAX_BYTES = 32 * 1024 * 1024;
const MAX_CHANNELS = 10_000;
const MAX_PROGRAMMES = 100_000;
const MAX_EPOCH = 8_640_000_000_000_000;
const HEX_ID = /^[a-f\d]{16,64}$/i;
const UTC_TIME = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.(\d{1,3}))?Z$/;
const PRIVATE_LINK = /(?:\b(?:[a-z][a-z\d+.-]*:\/\/|(?:file|magnet|data|blob|mailto|plugin|smb|rtsp|acestream):|www\.|[a-z]:[\\/])|\\\\)[^\s<>"']*/gi;
const PRIVATE_PATH = /(^|[\s(\[=])(?:\/{1,2}|\.{1,2}[\\/])[^\s<>"']+/g;

function invalid() {
  return new Error('Invalid IPTV guide');
}

function publicText(value, maxLength, allowEmpty = false) {
  if (typeof value !== 'string' || value.length > maxLength || /[\x00-\x1f\x7f]/.test(value)) throw invalid();
  const cleaned = value.trim().replace(PRIVATE_LINK, '[redacted]').replace(PRIVATE_PATH, '$1[redacted]')
    .replace(/\b(?:username|user|password|passwd|secret|token|api[_-]?key)\s*=\s*[^\s&]+/gi, '[redacted]');
  if (!cleaned && !allowEmpty) throw invalid();
  return cleaned;
}

function importTimestamp(value) {
  const match = typeof value === 'string' && UTC_TIME.exec(value);
  const timestamp = match ? Date.parse(value) : NaN;
  if (!Number.isFinite(timestamp)) throw invalid();
  const normalized = value.slice(0, 19) + '.' + (match[1] ?? '').padEnd(3, '0') + 'Z';
  if (new Date(timestamp).toISOString() !== normalized) throw invalid();
  return value;
}

// An optional detail field: absent stays absent, anything present must be valid text.
function optionalText(value, maxLength) {
  if (value === undefined) return undefined;
  return publicText(value, maxLength, true) || undefined;
}

function programme(raw) {
  const { start, end, title, subTitle, desc, episode, categories } = raw ?? {};
  if (!Number.isSafeInteger(start) || !Number.isSafeInteger(end) || start < 0 || end <= start || end > MAX_EPOCH) {
    throw invalid();
  }
  if (categories !== undefined && (!Array.isArray(categories) || categories.length > 8)) throw invalid();
  const result = { title: publicText(title, 500), start, end };
  const details = {
    subTitle: optionalText(subTitle, 300),
    desc: optionalText(desc, 1000),
    episode: optionalText(episode, 60),
    categories: categories?.map((item) => publicText(item, 100)),
  };
  for (const [key, value] of Object.entries(details)) {
    if (value !== undefined && !(Array.isArray(value) && value.length === 0)) result[key] = value;
  }
  return result;
}

// The guide row carries only the short fields; descriptions are served by the schedule route.
function slot(item) {
  if (!item) return null;
  const { title, start, end, subTitle, episode } = item;
  return { title, start, end, ...(subTitle ? { subTitle } : {}), ...(episode ? { episode } : {}) };
}

const GUIDE_MATCHES = new Set(['feed', 'name']);

// A private logo URL is kept for the logo proxy only; it never appears in public output.
function privateHttpUrl(value) {
  return typeof value === 'string' && value.length <= 8192 && /^https?:\/\/[^\s]+$/i.test(value) ? value : null;
}

function parseGuide(raw) {
  if (![1, 2].includes(raw?.version) || !Array.isArray(raw.channels) || raw.channels.length > MAX_CHANNELS) throw invalid();
  const importedAt = importTimestamp(raw.importedAt);
  const ids = new Set();
  let programmeCount = 0;
  let guideEnd = null;
  const channels = raw.channels.map(channel => {
    if (typeof channel?.id !== 'string' || !HEX_ID.test(channel.id) || !Array.isArray(channel.programmes)) throw invalid();
    const { id } = channel;
    const identity = id.toLowerCase();
    if (ids.has(identity)) throw invalid();
    ids.add(identity);

    programmeCount += channel.programmes.length;
    if (programmeCount > MAX_PROGRAMMES) throw invalid();
    const programmes = channel.programmes.map(programme).sort((a, b) => a.start - b.start || a.end - b.end);
    let latestEnd = 0;
    const endThroughIndex = programmes.map(({ end }) => {
      latestEnd = Math.max(latestEnd, end);
      return latestEnd;
    });
    if (latestEnd > 0) guideEnd = Math.max(guideEnd ?? 0, latestEnd);
    const hls = raw.version === 2 && typeof channel.hls === 'string' && channel.hls.length <= 8192
      && /^https?:\/\/[^\s]+\.m3u8(?:[?#]\S*)?$/i.test(channel.hls) ? channel.hls : null;
    if (channel.guideMatch !== undefined && !GUIDE_MATCHES.has(channel.guideMatch)) throw invalid();
    return {
      id, hls, logo: privateHttpUrl(channel.logo), name: publicText(channel.name, 256),
      group: publicText(channel.group, 256, true), programmes, endThroughIndex,
      guideMatch: channel.guideMatch ?? null, guideName: optionalText(channel.guideName, 256) ?? null,
    };
  });
  return { importedAt, channels, programmeCount, guideEnd };
}

function firstUpcoming(programmes, now) {
  let low = 0;
  let high = programmes.length;
  while (low < high) {
    const middle = Math.floor((low + high) / 2);
    if (programmes[middle].start <= now) low = middle + 1;
    else high = middle;
  }
  return low;
}

function currentIndex(programmes, endThroughIndex, nextIndex, time) {
  for (let index = nextIndex - 1; index >= 0 && endThroughIndex[index] > time; index--) {
    if (programmes[index].end > time) return index;
  }
  return -1;
}

function channelAt({ id, name, group, programmes, endThroughIndex, hls, logo, guideMatch, guideName }, time) {
  const nextIndex = firstUpcoming(programmes, time);
  const nowIndex = currentIndex(programmes, endThroughIndex, nextIndex, time);
  const approximate = guideMatch && programmes.length > 0;
  return {
    id, name, group, now: slot(programmes[nowIndex]), ...(hls ? { playable: true } : {}), ...(logo ? { logo: true } : {}),
    next: slot(programmes[nextIndex]),
    hasGuide: programmes.length > 0,
    ...(approximate ? { guideMatch, ...(guideName ? { guideName } : {}) } : {}),
  };
}

const SCHEDULE_HOURS = 24;
const SCHEDULE_MAX = 48;

// The current programme and those starting within the next 24 hours, with full details.
function scheduleAt(channel, time) {
  const { programmes, endThroughIndex } = channel;
  const nextIndex = firstUpcoming(programmes, time);
  const nowIndex = currentIndex(programmes, endThroughIndex, nextIndex, time);
  const until = time + SCHEDULE_HOURS * 3_600_000;
  const items = [];
  if (nowIndex >= 0) items.push(programmes[nowIndex]);
  for (let index = nextIndex; index < programmes.length && items.length < SCHEDULE_MAX; index++) {
    if (programmes[index].start >= until) break;
    items.push(programmes[index]);
  }
  return {
    id: channel.id, name: channel.name,
    ...(channel.guideMatch && programmes.length ? { guideMatch: channel.guideMatch, ...(channel.guideName ? { guideName: channel.guideName } : {}) } : {}),
    programmes: items.map((item) => ({ ...item, ...(item.categories ? { categories: [...item.categories] } : {}) })),
  };
}

function fingerprint(info) {
  if (!info.isFile() || info.size > MAX_BYTES) throw invalid();
  return [info.dev, info.ino, info.size, info.mtimeMs, info.ctimeMs].join(':');
}

async function readGuide(path) {
  const file = await open(path, constants.O_RDONLY | (constants.O_NONBLOCK ?? 0));
  try {
    const info = await file.stat();
    const key = fingerprint(info);
    const buffer = Buffer.alloc(info.size + 1);
    let read = 0;
    while (read < buffer.length) {
      const { bytesRead } = await file.read(buffer, read, buffer.length - read, read);
      if (bytesRead === 0) break;
      read += bytesRead;
    }
    if (read !== info.size || fingerprint(await file.stat()) !== key) throw invalid();
    const guide = parseGuide(JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(buffer.subarray(0, read))));
    return { key, guide };
  } finally {
    await file.close();
  }
}

// Reads one guide file with fingerprint caching. A missing file is null; an invalid file throws.
function createFileReader() {
  const cache = new Map();
  return async function read(path) {
    if (typeof path !== 'string' || /^[\\/]{2}|^[a-z][a-z\d+.-]*:\/\//i.test(path)) throw invalid();
    try {
      const key = fingerprint(await stat(path));
      const cached = cache.get(path);
      if (cached?.key === key) return cached;
      const next = await readGuide(path);
      cache.set(path, next);
      return next;
    } catch (error) {
      cache.delete(path);
      if (error?.code === 'ENOENT') return null;
      throw invalid();
    }
  };
}

// A provider with playback switched off never exposes HLS links, even if its snapshot still has them.
function withoutPlayback(guide) {
  return { ...guide, channels: guide.channels.map(channel => ({ ...channel, hls: null })) };
}

function mergeGuides(parts) {
  const channels = [];
  let importedAt = null;
  let programmeCount = 0;
  let guideEnd = null;
  for (const { providerId, guide } of parts) {
    for (const channel of guide.channels) {
      channels.push(providerId ? { ...channel, id: providerId + channel.id } : channel);
    }
    if (!importedAt || guide.importedAt > importedAt) importedAt = guide.importedAt;
    programmeCount += guide.programmeCount;
    if (guide.guideEnd !== null) guideEnd = Math.max(guideEnd ?? 0, guide.guideEnd);
  }
  if (channels.length > MAX_CHANNELS) throw invalid();
  return { importedAt, channels, programmeCount, guideEnd };
}

// Accepts a legacy single-file path, as before, or { legacyFile, store }.
// Each enabled provider's snapshot contributes channels whose IDs are prefixed by the provider ID.
// The legacy file keeps its unprefixed IDs so existing favourites still match.
export function createIptvService(options) {
  const legacyFile = typeof options === 'object' && options !== null ? options.legacyFile : options;
  const store = typeof options === 'object' && options !== null ? options.store ?? null : null;
  const readFileGuide = createFileReader();
  let loading;
  // The merged guide is rebuilt only when a file, provider or playback setting changes.
  let merged = { key: undefined, guide: null, byId: null };

  async function current() {
    const parts = [];
    const keys = [];
    if (legacyFile) {
      const legacy = await readFileGuide(legacyFile);
      if (legacy) {
        parts.push({ providerId: '', guide: legacy.guide, playback: true });
        keys.push(`legacy:${legacy.key}`);
      }
    }
    if (store) {
      for (const entry of (await store.entries()).filter((item) => item.enabled)) {
        const path = store.snapshotPath(entry.id);
        let snapshot = null;
        try { snapshot = path ? await readFileGuide(path) : null; } catch { snapshot = null; }
        if (!snapshot) continue;
        parts.push({ providerId: entry.id, guide: snapshot.guide, playback: entry.playback });
        // The playback setting is part of the key, so switching it off also resets relay links.
        keys.push(`${entry.id}:${entry.playback ? 'play' : 'guide'}:${snapshot.key}`);
      }
    }
    if (parts.length === 0) return { key: undefined, guide: null, byId: null };
    const key = keys.join('|');
    if (merged.key !== key) {
      const guide = mergeGuides(parts.map((part) => (part.playback ? part : { ...part, guide: withoutPlayback(part.guide) })));
      merged = { key, guide, byId: null };
    }
    return merged;
  }

  function channelById(state, id) {
    if (!state.guide) return null;
    state.byId ??= new Map(state.guide.channels.map((channel) => [channel.id, channel]));
    return state.byId.get(id) ?? null;
  }

  return {
    async revision() {
      return (await current()).key;
    },
    async source(id) {
      return channelById(await current(), id)?.hls ?? null;
    },
    async logoSource(id) {
      return channelById(await current(), id)?.logo ?? null;
    },
    // Returns null for an unknown channel.
    async schedule(id, now = Date.now()) {
      const { guide } = await current();
      const channel = guide?.channels.find((item) => item.id.toLowerCase() === String(id).toLowerCase());
      return channel ? scheduleAt(channel, now) : null;
    },
    async snapshot(now = Date.now()) {
      loading ??= current().finally(() => { loading = undefined; });
      const { guide } = await loading;
      if (!guide) return null;
      return { ...guide, channels: guide.channels.map(channel => channelAt(channel, now)) };
    },
  };
}
