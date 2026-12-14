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

function programme(raw) {
  const { start, end, title } = raw ?? {};
  if (!Number.isSafeInteger(start) || !Number.isSafeInteger(end) || start < 0 || end <= start || end > MAX_EPOCH) {
    throw invalid();
  }
  return { title: publicText(title, 500), start, end };
}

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
    return {
      id, hls, logo: privateHttpUrl(channel.logo), name: publicText(channel.name, 256),
      group: publicText(channel.group, 256, true), programmes, endThroughIndex,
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

function channelAt({ id, name, group, programmes, endThroughIndex, hls, logo }, time) {
  const nextIndex = firstUpcoming(programmes, time);
  let current = null;
  for (let index = nextIndex - 1; index >= 0 && endThroughIndex[index] > time; index--) {
    if (programmes[index].end > time) {
      current = { ...programmes[index] };
      break;
    }
  }
  return {
    id, name, group, now: current, ...(hls ? { playable: true } : {}), ...(logo ? { logo: true } : {}),
    next: programmes[nextIndex] ? { ...programmes[nextIndex] } : null,
    hasGuide: programmes.length > 0,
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

  async function current() {
    const parts = [];
    const keys = [];
    if (legacyFile) {
      const legacy = await readFileGuide(legacyFile);
      if (legacy) {
        parts.push({ providerId: '', guide: legacy.guide });
        keys.push(`legacy:${legacy.key}`);
      }
    }
    if (store) {
      for (const entry of (await store.entries()).filter((item) => item.enabled)) {
        const path = store.snapshotPath(entry.id);
        let snapshot = null;
        try { snapshot = path ? await readFileGuide(path) : null; } catch { snapshot = null; }
        if (!snapshot) continue;
        parts.push({ providerId: entry.id, guide: entry.playback ? snapshot.guide : withoutPlayback(snapshot.guide) });
        keys.push(`${entry.id}:${snapshot.key}`);
      }
    }
    if (parts.length === 0) return { key: undefined, guide: null };
    return { key: keys.join('|'), guide: mergeGuides(parts) };
  }

  return {
    async revision() {
      return (await current()).key;
    },
    async source(id) {
      const { guide } = await current();
      return guide?.channels.find(channel => channel.id === id)?.hls ?? null;
    },
    async logoSource(id) {
      const { guide } = await current();
      return guide?.channels.find(channel => channel.id === id)?.logo ?? null;
    },
    async snapshot(now = Date.now()) {
      loading ??= current().finally(() => { loading = undefined; });
      const { guide } = await loading;
      if (!guide) return null;
      return { ...guide, channels: guide.channels.map(channel => channelAt(channel, now)) };
    },
  };
}
