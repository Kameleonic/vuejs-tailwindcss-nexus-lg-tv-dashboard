import { createHmac, randomBytes } from 'node:crypto';

const MAX_MANIFEST = 512 * 1024;
const MAX_MEDIA = 16 * 1024 * 1024;
const MAX_LINKS = 8192;
const MAX_PLAYLIST_LINKS = 2048;
const LINK_TTL_MS = 10 * 60 * 1000;
const MANIFEST_TYPE = 'application/vnd.apple.mpegurl';
const OPAQUE_ID = /^[a-f0-9]{32}$/;
const NUMBER = /^\d{1,12}(?:\.\d{1,6})?$/;
const INTEGER = /^\d{1,15}$/;
const BYTE_RANGE = /^\d{1,15}(?:@\d{1,15})?$/;

const SCALAR_TAGS = new Map([
  ['EXT-X-VERSION', INTEGER], ['EXT-X-TARGETDURATION', NUMBER],
  ['EXT-X-MEDIA-SEQUENCE', INTEGER], ['EXT-X-DISCONTINUITY-SEQUENCE', INTEGER],
  ['EXT-X-BYTERANGE', BYTE_RANGE], ['EXT-X-PLAYLIST-TYPE', /^(?:VOD|EVENT)$/],
]);
const FLAGS = new Set([
  'EXT-X-DISCONTINUITY', 'EXT-X-ENDLIST', 'EXT-X-INDEPENDENT-SEGMENTS', 'EXT-X-I-FRAMES-ONLY', 'EXT-X-GAP',
]);
const FORBIDDEN = new Set(['EXT-X-KEY', 'EXT-X-SESSION-KEY', 'EXT-X-DEFINE', 'EXT-X-CONTENT-STEERING']);
const VARIANT_FIELDS = [
  'BANDWIDTH', 'AVERAGE-BANDWIDTH', 'SCORE', 'CODECS', 'RESOLUTION', 'FRAME-RATE',
  'VIDEO-RANGE', 'AUDIO', 'VIDEO', 'SUBTITLES', 'CLOSED-CAPTIONS',
];
const RULES = new Map([
  ['EXT-X-STREAM-INF', [VARIANT_FIELDS, null]],
  ['EXT-X-I-FRAME-STREAM-INF', [VARIANT_FIELDS, 'manifest']],
  ['EXT-X-MEDIA', [['TYPE', 'GROUP-ID', 'NAME', 'LANGUAGE', 'DEFAULT', 'AUTOSELECT', 'FORCED', 'CHANNELS', 'INSTREAM-ID'], 'optional-manifest']],
  ['EXT-X-MAP', [['BYTERANGE'], 'media']],
  ['EXT-X-PART', [['DURATION', 'INDEPENDENT', 'BYTERANGE', 'GAP'], 'media']],
  ['EXT-X-PRELOAD-HINT', [['TYPE', 'BYTERANGE-START', 'BYTERANGE-LENGTH'], 'media']],
  ['EXT-X-RENDITION-REPORT', [['LAST-MSN', 'LAST-PART'], 'manifest']],
  ['EXT-X-SERVER-CONTROL', [['CAN-BLOCK-RELOAD', 'CAN-SKIP-UNTIL', 'HOLD-BACK', 'PART-HOLD-BACK'], null]],
  ['EXT-X-PART-INF', [['PART-TARGET'], null]],
  ['EXT-X-SKIP', [['SKIPPED-SEGMENTS'], null]],
  ['EXT-X-START', [['TIME-OFFSET', 'PRECISE'], null]],
]);

// reason is a fixed code for the gateway log. It never contains a URL.
function unavailable(reason = 'relay') {
  const error = new Error('IPTV media unavailable');
  error.reason = reason;
  return error;
}

function publicUpstreamUrl(value, base) {
  if (typeof value !== 'string' || !value || value.length > 4096 || /[\x00-\x20\x7f\\]/.test(value)) throw unavailable();
  const url = new URL(value, base);
  if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password) throw unavailable();
  url.hash = '';
  return url.href;
}

