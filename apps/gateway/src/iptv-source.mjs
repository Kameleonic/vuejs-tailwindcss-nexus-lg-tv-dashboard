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
  // Programmes kept for matched channels. Programmes for other channels are skipped and
  // count only towards the scan limit, so a large guide no longer fails a small playlist.
  programmes: 100_000,
  programmesScanned: 2_000_000,
  guideChannels: 100_000,
  programmesPerChannel: 1000,
  snapshotBytes: 32 * MiB,
});

// Bounds for the programme detail fields kept from XMLTV.
export const DETAIL_LIMITS = Object.freeze({ subTitle: 180, desc: 500, episode: 40, category: 60, categories: 4 });
// Programme and channel bodies larger than this are skipped, which bounds the per-element regex work.
const MAX_ELEMENT_BODY = 64 * 1024;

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
  if (clean.length > limit) {
    // Never split a surrogate pair at the cut.
    const cut = /[\uD800-\uDBFF]/.test(clean[limit - 1]) ? limit - 1 : limit;
    clean = clean.slice(0, cut).trim();
  }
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

// Element text as an XML reader gives it: entities decoded outside CDATA sections, CDATA kept verbatim.
function elementText(inner, limit) {
  const text = inner.split(/<!\[CDATA\[([\s\S]*?)\]\]>/)
    .map((part, index) => (index % 2 ? part : decodeEntities(part.replace(/<[^>]*>/g, '')))).join('');
  // Collapse whitespace first: descriptions often contain line breaks, which safeLabel would delete outright.
  return safeLabel(text.replace(/\s+/g, ' '), limit);
}

const TAG_BOUNDARY = /[\s/>]/;

// Yields { attributes, inner } for each complete <name> element in text, by indexOf only, so the
// work is linear in the text length. Matching is case-sensitive, as in XML and the importer.
export function* elementsNamed(text, name) {
  const open = `<${name}`;
  const close = `</${name}>`;
  let position = 0;
  while (true) {
    const start = text.indexOf(open, position);
    if (start < 0) return;
    const next = text[start + open.length];
    if (next === undefined) return;
    if (!TAG_BOUNDARY.test(next)) { position = start + open.length; continue; }
    const tagEnd = text.indexOf('>', start);
    if (tagEnd < 0) return;
    const tag = text.slice(start + open.length, tagEnd);
    if (tag.trimEnd().endsWith('/')) {
      position = tagEnd + 1;
      yield { attributes: tag.replace(/\/\s*$/, ''), inner: '' };
      continue;
    }
    const end = text.indexOf(close, tagEnd);
    if (end < 0) return;
    position = end + close.length;
    yield { attributes: tag, inner: text.slice(tagEnd + 1, end) };
  }
}

function firstElement(body, name, limit) {
  for (const { inner } of elementsNamed(body, name)) return elementText(inner, limit);
  return '';
}

function titleOf(body) {
  return firstElement(body, 'title', 180);
}

// Formats an XMLTV episode number. "onscreen" text is preferred; xmltv_ns is zero-based "season.episode.part".
export function episodeLabel(body) {
  const numbers = [...elementsNamed(body, 'episode-num')]
    .map(({ attributes, inner }) => ({ system: parseAttributes(attributes).system ?? '', text: elementText(inner, 60) }));
  const onscreen = numbers.find((item) => item.system === 'onscreen' && item.text);
  if (onscreen) return onscreen.text.slice(0, DETAIL_LIMITS.episode).trim();
  const ns = numbers.find((item) => item.system === 'xmltv_ns');
  if (!ns) return '';
  const [season, episode] = ns.text.replace(/\s+/g, '').split('.').map((part) => /^(\d{1,4})(?:\/\d{1,4})?$/.exec(part)?.[1]);
  const parts = [];
  if (season !== undefined) parts.push(`S${Number(season) + 1}`);
  if (episode !== undefined) parts.push(`E${Number(episode) + 1}`);
  return parts.join(' ');
}

// Returns the detail fields of one programme body, omitting empty ones.
export function programmeDetails(body) {
  const details = {};
  const subTitle = firstElement(body, 'sub-title', DETAIL_LIMITS.subTitle);
  if (subTitle) details.subTitle = subTitle;
  const desc = firstElement(body, 'desc', DETAIL_LIMITS.desc);
  if (desc) details.desc = desc;
  const episode = episodeLabel(body);
  if (episode) details.episode = episode;
  const categories = [];
  for (const { inner } of elementsNamed(body, 'category')) {
    const label = elementText(inner, DETAIL_LIMITS.category);
    if (label && !categories.includes(label)) categories.push(label);
    if (categories.length >= DETAIL_LIMITS.categories) break;
  }
  if (categories.length) details.categories = categories;
  return details;
}

