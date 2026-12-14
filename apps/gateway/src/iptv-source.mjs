import { createHash } from 'node:crypto';
import { gunzipSync } from 'node:zlib';

// Parses an M3U channel playlist and XMLTV listings into the same snapshot shape the
// PowerShell importer writes. The rules mirror scripts/import-iptv.ps1 so that a manual
// import and a scheduled refresh produce the same channels.

const MiB = 1024 * 1024;
export const LIMITS = Object.freeze({
  playlistBytes: 16 * MiB,
  guideBytes: 16 * MiB,
  guideExpandedBytes: 128 * MiB,
  channels: 10_000,
  programmes: 100_000,
  programmesPerChannel: 1000,
  snapshotBytes: 32 * MiB,
});

const REASONS = new Set(['invalid', 'limit', 'hls-playlist', 'empty']);

export class SourceError extends Error {
  constructor(kind) {
    super('Source could not be used.');
    this.name = 'SourceError';
    this.kind = REASONS.has(kind) ? kind : 'invalid';
  }
}

export function opaqueChannelId(identity) {
  return createHash('sha256').update(identity, 'utf8').digest('hex').slice(0, 24);
}

function isHttpUrl(value) {
  try {
    const url = new URL(value);
    return ['http:', 'https:'].includes(url.protocol);
  } catch {
    return false;
  }
}

// Same redaction as the importer: control characters removed, credential-looking
// key/value pairs and embedded links replaced, length bounded.
export function safeLabel(value, limit = 180) {
  if (value === null || value === undefined) return '';
  let clean = String(value).replace(/[\p{Cc}\p{Cf}]/gu, '');
  clean = clean.replace(/\b(username|user|password|pass|token|secret|api[_-]?key|access[_-]?token)=([^\s&]+)/gi, '$1=[redacted]');
  clean = clean.replace(/\b[a-z][a-z0-9+.-]*:\/\/[^\s<>"']+/gi, '[link removed]').trim();
  if (clean.length > limit) clean = clean.slice(0, limit).trim();
  return clean;
}

function escapeRegex(value) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function extinfAttribute(text, name) {
  const match = new RegExp(`(?:^|\\s)${escapeRegex(name)}=(?:"([^"]*)"|'([^']*)'|([^,\\s]*))`, 'i').exec(text);
  if (!match) return '';
  return match[1] ?? match[2] ?? match[3] ?? '';
}

function extinfName(text) {
  let quote = null;
  for (let index = 0; index < text.length; index++) {
    const character = text[index];
    if (quote) {
      if (character === '\\' && index + 1 < text.length) { index++; continue; }
      if (character === quote) quote = null;
      continue;
    }
    if (character === '"' || character === "'") { quote = character; continue; }
    if (character === ',') return safeLabel(text.slice(index + 1), 180);
  }
  return '';
}

function playbackEligible(url, line) {
  return ['http:', 'https:'].includes(url.protocol) && url.port === '' && !url.username && !url.password
    && url.pathname.toLowerCase().endsWith('.m3u8') && line.length <= 8192;
}

export function parsePlaylist(text, { playback = false } = {}) {
  if (typeof text !== 'string') throw new SourceError('invalid');
  const channels = [];
  const byId = new Map();
  let pending = null;
  let sawHlsTag = false;
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim();
    if (/^#EXT-X-/i.test(line)) sawHlsTag = true;
    if (/^#EXTINF:/i.test(line)) {
      pending = {
        tvgId: extinfAttribute(line, 'tvg-id').trim(),
        group: safeLabel(extinfAttribute(line, 'group-title'), 100),
        name: extinfName(line),
        logo: extinfAttribute(line, 'tvg-logo').trim(),
      };
      continue;
    }
    if (!pending || !line || line.startsWith('#')) continue;
    let candidate = null;
    try { candidate = new URL(line); } catch { candidate = null; }
    if (candidate && ['http:', 'https:'].includes(candidate.protocol) && pending.name) {
      const identity = pending.tvgId ? `tvg:${pending.tvgId}` : `fallback:${pending.name}|${pending.group}|${line}`;
      const id = opaqueChannelId(identity);
      if (!byId.has(id)) {
        if (channels.length >= LIMITS.channels) throw new SourceError('limit');
        const channel = { id, sourceId: pending.tvgId, name: pending.name, group: pending.group, programmes: [] };
        if (playback && playbackEligible(candidate, line)) channel.hls = line;
        if (pending.logo && isHttpUrl(pending.logo) && pending.logo.length <= 8192) channel.logo = pending.logo;
        byId.set(id, channel);
        channels.push(channel);
      }
    }
    pending = null;
  }
  // An HLS media or variant playlist has no channel entries. Report it as such, not as an empty file.
  if (channels.length === 0 && sawHlsTag) throw new SourceError('hls-playlist');
  return channels;
}

const ENTITIES = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };

function decodeEntities(value) {
  return value.replace(/&(#x[0-9a-f]+|#\d+|amp|lt|gt|quot|apos);/gi, (match, body) => {
    if (body[0] === '#') {
      const code = body[1] === 'x' || body[1] === 'X' ? parseInt(body.slice(2), 16) : parseInt(body.slice(1), 10);
      return Number.isSafeInteger(code) && code >= 0 && code <= 0x10ffff ? String.fromCodePoint(code) : match;
    }
    return ENTITIES[body.toLowerCase()] ?? match;
  });
}

function parseAttributes(text) {
  const attributes = {};
  const pattern = /([A-Za-z_][\w:.-]*)\s*=\s*(?:"([^"]*)"|'([^']*)')/g;
  let match;
  while ((match = pattern.exec(text)) !== null) {
    attributes[match[1]] = decodeEntities(match[2] ?? match[3] ?? '');
  }
  return attributes;
}