function attributes(raw) {
  const entries = new Map();
  const attribute = /([A-Z][A-Z0-9-]*)=(?:"([^"\r\n]*)"|([^,"\r\n]+))(,|$)/y;
  if (!raw) throw unavailable();
  while (attribute.lastIndex < raw.length) {
    const match = attribute.exec(raw);
    if (!match || entries.has(match[1]) || (match[4] && attribute.lastIndex === raw.length)) throw unavailable();
    entries.set(match[1], { value: match[2] ?? match[3], quoted: match[2] !== undefined });
  }
  return entries;
}

function safeAttribute(name, value, alias) {
  if (['AUDIO', 'VIDEO', 'SUBTITLES', 'CLOSED-CAPTIONS', 'GROUP-ID'].includes(name)) {
    return name === 'CLOSED-CAPTIONS' && value === 'NONE' ? 'NONE' : `"${alias(value)}"`;
  }
  if (name === 'NAME') return `"Track ${alias(value).slice(-8)}"`;
  if (name === 'LANGUAGE') return /^[a-z]{2,3}(?:-[a-z]{2}|-\d{3})?$/i.test(value) ? `"${value}"` : null;
  if (name === 'CHANNELS') return /^\d{1,2}$/.test(value) ? `"${value}"` : null;
  if (name === 'INSTREAM-ID') return /^(?:CC[1-4]|SERVICE\d{1,2})$/.test(value) ? `"${value}"` : null;
  if (name === 'TYPE') return /^(?:AUDIO|VIDEO|SUBTITLES|CLOSED-CAPTIONS|PART|MAP)$/.test(value) ? value : null;
  if (name === 'CODECS') {
    const codec = /^(?:avc[13]|hvc1|hev1|av01|vp0[89]|mp4a|ac-3|ec-3|ac-4|dvh1|dvhe|opus|flac|wvtt|stpp)(?:\.[a-z0-9]{1,12}){0,10}$/i;
    return value.split(',').every(part => codec.test(part)) ? `"${value}"` : null;
  }
  if (name === 'RESOLUTION') return /^\d{1,5}x\d{1,5}$/.test(value) ? value : null;
  if (name === 'VIDEO-RANGE') return /^(?:SDR|HDR|PQ|HLG)$/.test(value) ? value : null;
  if (name === 'BYTERANGE') return BYTE_RANGE.test(value) ? `"${value}"` : null;
  if (['DEFAULT', 'AUTOSELECT', 'FORCED', 'PRECISE', 'INDEPENDENT', 'GAP', 'CAN-BLOCK-RELOAD'].includes(name)) {
    return /^(?:YES|NO)$/.test(value) ? value : null;
  }
  if (name === 'TIME-OFFSET' && value.startsWith('-')) return NUMBER.test(value.slice(1)) ? value : null;
  return NUMBER.test(value) ? value : null;
}

function rewriteAttributes(raw, rule, link, alias) {
  const [fields, linkKind] = rule;
  const parsed = attributes(raw);
  if (['KEYFORMAT', 'KEYFORMATVERSIONS', 'METHOD', 'IV'].some(key => parsed.has(key))) throw unavailable();
  const fieldsOut = [];
  for (const name of fields) {
    if (!parsed.has(name)) continue;
    const value = safeAttribute(name, parsed.get(name).value, alias);
    if (value !== null) fieldsOut.push(`${name}=${value}`);
  }
  const uri = parsed.get('URI');
  if (uri) {
    if (!linkKind || !uri.quoted) throw unavailable();
    fieldsOut.push(`URI="${link(uri.value, linkKind === 'optional-manifest' ? 'manifest' : linkKind)}"`);
  } else if (linkKind && linkKind !== 'optional-manifest') {
    throw unavailable();
  }
  if (!fieldsOut.length) throw unavailable();
  return fieldsOut.join(',');
}