// Lower-cased, punctuation-free channel name without resolution, quality or status tags,
// so "BBC One HD (1080p) [Geo-blocked]" and "BBC One" compare equal. "+1" is kept.
export function normaliseChannelName(name) {
  return String(name ?? '').toLowerCase()
    .replace(/\([^)]*\)|\[[^\]]*\]/g, ' ')
    // Explicit ASCII boundaries, so .NET (Unicode \b) and JavaScript treat "TéléHD" alike.
    .replace(/(?<![a-z0-9_])(?:hd|fhd|uhd|sd|4k|hevc)(?![a-z0-9_])/g, ' ')
    .replace(/&/g, ' and ')
    .replace(/[^\p{L}\p{N}+]+/gu, '');
}

// The iptv-org feed suffix ("Name.us@East") is dropped for the feed fallback.
export function feedBase(id) {
  return String(id).split('@')[0].toLowerCase();
}

// The iptv-org country code in "Name.us@SD" or "Name.us", or null for other ID styles.
export function countryOf(id) {
  return /\.([a-z]{2})(?:@|$)/i.exec(String(id ?? ''))?.[1]?.toLowerCase() ?? null;
}

function sameCountry(a, b) {
  const left = countryOf(a);
  const right = countryOf(b);
  return !left || !right || left === right;
}

// Reads the declared XMLTV <channel> elements: id and display names. A linear indexOf scan: an
// unclosed element is invalid instead of being rescanned to the end of the guide.
export function parseXmltvChannels(text) {
  const declared = [];
  let position = 0;
  while (true) {
    const open = text.indexOf('<channel', position);
    if (open < 0) break;
    const after = text[open + 8];
    if (after !== undefined && !/[\s/>]/.test(after)) { position = open + 8; continue; }
    const tagEnd = text.indexOf('>', open);
    if (tagEnd < 0) throw new SourceError('invalid');
    const tag = text.slice(open + 8, tagEnd);
    let body = '';
    if (tag.trimEnd().endsWith('/')) {
      position = tagEnd + 1;
    } else {
      const close = text.indexOf('</channel>', tagEnd);
      if (close < 0) throw new SourceError('invalid');
      body = text.slice(tagEnd + 1, close);
      position = close + '</channel>'.length;
    }
    if (declared.length >= LIMITS.guideChannels) throw new SourceError('limit');
    const id = parseAttributes(tag.replace(/\/\s*$/, '')).id;
    if (!id) continue;
    const names = body.length > MAX_ELEMENT_BODY ? [] : [...elementsNamed(body, 'display-name')]
      .map(({ inner }) => elementText(inner, 180)).filter(Boolean);
    declared.push({ id, names });
  }
  return declared;
}

// Yields { attributes, body } for each <programme>, by indexOf only. Every opening tag counts
// towards the scan limit, and an unclosed tag or element makes the guide invalid.
function* programmes(text) {
  let position = 0;
  let scanned = 0;
  while (true) {
    const start = text.indexOf('<programme', position);
    if (start < 0) return;
    const next = text[start + 10];
    if (next !== undefined && !TAG_BOUNDARY.test(next)) { position = start + 10; continue; }
    if (++scanned > LIMITS.programmesScanned) throw new SourceError('limit');
    const tagEnd = text.indexOf('>', start);
    if (tagEnd < 0) throw new SourceError('invalid');
    const tag = text.slice(start + 10, tagEnd);
    if (tag.trimEnd().endsWith('/')) {
      position = tagEnd + 1;
      yield { attributes: parseAttributes(tag), body: null };
      continue;
    }
    const close = text.indexOf('</programme>', tagEnd);
    if (close < 0) throw new SourceError('invalid');
    position = close + '</programme>'.length;
    yield { attributes: parseAttributes(tag), body: text.slice(tagEnd + 1, close) };
  }
}

// The channel attribute of every programme, so IDs used only by programmes count as known.
function programmeChannelIds(text) {
  const ids = new Set();
  for (const { attributes } of programmes(text)) if (attributes.channel) ids.add(attributes.channel);
  return ids;
}

function uniqueCandidate(ids) {
  if (!ids || ids.size === 0) return null;
  if (ids.size === 1) return [...ids][0];
  // Several feeds of one channel: use the feed-less ID if the guide has one. Candidates from
  // different channels (two stations both named "FOX") are ambiguous.
  const list = [...ids];
  if (new Set(list.map(feedBase)).size !== 1) return null;
  const plain = list.filter((id) => !id.includes('@'));
  return plain.length === 1 ? plain[0] : null;
}