function titleOf(body) {
  const match = /<title\b[^>]*>([\s\S]*?)<\/title>/i.exec(body);
  if (!match) return '';
  const inner = match[1];
  const cdata = /^\s*<!\[CDATA\[([\s\S]*?)\]\]>\s*$/.exec(inner);
  return safeLabel(cdata ? cdata[1] : decodeEntities(inner), 180);
}

// XMLTV time: YYYYMMDDHHMMSS with an optional Z or ±HHMM offset. Returns epoch milliseconds or null.
export function xmltvTime(value) {
  const match = /^\s*(\d{4})(\d{2})(\d{2})(\d{2})(\d{2})(\d{2})(?:\s*(Z|[+-]\d{4}))?\s*$/.exec(value ?? '');
  if (!match) return null;
  const [year, month, day, hour, minute, second] = match.slice(1, 7).map(Number);
  const daysInMonth = new Date(Date.UTC(year, month, 0)).getUTCDate();
  if (month < 1 || month > 12 || day < 1 || day > daysInMonth || hour > 23 || minute > 59 || second > 59) return null;
  let offsetMinutes = 0;
  const zone = match[7];
  if (zone && zone !== 'Z') {
    const sign = zone[0] === '-' ? -1 : 1;
    const hours = Number(zone.slice(1, 3));
    const minutes = Number(zone.slice(3, 5));
    if (hours > 14 || minutes > 59 || (hours === 14 && minutes !== 0)) return null;
    offsetMinutes = sign * (hours * 60 + minutes);
  }
  return Date.UTC(year, month - 1, day, hour, minute, second) - offsetMinutes * 60_000;
}

export function inflateGuide(bytes) {
  if (!Buffer.isBuffer(bytes) || bytes.length > LIMITS.guideBytes) throw new SourceError('limit');
  let output = bytes;
  if (bytes.length >= 2 && bytes[0] === 0x1f && bytes[1] === 0x8b) {
    try {
      output = gunzipSync(bytes, { maxOutputLength: LIMITS.guideExpandedBytes });
    } catch {
      throw new SourceError('limit');
    }
  }
  if (output.length > LIMITS.guideExpandedBytes) throw new SourceError('limit');
  return output;
}

// Adds programmes to the matching channels. Unknown channel IDs and invalid times are skipped.
export function parseXmltvProgrammes(bytes, channels) {
  const bySource = new Map();
  for (const channel of channels) {
    if (channel.sourceId && !bySource.has(channel.sourceId)) bySource.set(channel.sourceId, channel);
  }
  if (bySource.size === 0) return;
  let text;
  try {
    text = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  } catch {
    throw new SourceError('invalid');
  }
  if (/<!DOCTYPE|<!ENTITY/i.test(text)) throw new SourceError('invalid');
  const opening = /<programme\b([^>]*)>/g;
  let total = 0;
  let match;
  while ((match = opening.exec(text)) !== null) {
    if (++total > LIMITS.programmes) throw new SourceError('limit');
    const attributes = parseAttributes(match[1]);
    if (match[1].trimEnd().endsWith('/')) continue;
    const close = text.indexOf('</programme>', opening.lastIndex);
    if (close < 0) throw new SourceError('invalid');
    const body = text.slice(opening.lastIndex, close);
    opening.lastIndex = close + '</programme>'.length;
    const channel = bySource.get(attributes.channel);
    if (!channel || channel.programmes.length >= LIMITS.programmesPerChannel) continue;
    const title = titleOf(body);
    const start = xmltvTime(attributes.start);
    const end = xmltvTime(attributes.stop);
    if (!title || start === null || end === null || start < 0 || end <= start) continue;
    channel.programmes.push({ title, start, end });
  }
}

function compareTitles(a, b) {
  return a < b ? -1 : a > b ? 1 : 0;
}

// Returns the JSON text of a snapshot, version 2 when playback is enabled.
export function buildSnapshot({ channels, playback, importedAt }) {
  const output = channels.map((channel) => {
    const programmes = [...channel.programmes]
      .sort((a, b) => a.start - b.start || a.end - b.end || compareTitles(a.title, b.title));
    const entry = { id: channel.id, name: channel.name, group: channel.group, programmes };
    if (playback && channel.hls) entry.hls = channel.hls;
    if (channel.logo) entry.logo = channel.logo;
    return entry;
  });
  const json = JSON.stringify({ version: playback ? 2 : 1, importedAt, channels: output });
  if (Buffer.byteLength(json, 'utf8') > LIMITS.snapshotBytes) throw new SourceError('limit');
  return json;
}
