import dns from 'node:dns/promises';
import http from 'node:http';
import https from 'node:https';
import net from 'node:net';

const MAX_BODY_BYTES = 12 * 1024 * 1024;
const MAX_BODY_CEILING = 32 * 1024 * 1024;
const MAX_TIMEOUT_CEILING = 120_000;
const MAX_REDIRECTS = 4;
const TIMEOUT_MS = 12_000;
const GENERIC_ERROR = 'Media fetch failed.';

// The message stays generic. The reason is a fixed code for logs (timeout, too_large, redirect, network, aborted, other).
function mediaError(reason) {
  const error = new Error(GENERIC_ERROR);
  error.reason = reason;
  return error;
}

export function isPublicIPv4(address) {
  if (!net.isIPv4(address)) return false;
  const [a, b, c] = address.split('.').map(Number);
  if (a === 0 || a === 10 || a === 127 || a >= 224) return false;
  if (a === 100 && b >= 64 && b <= 127) return false;
  if (a === 169 && b === 254) return false;
  if (a === 172 && b >= 16 && b <= 31) return false;
  if (a === 192 && b === 168) return false;
  if (a === 192 && b === 0 && c === 0) return false;
  if (a === 192 && b === 0 && c === 2) return false;
  if (a === 192 && b === 88 && c === 99) return false;
  if (a === 198 && (b === 18 || b === 19)) return false;
  if (a === 198 && b === 51 && c === 100) return false;
  if (a === 203 && b === 0 && c === 113) return false;
  return true;
}

// Accepts bounded (bytes=N-M), open-ended (bytes=N-) and suffix (bytes=-N) single ranges.
// Multi-range requests, leading zeros and a zero-length suffix are refused.
function parseRange(range) {
  if (range === undefined) return undefined;
  const match = typeof range === 'string'
    ? /^bytes=(?:(0|[1-9]\d*)-(0|[1-9]\d*)?|-([1-9]\d*))$/.exec(range)
    : null;
  if (!match) throw new Error(GENERIC_ERROR);
  if (match[3] !== undefined) {
    const suffix = Number(match[3]);
    if (!Number.isSafeInteger(suffix)) throw new Error(GENERIC_ERROR);
    return `bytes=-${suffix}`;
  }
  const start = Number(match[1]);
  if (!Number.isSafeInteger(start)) throw new Error(GENERIC_ERROR);
  if (match[2] === undefined) return `bytes=${start}-`;
  const end = Number(match[2]);
  if (!Number.isSafeInteger(end) || end < start) throw new Error(GENERIC_ERROR);
  return `bytes=${start}-${end}`;
}

function validateUrl(raw, base) {
  let url;
  try { url = base ? new URL(raw, base) : new URL(raw); } catch { throw new Error(GENERIC_ERROR); }
  if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password || url.hash) throw new Error(GENERIC_ERROR);
  const port = url.port ? Number(url.port) : (url.protocol === 'https:' ? 443 : 80);
  if (port !== (url.protocol === 'https:' ? 443 : 80)) throw new Error(GENERIC_ERROR);
  return url;
}

async function resolvePublicIPv4(hostname) {
  if (net.isIPv4(hostname)) {
    if (!isPublicIPv4(hostname)) throw new Error(GENERIC_ERROR);
    return hostname;
  }
  if (net.isIP(hostname) || hostname.endsWith('.localhost') || hostname.endsWith('.local')) throw new Error(GENERIC_ERROR);
  let records;
  try { records = await dns.lookup(hostname, { all: true, family: 4, verbatim: true }); } catch { throw new Error(GENERIC_ERROR); }
  if (!records.length || records.some((item) => item.family !== 4 || !isPublicIPv4(item.address))) throw new Error(GENERIC_ERROR);
  return records[0].address;
}