function addTo(map, key, value) {
  if (!key) return;
  let set = map.get(key);
  if (!set) map.set(key, set = new Set());
  set.add(value);
}

// Maps each XMLTV channel ID to the playlist channels it feeds, and counts how channels matched.
// Order: exact tvg-id; case-insensitive tvg-id; tvg-id without its feed suffix; channel name against
// display names. A fallback is used only when it names exactly one guide channel, and a name match
// never crosses iptv-org country codes. Feed and name matches set channel.guideMatch and
// channel.guideName, because their listings can differ from the channel's own (another feed's times).
export function matchGuideChannels(channels, declared, programmeIds = new Set()) {
  const targets = new Map();
  const counts = { exact: 0, caseless: 0, feed: 0, name: 0, none: 0 };
  const declaredIds = new Set(declared.map((item) => item.id));
  // A tvg-id with its own programmes keeps them even when the guide does not declare it.
  const knownIds = new Set([...declaredIds, ...programmeIds]);
  const displayName = new Map(declared.map((item) => [item.id, item.names[0] ?? '']));
  const byLower = new Map();
  const byBase = new Map();
  const byName = new Map();
  for (const { id, names } of declared) {
    addTo(byLower, id.toLowerCase(), id);
    addTo(byBase, feedBase(id), id);
    for (const name of names) addTo(byName, normaliseChannelName(name), id);
  }
  const link = (xmltvId, channel) => {
    let list = targets.get(xmltvId);
    if (!list) targets.set(xmltvId, list = []);
    list.push(channel);
  };
  const resolve = (channel) => {
    const source = channel.sourceId;
    if (source && (knownIds.has(source) || declaredIds.size === 0)) return [source, 'exact'];
    const caseless = source ? uniqueCandidate(byLower.get(source.toLowerCase())) : null;
    if (caseless) return [caseless, 'caseless'];
    const feed = source ? uniqueCandidate(byBase.get(feedBase(source))) : null;
    if (feed) return [feed, 'feed'];
    const sameNamed = [...(byName.get(normaliseChannelName(channel.name)) ?? [])].filter((id) => sameCountry(source, id));
    const named = uniqueCandidate(new Set(sameNamed));
    if (named) return [named, 'name'];
    // An undeclared tvg-id may still carry programmes, so it keeps the exact lookup.
    return [source || null, 'none'];
  };
  for (const channel of channels) {
    const [xmltvId, method] = resolve(channel);
    channel.guideMethod = method;
    if (xmltvId) link(xmltvId, channel);
    if (method === 'feed' || method === 'name') {
      channel.guideMatch = method;
      channel.guideName = displayName.get(xmltvId) || '';
    }
    counts[method]++;
  }
  return { targets, counts };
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

// Adds programmes to the matching channels and returns the match counts.
// Unknown channel IDs and invalid times are skipped. Several playlist channels can share one guide channel.
export function parseXmltvProgrammes(bytes, channels) {
  const counts = { exact: 0, caseless: 0, feed: 0, name: 0, none: channels.length };
  if (channels.length === 0) return counts;
  let text;
  try {
    text = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  } catch {
    throw new SourceError('invalid');
  }
  if (/<!DOCTYPE|<!ENTITY/i.test(text)) throw new SourceError('invalid');
  const matched = matchGuideChannels(channels, parseXmltvChannels(text), programmeChannelIds(text));
  const { targets } = matched;
  if (targets.size === 0) return matched.counts;
  let kept = 0;
  for (const { attributes, body } of programmes(text)) {
    if (body === null || body.length > MAX_ELEMENT_BODY) continue;
    const receivers = targets.get(attributes.channel)?.filter((channel) => channel.programmes.length < LIMITS.programmesPerChannel);
    if (!receivers?.length) continue;
    const title = titleOf(body);
    const start = xmltvTime(attributes.start);
    const end = xmltvTime(attributes.stop);
    if (!title || start === null || end === null || start < 0 || end <= start) continue;
    const programme = { title, start, end, ...programmeDetails(body) };
    for (const channel of receivers) {
      if (++kept > LIMITS.programmes) throw new SourceError('limit');
      channel.programmes.push(programme);
    }
  }
  return matched.counts;
}

// Public iptv-org style IDs only (Name.cc or Name.cc@Feed). Anything with a colon or slash is dropped, so a
// URL never reaches the IDs file. The IDs are provider-chosen strings; they are not screened for secrets.
const TVG_ID_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._+-]{0,63}(?:@[A-Za-z0-9._+-]{1,32})?$/;