// Preserve standard HLS transport encryption for hls.js. Never handle DRM licence requests.
function identityKey(value, link) {
  if (value === 'METHOD=NONE') return '#EXT-X-KEY:METHOD=NONE';
  const fields = attributes(value);
  const uri = fields.get('URI');
  const iv = fields.get('IV')?.value;
  if (fields.get('METHOD')?.value !== 'AES-128' || !uri?.quoted ||
      (fields.get('KEYFORMAT')?.value ?? 'identity') !== 'identity' ||
      (fields.get('KEYFORMATVERSIONS')?.value ?? '1') !== '1' ||
      (iv !== undefined && !/^0x[0-9a-f]{1,32}$/i.test(iv))) throw unavailable();
  return '#EXT-X-KEY:METHOD=AES-128,URI="' + link(uri.value, 'identity') + '"' + (iv ? ',IV=' + iv : '');
}

function rewriteManifest(body, link, alias) {
  if (body.length > MAX_MANIFEST) throw unavailable();
  const lines = new TextDecoder('utf-8', { fatal: true }).decode(body).split(/\r?\n/);
  if (lines.shift()?.trim() !== '#EXTM3U' || lines.length > 8192) throw unavailable();
  const output = ['#EXTM3U'];
  let variant = false;
  let encrypted = false;
  for (const raw of lines) {
    const line = raw.trim();
    if (!line || /^#(?!EXT)/i.test(line)) continue;
    if (line.length > 8192 || /[\x00-\x1f\x7f]|\{\$/.test(line)) throw unavailable();
    if (line[0] !== '#') {
      output.push(link(line, variant ? 'manifest' : encrypted ? 'encrypted' : 'media'));
      variant = false;
      continue;
    }
    const colon = line.indexOf(':');
    const name = line.slice(1, colon < 0 ? undefined : colon);
    const value = colon < 0 ? '' : line.slice(colon + 1);
    if (name === 'EXT-X-KEY') {
      output.push(identityKey(value, link));
      encrypted = value !== 'METHOD=NONE';
      continue;
    }
    if (FORBIDDEN.has(name.toUpperCase()) || name === 'EXTM3U') throw unavailable();
    if (name === 'EXTINF') {
      const duration = value.split(',', 1)[0];
      if (!NUMBER.test(duration)) throw unavailable();
      output.push(`#EXTINF:${duration},`);
    } else if (FLAGS.has(name) && colon < 0) {
      output.push(`#${name}`);
    } else if (SCALAR_TAGS.has(name)) {
      if (!SCALAR_TAGS.get(name).test(value)) throw unavailable();
      output.push(`#${name}:${value}`);
    } else if (RULES.has(name)) {
      output.push(`#${name}:${rewriteAttributes(value, RULES.get(name), link, alias)}`);
      if (name === 'EXT-X-STREAM-INF') variant = true;
    }
  }
  if (variant || output.join('\n').length > MAX_MANIFEST) throw unavailable();
  return Buffer.from(output.join('\n') + '\n');
}

function isTransportStream(body) {
  if (!body.length || body.length % 188 !== 0) return false;
  for (let index = 0; index < body.length; index += 188) {
    const flags = body[index + 3];
    if (body[index] !== 0x47 || (flags & 0x30) === 0 || (flags & 0xc0) !== 0) return false;
  }
  return true;
}

function protectedMp4(body, start, end) {
  for (const type of ['pssh', 'sinf', 'tenc', 'senc', 'enca', 'encv']) {
    let position = body.indexOf(type, start + 4, 'latin1');
    while (position >= 0 && position + 4 <= end) {
      const size = body.readUInt32BE(position - 4);
      if ((size >= 8 && position - 4 + size <= end) || size === 0 || size === 1) return true;
      position = body.indexOf(type, position + 4, 'latin1');
    }
  }
  return false;
}

function isFragmentedMp4(body) {
  const allowed = /^(?:ftyp|styp|moov|moof|mdat|sidx|ssix|emsg|prft|free|skip|mfra|uuid|pdin)$/;
  let useful = false;
  let position = 0;
  while (body.length - position >= 8) {
    const type = body.toString('latin1', position + 4, position + 8);
    if (!allowed.test(type)) return false;
    let size = body.readUInt32BE(position);
    let headerSize = 8;
    if (size === 1) {
      headerSize = 16;
      if (position + headerSize > body.length || body.readUInt32BE(position + 8) !== 0) return false;
      size = body.readUInt32BE(position + 12);
    } else if (size === 0) size = body.length - position;
    if (size < headerSize || position + size > body.length) return false;
    if ((type === 'moov' || type === 'moof') && protectedMp4(body, position + headerSize, position + size)) return false;
    useful ||= type === 'moov' || type === 'moof' || type === 'mdat' || type === 'ftyp' || type === 'styp';
    position += size;
  }
  return useful && position === body.length;
}

function isAdts(body) {
  let offset = 0;
  let frames = 0;
  if (body.length >= 10 && body.toString('ascii', 0, 3) === 'ID3') {
    const encodedSize = body.subarray(6, 10);
    if (encodedSize.some(byte => byte > 0x7f)) return false;
    offset = 10 + encodedSize.reduce((size, byte) => size * 128 + byte, 0);
    if (body[5] & 0x10) offset += 10;
  }
  while (body.length - offset >= 7) {
    if (body[offset] !== 0xff || (body[offset + 1] & 0xf6) !== 0xf0) return false;
    const length = (body[offset + 3] & 3) * 2048 + body[offset + 4] * 8 + (body[offset + 5] >> 5);
    const header = (body[offset + 1] & 1) ? 7 : 9;
    if (length <= header || offset + length > body.length) return false;
    offset += length;
    frames++;
  }
  return frames > 0 && offset === body.length;
}

function mediaType(body) {
  if (isTransportStream(body)) return 'video/mp2t';
  if (isFragmentedMp4(body)) return 'video/mp4';
  if (isAdts(body)) return 'audio/aac';
  if (isWebVtt(body)) return 'text/vtt; charset=utf-8';
  throw unavailable(unrecognisedReason(body));
}

// WebVTT subtitle segments: optional UTF-8 byte-order mark, then "WEBVTT" followed by a space, tab or line break.
function isWebVtt(body) {
  const start = body.length >= 3 && body[0] === 0xef && body[1] === 0xbb && body[2] === 0xbf ? 3 : 0;
  if (body.length - start < 6 || body.toString('latin1', start, start + 6) !== 'WEBVTT') return false;
  const next = body[start + 6];
  return next === undefined || next === 0x20 || next === 0x09 || next === 0x0a || next === 0x0d;
}

// Names the first check a rejected segment failed. Fixed codes only, so nothing from the body is logged.
function unrecognisedReason(body) {
  if (body.length === 0) return 'empty';
  if (body[0] === 0x47) {
    if (body.length % 188 !== 0) return 'ts_length';
    for (let index = 0; index < body.length; index += 188) {
      if (body[index] !== 0x47) return 'ts_sync';
      if ((body[index + 3] & 0xc0) !== 0) return 'ts_scrambled';
      if ((body[index + 3] & 0x30) === 0) return 'ts_flags';
    }
    return 'ts_other';
  }
  if (body.length >= 3 && body.toString('ascii', 0, 3) === 'ID3') return 'id3_prefix';
  if (body.length >= 8 && /^(?:ftyp|styp|moov|moof)$/.test(body.toString('latin1', 4, 8))) return 'mp4_unparsed';
  return 'unknown_container';
}

function requestRange(value) {
  if (value === undefined) return undefined;
  if (typeof value !== 'string') throw unavailable();
  const match = /^bytes=(\d{0,15})-(\d{0,15})$/.exec(value);
  if (!match || (!match[1] && !match[2])) throw unavailable();
  const start = match[1] ? Number(match[1]) : null;
  const end = match[2] ? Number(match[2]) : null;
  if ((start === null && end < 1) || (start !== null && end !== null && end < start)) throw unavailable();
  return { header: value, start, end };
}

function responseRange(raw, range, length) {
  const match = typeof raw === 'string' && /^bytes (\d{1,15})-(\d{1,15})\/(\d{1,15}|\*)$/.exec(raw);
  if (!match || !range) throw unavailable();
  const start = Number(match[1]);
  const end = Number(match[2]);
  const total = match[3] === '*' ? null : Number(match[3]);
  if (end - start + 1 !== length || (total !== null && end >= total)) throw unavailable();
  if (range.start === null) {
    if (total === null || end !== total - 1 || start !== Math.max(0, total - range.end)) throw unavailable();
  } else if (range.start !== start || (range.end !== null && end > range.end)) throw unavailable();
  return `bytes ${start}-${end}/${total ?? '*'}`;
}

function createLinks() {
  const byId = new Map();
  const byUrl = new Map();
  function remove(entry) {
    byId.delete(entry.id);
    byUrl.delete(entry.key);
  }

  function touch(entry, now) {
    entry.expires = now + LINK_TTL_MS;
    byId.delete(entry.id);
    byId.set(entry.id, entry);
    byUrl.set(entry.key, entry);
  }

  function stage(base) {
    const pending = new Map();
    const now = Date.now();
    return {
      link(raw, kind) {
        const url = publicUpstreamUrl(raw, base);
        if (kind === 'identity' && (!base.startsWith('https:') || !url.startsWith('https:'))) throw unavailable();
        if (base.startsWith('https:') && url.startsWith('http:')) throw unavailable();
        const key = `${kind}:${url}`;
        if (pending.has(key)) return pending.get(key).id;
        if (pending.size >= MAX_PLAYLIST_LINKS) throw unavailable();
        const existing = byUrl.get(key);
        const entry = existing?.expires > now ? existing : { id: randomBytes(16).toString('hex'), key, url, kind };
        pending.set(key, entry);
        return entry.id;
      },
      commit() {
        for (const entry of byId.values()) {
          if (entry.expires > now) break;
          remove(entry);
        }
        for (const entry of pending.values()) touch(entry, now);
        while (byId.size > MAX_LINKS) remove(byId.values().next().value);
      },
    };
  }

  return {
    stage,
    get(id) {
      const entry = byId.get(id);
      if (!entry) return null;
      const now = Date.now();
      if (entry.expires <= now) {
        remove(entry);
        return null;
      }
      touch(entry, now);
      return entry;
    },
  };
}

export function createIptvRelay(fetchMedia) {
  const links = createLinks();
  const aliasKey = randomBytes(32);
  const alias = value => createHmac('sha256', aliasKey).update(value).digest('hex').slice(0, 24);

  async function relayMedia(url, kind, options) {
    try {
      const { range: rawRange, signal } = options;
      const range = requestRange(rawRange);
      if (kind === 'manifest' && range) throw unavailable();
      if ((kind === 'identity' || kind === 'encrypted') && range) throw unavailable();
      signal?.throwIfAborted();
      const response = await fetchMedia(url, { signal, range: range?.header });
      signal?.throwIfAborted();
      const { body, status } = response;
      if (!Buffer.isBuffer(body)) throw unavailable('no_body');
      if (body.length > MAX_MEDIA) throw unavailable('too_large');
      if (![200, 206].includes(status)) throw unavailable('upstream_' + status);
      const base = publicUpstreamUrl(response.url);
      if (kind === 'manifest') {
        if (status !== 200) throw unavailable();
        const pending = links.stage(base);
        const manifest = rewriteManifest(body, pending.link, alias);
        pending.commit();
        return { body: manifest, status, contentType: MANIFEST_TYPE };
      }
      if (kind === 'identity' || kind === 'encrypted') {
        if (status !== 200 || !body.length || body.length % 16 !== 0 ||
            (kind === 'identity' && body.length !== 16) ||
            /^(?:text\/|application\/(?:json|xml|javascript|x-mpegurl))/i.test(response.contentType)) throw unavailable();
        return { body, status, contentType: 'application/octet-stream' };
      }
      const contentType = mediaType(body);
      const contentRange = status === 206 ? responseRange(response.contentRange, range, body.length) : undefined;
      return { body, status, contentType, ...(contentRange ? { contentRange } : {}) };
    } catch (error) {
      throw unavailable(error?.reason ?? 'relay');
    }
  }

  return {
    async start(channelUrl, { signal } = {}) {
      let url;
      try { url = publicUpstreamUrl(channelUrl); } catch { throw unavailable(); }
      return relayMedia(url, 'manifest', { signal });
    },
    async read(id, options = {}) {
      const entry = typeof id === 'string' && OPAQUE_ID.test(id) ? links.get(id) : null;
      if (!entry) throw unavailable();
      return relayMedia(entry.url, entry.kind, options);
    },
  };
}
