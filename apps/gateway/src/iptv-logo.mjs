import { sendError } from './http-response.mjs';

// Channel logo proxy. The provider's logo URL is fetched on the gateway under the public-address
// policy, the bytes are sniffed against an image allowlist, and the result is cached in memory.
// The browser never contacts a provider host and no token is placed in the URL.

const MAX_LOGO_BYTES = 512 * 1024;
const TIMEOUT_MS = 10_000;
const CACHE_TTL_MS = 6 * 60 * 60 * 1000;
const CACHE_LIMIT = 256;
const MAX_ACTIVE = 4;

function sniffImage(body) {
  if (body.length >= 8 && body[0] === 0x89 && body[1] === 0x50 && body[2] === 0x4e && body[3] === 0x47) return 'image/png';
  if (body.length >= 3 && body[0] === 0xff && body[1] === 0xd8 && body[2] === 0xff) return 'image/jpeg';
  if (body.length >= 6 && body.toString('latin1', 0, 4) === 'GIF8' && (body[4] === 0x37 || body[4] === 0x39) && body[5] === 0x61) return 'image/gif';
  if (body.length >= 12 && body.toString('latin1', 0, 4) === 'RIFF' && body.toString('latin1', 8, 12) === 'WEBP') return 'image/webp';
  return null;
}

export function createLogoHandler({ iptv, fetchImpl, now = () => Date.now() }) {
  const cache = new Map();
  let active = 0;

  function remember(key, value) {
    if (cache.has(key)) cache.delete(key);
    cache.set(key, value);
    while (cache.size > CACHE_LIMIT) cache.delete(cache.keys().next().value);
  }

  return async function handleLogo(match, req, res, headers) {
    const id = match[1];
    if (active >= MAX_ACTIVE) return sendError(res, 429, 'busy', 'Too many logo requests.', headers);
    const revision = await iptv.revision();
    const key = `${revision ?? ''}:${id}`;
    const hit = cache.get(key);
    if (hit && hit.expires > now()) {
      return sendImage(res, hit, headers);
    }
    const source = await iptv.logoSource(id);
    if (!source) return sendError(res, 404, 'unavailable', 'No logo for this channel.', headers);
    active++;
    try {
      const result = await fetchImpl(source, { maxBytes: MAX_LOGO_BYTES, timeoutMs: TIMEOUT_MS });
      const type = result.status === 200 && Buffer.isBuffer(result.body) ? sniffImage(result.body) : null;
      if (!type) return sendError(res, 404, 'unavailable', 'Logo unavailable.', headers);
      const entry = { body: result.body, type, expires: now() + CACHE_TTL_MS };
      remember(key, entry);
      return sendImage(res, entry, headers);
    } catch {
      return sendError(res, 404, 'unavailable', 'Logo unavailable.', headers);
    } finally {
      active--;
    }
  };
}

function sendImage(res, entry, headers) {
  res.writeHead(200, {
    ...headers,
    'Cache-Control': 'private, max-age=21600',
    'X-Content-Type-Options': 'nosniff',
    'Content-Type': entry.type,
    'Content-Length': entry.body.length,
  });
  res.end(entry.body);
}