// Lists the playlist's tvg-ids and how each one matched a guide, for the offline guide builder.
// Contains no names, logos, groups or addresses. Call after parseXmltvProgrammes, which sets guideMethod.
export function channelIdsFile({ channels, guided, generatedAt }) {
  const methods = new Map();
  for (const channel of channels) {
    const tvgId = channel.sourceId;
    if (!tvgId || !TVG_ID_PATTERN.test(tvgId) || methods.has(tvgId)) continue;
    if (methods.size >= LIMITS.channels) break;
    methods.set(tvgId, channel.guideMethod ?? 'none');
  }
  return JSON.stringify({
    version: 1,
    generatedAt,
    guided: Boolean(guided),
    channels: [...methods].map(([tvgId, method]) => ({ tvgId, method })),
  });
}

function compareTitles(a, b) {
  return a < b ? -1 : a > b ? 1 : 0;
}

function withoutDescription({ desc, ...programme }) {
  return programme;
}

// Applies guide sources in priority order (inflated XMLTV, earliest first). A channel takes the
// listings of the first source that gives it an exact or caseless match. Feed and name matches
// are used only when no source has an exact one. Each channel gets one source's listings, never a mix.
// Sets channel.guideMethod, guideMatch, guideName and programmes, and returns the counts.
// Each source is { bytes, optional }. An optional source that fails to parse is skipped; a required one still fails.
export function mergeGuides(channels, guideSources) {
  const accepted = new Array(channels.length).fill(null);
  const approximate = new Array(channels.length).fill(null);
  for (const { bytes, optional } of guideSources) {
    const trial = channels.map((channel) => ({ ...channel, programmes: [], guideMatch: undefined, guideName: undefined }));
    try {
      parseXmltvProgrammes(bytes, trial);
    } catch (error) {
      if (optional && error instanceof SourceError) continue;
      throw error;
    }
    // A match with no programmes still counts as a match, but a later source with programmes replaces it.
    const better = (current, shell) => !current || (current.programmes.length === 0 && shell.programmes.length > 0);
    trial.forEach((shell, index) => {
      const choice = { method: shell.guideMethod, programmes: shell.programmes, guideMatch: shell.guideMatch, guideName: shell.guideName };
      if (shell.guideMethod === 'exact' || shell.guideMethod === 'caseless') {
        if (better(accepted[index], shell)) accepted[index] = choice;
      } else if (shell.guideMethod === 'feed' || shell.guideMethod === 'name') {
        if (better(approximate[index], shell)) approximate[index] = choice;
      }
    });
  }
  const counts = { exact: 0, caseless: 0, feed: 0, name: 0, none: 0 };
  channels.forEach((channel, index) => {
    // Listings beat empty matches: an exact match with no programmes never hides a feed or name match that has some.
    const withListings = (candidate) => (candidate && candidate.programmes.length > 0 ? candidate : null);
    const choice = withListings(accepted[index]) ?? withListings(approximate[index]) ?? accepted[index] ?? approximate[index];
    channel.programmes = choice ? choice.programmes : [];
    channel.guideMatch = choice?.guideMatch;
    channel.guideName = choice?.guideName;
    channel.guideMethod = choice ? choice.method : 'none';
    counts[channel.guideMethod]++;
  });
  return counts;
}

// Returns the JSON text of a snapshot, version 2 when playback is enabled.
// If descriptions push it over the size limit, it is rebuilt without them before giving up.
export function buildSnapshot({ channels, playback, importedAt, maxBytes = LIMITS.snapshotBytes }) {
  const serialise = (keepDescriptions) => {
    const output = channels.map((channel) => {
      const programmes = [...channel.programmes]
        .sort((a, b) => a.start - b.start || a.end - b.end || compareTitles(a.title, b.title))
        .map((programme) => (keepDescriptions ? programme : withoutDescription(programme)));
      const entry = { id: channel.id, name: channel.name, group: channel.group, programmes };
      if (playback && channel.hls) entry.hls = channel.hls;
      if (channel.logo) entry.logo = channel.logo;
      if (channel.guideMatch && programmes.length) {
        entry.guideMatch = channel.guideMatch;
        if (channel.guideName) entry.guideName = channel.guideName;
      }
      return entry;
    });
    return JSON.stringify({ version: playback ? 2 : 1, importedAt, channels: output });
  };
  for (const keepDescriptions of [true, false]) {
    const json = serialise(keepDescriptions);
    if (Buffer.byteLength(json, 'utf8') <= maxBytes) return json;
  }
  throw new SourceError('limit');
}