function requestPinned(url, address, range, signal, maxBytes) {
  return new Promise((resolve, reject) => {
    const client = url.protocol === 'https:' ? https : http;
    const headers = { Accept: '*/*', 'User-Agent': 'NexusTV/1.0 (HLS player)' };
    if (range) headers.Range = range;
    const lookup = (_hostname, options, callback) => options?.all
      ? callback(null, [{ address, family: 4 }])
      : callback(null, address, 4);
    let request;
    let settled = false;
    const finish = (callback, value) => {
      if (settled) return;
      settled = true;
      signal.removeEventListener('abort', abort);
      callback(value);
    };
    const fail = (reason) => { request?.destroy(); finish(reject, mediaError(typeof reason === 'string' ? reason : 'network')); };
    const abort = () => fail('aborted');
    try {
      if (signal.aborted) return fail();
      request = client.request(url, { method: 'GET', headers, agent: false, lookup,
        ...(url.protocol === 'https:' && !net.isIP(url.hostname) ? { servername: url.hostname } : {}) }, (response) => {
        const status = response.statusCode ?? 0;
        const location = response.headers.location;
        if ([301, 302, 303, 307, 308].includes(status) && typeof location === 'string') {
          response.destroy();
          return finish(resolve, { status, redirect: location });
        }
        const length = Number(response.headers['content-length']);
        if (Number.isFinite(length) && length > maxBytes) return fail('too_large');
        readResponseBody(response, request, signal, (value) => finish(resolve, { status, redirect: null, ...value } ), fail, maxBytes);
      });
      signal.addEventListener('abort', abort, { once: true });
      request.on('error', fail);
      request.end();
    } catch { fail(); }
  });
}

function readResponseBody(response, request, signal, done, fail, maxBytes) {
  const chunks = [];
  let total = 0;
  response.on('data', (chunk) => {
    total += chunk.length;
    if (total > maxBytes) { response.destroy(); request.destroy(); fail('too_large'); return; }
    chunks.push(chunk);
  });
  response.on('aborted', fail);
  response.on('error', fail);
  response.on('end', () => {
    if (signal.aborted) return fail('aborted');
    const rawType = response.headers['content-type'];
    const contentType = typeof rawType === 'string' && rawType.length <= 256 ? rawType.trim() : 'application/octet-stream';
    const rawRange = response.headers['content-range'];
    const contentRange = typeof rawRange === 'string' && rawRange.length <= 128 && /^bytes \d+-\d+\/(?:\d+|\*)$/i.test(rawRange) ? rawRange : undefined;
    done({ body: Buffer.concat(chunks, total), contentType, ...(contentRange ? { contentRange } : {}) });
  });
}

export async function fetchPublicMedia(rawUrl, { signal, range, maxBytes = MAX_BODY_BYTES, timeoutMs = TIMEOUT_MS } = {}) {
  if (!Number.isSafeInteger(maxBytes) || maxBytes < 1 || maxBytes > MAX_BODY_CEILING) throw new Error(GENERIC_ERROR);
  if (!Number.isSafeInteger(timeoutMs) || timeoutMs < 1 || timeoutMs > MAX_TIMEOUT_CEILING) throw new Error(GENERIC_ERROR);
  const safeRange = parseRange(range);
  if (signal !== undefined && (!signal || typeof signal.addEventListener !== 'function' || typeof signal.removeEventListener !== 'function')) throw new Error(GENERIC_ERROR);
  if (signal?.aborted) throw new Error(GENERIC_ERROR);
  const controller = new AbortController();
  const abortExternal = () => controller.abort();
  if (signal?.aborted) controller.abort();
  else signal?.addEventListener('abort', abortExternal, { once: true });
  let rejectTimeout;
  const stopped = new Promise((_, reject) => { rejectTimeout = reject; });
  const abortInternal = () => rejectTimeout(new Error(GENERIC_ERROR));
  controller.signal.addEventListener('abort', abortInternal, { once: true });
  let timedOut = false;
  const timer = setTimeout(() => { timedOut = true; controller.abort(); }, timeoutMs);
  try {
    let url = validateUrl(rawUrl);
    for (let redirects = 0; ; redirects++) {
      const address = await Promise.race([resolvePublicIPv4(url.hostname), stopped]);
      if (controller.signal.aborted) throw new Error(GENERIC_ERROR);
      const result = await requestPinned(url, address, safeRange, controller.signal, maxBytes);
      if (!result.redirect) return { url: url.toString(), body: result.body, status: result.status, contentType: result.contentType, ...(result.contentRange ? { contentRange: result.contentRange } : {}) };
      if (redirects >= MAX_REDIRECTS) throw mediaError('redirect');
      const next = validateUrl(result.redirect, url);
      if (url.protocol === 'https:' && next.protocol !== 'https:') throw new Error(GENERIC_ERROR);
      url = next;
    }
  } catch (error) {
    throw mediaError(timedOut ? 'timeout' : error?.reason ?? 'other');
  } finally {
    clearTimeout(timer);
    controller.signal.removeEventListener('abort', abortInternal);
    signal?.removeEventListener('abort', abortExternal);
  }
}

export const __testing = Object.freeze({ parseRange, validateUrl, isPublicIPv4 });
