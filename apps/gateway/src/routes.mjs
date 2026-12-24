import { buildStatusPayload, probeSunshine } from './adapters.mjs';
import { isLoopbackRequest } from './auth.mjs';
import { readAllowedHosts, readCorsConfig } from './config.mjs';
import { evaluateCors, isAllowedHost } from './cors.mjs';
import { HISTORY_RANGES } from './event-history.mjs';
import { sendError, sendJson, sendNoContent } from './http-response.mjs';
import { HEALTH_BODY } from './mock-status.mjs';
import { normalizeWeatherTown } from './weather.mjs';
import { createIptvRelay } from './iptv-relay.mjs';
import { fetchPublicMedia } from './iptv-fetch.mjs';
import { createLogoHandler } from './iptv-logo.mjs';
import { refreshProvider } from './iptv-refresh.mjs';
import { isProviderId } from './iptv-store.mjs';

const PLACEHOLDER_BASE = 'http://127.0.0.1';
const MAX_JSON_BODY_BYTES = 8192;
const IPTV_MEDIA = /^\/api\/v1\/iptv\/media\/(?:([a-f0-9]{16,64})\.m3u8|([a-f0-9]{32}))$/i;
const IPTV_LOGO = /^\/api\/v1\/iptv\/logo\/([a-f0-9]{32})$/i;
const IPTV_SCHEDULE = /^\/api\/v1\/iptv\/schedule\/([a-f0-9]{16,64})$/i;
const IPTV_PROVIDERS = /^\/api\/v1\/iptv\/providers(?:\/([a-f0-9]{8})(?:\/(refresh))?)?$/i;

// Logs each kind of media failure once when it first appears, then a count of repeats per interval,
// so an outage cannot flood the log. Keys are fixed strings: no URL, token or channel ID.
export function createMediaFailureLog({ intervalMs = 10_000, log = console.warn } = {}) {
  const repeats = new Map();
  let timer = null;
  function flush() {
    timer = null;
    for (const [key, count] of repeats) {
      if (count > 0) log(`Nexus IPTV media ${key}: ${count} more in the last ${intervalMs / 1000}s.`);
    }
    repeats.clear();
  }
  return function record(key) {
    if (!repeats.has(key)) {
      log(`Nexus IPTV media ${key}.`);
      repeats.set(key, 0);
    } else {
      repeats.set(key, repeats.get(key) + 1);
    }
    if (!timer) {
      timer = setTimeout(flush, intervalMs);
      timer.unref?.();
    }
  };
}

// fetchMedia, maxActive and logFailure are injectable for tests. Busy answers 503 with Retry-After,
// because players such as hls.js retry 5xx but treat 4xx as final.
export function createMediaHandler(iptv, { fetchMedia = fetchPublicMedia, maxActive = 8, logFailure = createMediaFailureLog() } = {}) {
  let relay = createIptvRelay(fetchMedia);
  let revision;
  let active = 0;
  return async function handleMedia(match, req, res, headers) {
    if (active >= maxActive) {
      logFailure(`busy (${maxActive} requests in flight), returning 503`);
      return sendError(res, 503, 'busy', 'Too many media requests.', { ...headers, 'Retry-After': '1' });
    }
    active++;
    const controller = new AbortController();
    res.once('close', () => controller.abort());
    const { signal } = controller;
    try {
      const current = await iptv.revision();
      if (current !== revision) {
        relay = createIptvRelay(fetchMedia);
        revision = current;
      }
      const url = match[1] && await iptv.source(match[1]);
      if (match[1] && !url) return sendError(res, 404, 'unavailable', 'No HLS source for this channel.', headers);
      const media = url ? await relay.start(url, { signal })
        : await relay.read(match[2], { signal, range: req.headers.range });
      if (signal.aborted) return;
      res.writeHead(media.status, {
        ...headers, 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff',
        'Content-Type': media.contentType, 'Content-Length': media.body.length,
        ...(media.contentRange ? { 'Content-Range': media.contentRange } : {}),
      });
      res.end(media.body);
    } catch (error) {
      if (!signal.aborted) {
        logFailure(`request failed (${match[1] ? 'playlist' : 'segment'}, ${error?.reason ?? 'unknown'}), returning 502`);
        sendError(res, 502, 'iptv_media_failed', 'Stream unavailable or unsupported.', headers);
      }
    } finally {
      active--;
    }
  };
}
const LIBRARY_STREAM_PATTERN = /^\/api\/v1\/library\/items\/([a-zA-Z0-9_-]+)\/stream$/;
/** The random id a screen gives its own live view, or '' when absent or malformed. */
function readViewer(req, name) {
  const value = new URL(req.url, PLACEHOLDER_BASE).searchParams.get(name) ?? '';
  return /^[a-z0-9]{1,32}$/i.test(value) ? value : '';
}

const DOORBELL_FEED_PATTERN = /^\/api\/v1\/doorbell\/feed\/([a-zA-Z0-9_-]+)$/;
const PAIR_DEVICE_PATTERN = /^\/api\/v1\/pair\/devices\/([a-zA-Z0-9_-]+)$/;
const GAMING_ART_PATTERN = /^\/api\/v1\/gaming\/art\/([a-z0-9][a-z0-9-]{0,47})$/;

const ROUTE_METHODS = new Map([
  ['/health', ['GET', 'OPTIONS']],
  ['/api/v1/status', ['GET', 'OPTIONS']],
  ['/api/v1/mission', ['GET', 'OPTIONS']],
  ['/api/v1/iptv', ['GET', 'OPTIONS']],
  ['/api/v1/weather', ['GET', 'OPTIONS']],
  ['/api/v1/devices', ['GET', 'OPTIONS']],
  ['/api/v1/handoff/status', ['GET', 'OPTIONS']],
  ['/api/v1/gaming/catalog', ['GET', 'OPTIONS']],
  ['/api/v1/gaming/launch', ['POST', 'OPTIONS']],
  ['/api/v1/library', ['GET', 'OPTIONS']],
  ['/api/v1/doorbell/status', ['GET', 'OPTIONS']],
  ['/api/v1/doorbell/events', ['GET', 'OPTIONS']],
  ['/api/v1/doorbell/history', ['GET', 'OPTIONS']],
  ['/api/v1/doorbell/stream/start', ['POST', 'OPTIONS']],
  ['/api/v1/doorbell/stream/stop', ['POST', 'OPTIONS']],
  ['/api/v1/doorbell/mock/ring', ['POST', 'OPTIONS']],
  ['/api/v1/pair/start', ['POST', 'OPTIONS']],
  ['/api/v1/pair/claim', ['POST', 'OPTIONS']],
  ['/api/v1/pair/status', ['GET', 'OPTIONS']],
  ['/api/v1/pair/devices', ['GET', 'OPTIONS']],
]);

/**
 * Returns the URL path of a request target, or null if the target is malformed.
 * @param {string | undefined} target
 * @returns {string | null}
 */
function readPathname(target) {
  try {
    return new URL(target ?? '/', PLACEHOLDER_BASE).pathname;
  } catch {
    return null;
  }
}

/**
 * Reads a bounded JSON request body. Returns {} on empty body, or null on parse/size failure.
 * @param {import('node:http').IncomingMessage} req
 */
async function readJsonBody(req) {
  let total = 0;
  const chunks = [];
  for await (const chunk of req) {
    total += chunk.length;
    if (total > MAX_JSON_BODY_BYTES) return null;
    chunks.push(chunk);
  }
  if (total === 0) return {};
  try {
    const parsed = JSON.parse(Buffer.concat(chunks).toString('utf8'));
    return parsed && typeof parsed === 'object' ? parsed : null;
  } catch {
    return null;
  }
}

/**
 * Creates a request handler bound to runtime env, auth, fetch implementation, library, and doorbell controller.
 * @param {{
 *   env?: Record<string, string | undefined>,
 *   fetchImpl?: typeof fetch,
 *   adapterTimeoutMs?: number,
 *   doorbell: ReturnType<import('./doorbell.mjs').createDoorbellController>,
 *   library: ReturnType<import('./library.mjs').createMediaLibrary>,
 *   auth: ReturnType<import('./auth.mjs').createPairingAuth>,
 *   weather?: ReturnType<import('./weather.mjs').createWeatherService>,
 *   missionMetrics?: ReturnType<import('./mission-metrics.mjs').createMissionMetrics>,
 *   iptv?: ReturnType<import('./iptv.mjs').createIptvService>,
 *   gaming?: ReturnType<import('./gaming.mjs').createGamingService>,
 *   isLoopbackCheck?: (req: import('node:http').IncomingMessage) => boolean
 * }} context
 */
export function createRequestHandler(context) {
  const {
    env = process.env,
    fetchImpl = globalThis.fetch,
    adapterTimeoutMs,
    doorbell,
    library,
    auth,
    weather,
    devices,
    missionMetrics,
    iptv,
    gaming = null,
    iptvStore = null,
    logoFetchImpl = fetchPublicMedia,
    isLoopbackCheck = isLoopbackRequest,
  } = context;
  const corsConfig = readCorsConfig(env);
  const allowedHosts = readAllowedHosts(env);
  const handleMedia = createMediaHandler(iptv);
  const handleLogo = createLogoHandler({ iptv, fetchImpl: logoFetchImpl });

  // Local UI gate: a paired token when LAN auth is on; otherwise loopback plus the local UI header.
  // Browsers cannot send that custom header cross-site without a preflight, so this blocks CSRF.
  const localUiAllowed = (req) => auth.lanAuthRequired || (isLoopbackCheck(req) && req.headers['x-nexus-playback'] === '1');

  async function handleProviders(match, req, res, headers) {
    if (!iptvStore) return sendError(res, 503, 'providers_unavailable', 'Provider storage is not configured.', headers);
    const [, id, action] = match;
    try {
      if (!id) {
        if (req.method === 'GET') return sendJson(res, 200, { providers: await iptvStore.list() }, headers);
        const body = await readJsonBody(req);
        if (body === null) return sendError(res, 400, 'bad_request', 'Request body must be valid JSON.', headers);
        return sendJson(res, 201, await iptvStore.create(body), headers);
      }
      if (!isProviderId(id)) return sendError(res, 404, 'not_found', 'Provider not found.', headers);
      if (action === 'refresh') {
        const result = await refreshProvider({ store: iptvStore, id });
        if (result.missing) return sendError(res, 404, 'not_found', 'Provider not found.', headers);
        return sendJson(res, 200, { id, ok: result.ok, error: result.error ?? null, channels: result.channels ?? null }, headers);
      }
      if (req.method === 'DELETE') {
        if (!(await iptvStore.remove(id))) return sendError(res, 404, 'not_found', 'Provider not found.', headers);
        return sendJson(res, 200, { removed: true, id }, headers);
      }
      const body = await readJsonBody(req);
      if (body === null) return sendError(res, 400, 'bad_request', 'Request body must be valid JSON.', headers);
      const updated = await iptvStore.update(id, body);
      if (!updated) return sendError(res, 404, 'not_found', 'Provider not found.', headers);
      return sendJson(res, 200, updated, headers);
    } catch (error) {
      if (error?.status && error?.code) return sendError(res, error.status, error.code, error.message, headers);
      return sendError(res, 500, 'providers_failed', 'The provider request could not be completed.', headers);
    }
  }

  /**
   * @param {import('node:http').IncomingMessage} req
   * @param {import('node:http').ServerResponse} res
   */
  return async function handleRequest(req, res) {
    if (!isAllowedHost(req.headers?.host, allowedHosts)) {
      sendError(res, 403, 'host_not_allowed', 'Unknown host name. Use an IP address or add the name to NEXUS_ALLOWED_HOSTS.');
      return;
    }
    const origin = typeof req.headers?.origin === 'string' ? req.headers.origin : undefined;
    const cors = evaluateCors(origin, corsConfig);
    if (!cors.allowed) {
      sendError(
        res,
        403,
        'origin_not_allowed',
        'Cross-origin requests are only permitted from allowed origins.',
        cors.headers,
      );
      return;
    }

    const pathname = readPathname(req.url);
    if (pathname === null) {
      sendError(res, 400, 'bad_request', 'The request target is malformed.', cors.headers);
      return;
    }

    const streamMatch = LIBRARY_STREAM_PATTERN.exec(pathname);
    const feedMatch = DOORBELL_FEED_PATTERN.exec(pathname);
    const pairDeviceMatch = PAIR_DEVICE_PATTERN.exec(pathname);
    const mediaMatch = IPTV_MEDIA.exec(pathname);
    const logoMatch = IPTV_LOGO.exec(pathname);
    const providersMatch = IPTV_PROVIDERS.exec(pathname);
    const scheduleMatch = IPTV_SCHEDULE.exec(pathname);
    const gamingArtMatch = GAMING_ART_PATTERN.exec(pathname);
    const allowedMethods = streamMatch || feedMatch || mediaMatch || logoMatch || scheduleMatch || gamingArtMatch
      ? ['GET', 'OPTIONS']
      : providersMatch
        ? (providersMatch[2] ? ['POST', 'OPTIONS'] : providersMatch[1] ? ['POST', 'DELETE', 'OPTIONS'] : ['GET', 'POST', 'OPTIONS'])
        : pairDeviceMatch
          ? ['DELETE', 'OPTIONS']
          : ROUTE_METHODS.get(pathname);

    if (!allowedMethods) {
      sendError(res, 404, 'not_found', 'The requested route does not exist.', cors.headers);
      return;
    }

    const allowHeader = allowedMethods.join(', ');
    if (req.method === 'OPTIONS') {
      sendNoContent(res, { ...cors.headers, Allow: allowHeader });
      return;
    }

    if (!allowedMethods.includes(req.method ?? '')) {
      sendError(
        res,
        405,
        'method_not_allowed',
        `Only ${allowedMethods.filter((m) => m !== 'OPTIONS').join(', ')} is supported on this route.`,
        { ...cors.headers, Allow: allowHeader },
      );
      return;
    }

    if (pathname === '/health') {
      sendJson(res, 200, HEALTH_BODY, cors.headers);
      return;
    }

    // Pairing management endpoints (loopback-only for start/list/revoke; open for claim/status).
    // They are workstation commands: a request with an Origin comes from a web page, so refuse it.
    if (origin !== undefined && (pathname === '/api/v1/pair/start' || pathname === '/api/v1/pair/devices' || pairDeviceMatch)) {
      sendError(res, 403, 'workstation_only', 'Manage pairing from the workstation, not from a web page.', cors.headers);
      return;
    }
    if (pathname === '/api/v1/pair/start') {
      if (!isLoopbackCheck(req)) {
        sendError(res, 403, 'loopback_only', 'Pairing can only be initiated from loopback.', cors.headers);
        return;
      }
      sendJson(res, 200, auth.startPairing(), cors.headers);
      return;
    }

    if (pathname === '/api/v1/pair/claim') {
      const body = await readJsonBody(req);
      if (body === null) {
        sendError(res, 400, 'bad_request', 'Request body must be valid JSON.', cors.headers);
        return;
      }
      const result = auth.claimPairing(body);
      if (result.error) {
        sendError(res, result.error.status, result.error.code, result.error.message, cors.headers);
        return;
      }
      sendJson(res, 200, result.data, cors.headers);
      return;
    }

    if (pathname === '/api/v1/pair/status') {
      const token = auth.extractToken(req, false);
      const device = auth.verifyToken(token);
      sendJson(
        res,
        200,
        {
          lanAuthRequired: auth.lanAuthRequired,
          paired: Boolean(device),
          deviceName: device?.deviceName ?? null,
        },
        cors.headers,
      );
      return;
    }

    if (pathname === '/api/v1/pair/devices') {
      if (!isLoopbackCheck(req)) {
        sendError(res, 403, 'loopback_only', 'Paired device listing is loopback-only.', cors.headers);
        return;
      }
      sendJson(res, 200, { devices: auth.listDevices() }, cors.headers);
      return;
    }

    if (pairDeviceMatch) {
      if (!isLoopbackCheck(req)) {
        sendError(res, 403, 'loopback_only', 'Device revocation is loopback-only.', cors.headers);
        return;
      }
      const { revoked, saved } = auth.revokeDevice(pairDeviceMatch[1]);
      if (!revoked) {
        sendError(res, 404, 'not_found', 'Paired device not found.', cors.headers);
        return;
      }
      if (!saved) {
        sendError(res, 500, 'revocation_not_saved', 'The device is cut off now, but this could not be saved, so a restart would let it back in. Try again.', cors.headers);
        return;
      }
      sendJson(res, 200, { revoked: true, deviceId: pairDeviceMatch[1] }, cors.headers);
      return;
    }

    // Fail-closed paired-token enforcement when LAN auth is enabled.
    if (auth.lanAuthRequired) {
      const allowQueryToken = pathname === '/api/v1/doorbell/events'
        || Boolean(streamMatch) || Boolean(feedMatch);
      const token = auth.extractToken(req, allowQueryToken);
      const device = auth.verifyToken(token);
      if (!device) {
        sendError(res, 401, 'unauthorized', 'Valid paired device token is required.', {
          ...cors.headers,
          'WWW-Authenticate': 'Bearer',
        });
        return;
      }
      if (streamMatch || pathname === '/api/v1/doorbell/events') auth.trackResponse(device.deviceId, res);
    }

    if (mediaMatch) {
      // Prevent simple cross-site requests from tuning the loopback development gateway.
      if (!auth.lanAuthRequired && (!isLoopbackCheck(req) || req.headers['x-nexus-playback'] !== '1')) {
        return sendError(res, 403, 'playback_forbidden', 'Open this channel in Nexus.', cors.headers);
      }
      return handleMedia(mediaMatch, req, res, cors.headers);
    }

    if (logoMatch) {
      if (!localUiAllowed(req)) return sendError(res, 403, 'playback_forbidden', 'Open this channel in Nexus.', cors.headers);
      return handleLogo(logoMatch, req, res, cors.headers);
    }

    if (providersMatch) {
      if (!localUiAllowed(req)) return sendError(res, 403, 'playback_forbidden', 'Open Nexus to manage providers.', cors.headers);
      return handleProviders(providersMatch, req, res, cors.headers);
    }

    if (feedMatch) {
      // Media is token-gated even on loopback: a <video src> cannot send a Bearer header,
      // so a query token is accepted here and must be redacted from logs and evidence.
      const device = auth.verifyToken(auth.extractToken(req, true));
      if (!device) {
        sendError(res, 401, 'unauthorized', 'Valid paired device token is required.', {
          ...cors.headers,
          'WWW-Authenticate': 'Bearer',
        });
        return;
      }
      auth.trackResponse(device.deviceId, res);
      doorbell.streamFeed(feedMatch[1], req, res, cors.headers, { fetchImpl, viewer: readViewer(req, 'viewer') });
      return;
    }

    if (pathname === '/api/v1/devices') {
      return sendJson(res, 200, await devices.list(), cors.headers);
    }

    if (pathname === '/api/v1/weather') {
      const query = new URL(req.url, PLACEHOLDER_BASE).searchParams;
      const requestedTown = query.has('town') ? normalizeWeatherTown(query.get('town')) : undefined;
      if (query.has('town') && !requestedTown) {
        sendError(res, 400, 'bad_town', 'town must be a valid town name up to 80 characters.', cors.headers);
        return;
      }
      const current = await weather?.getCurrent(requestedTown);
      if (!current) {
        sendError(res, 503, 'weather_unavailable', 'Weather is not configured or is temporarily unavailable.', cors.headers);
        return;
      }
      sendJson(res, 200, current, cors.headers);
      return;
    }

    if (pathname === '/api/v1/iptv') {
      try {
        const data = await iptv.snapshot();
        sendJson(res, 200, data ?? { importedAt: null, channels: [], programmeCount: 0, guideEnd: null }, cors.headers);
      } catch {
        sendError(res, 503, 'iptv_unavailable', 'The local TV guide could not be read.', cors.headers);
      }
      return;
    }

    if (scheduleMatch) {
      try {
        const data = await iptv.schedule(scheduleMatch[1]);
        if (!data) return sendError(res, 404, 'not_found', 'Channel not found.', cors.headers);
        sendJson(res, 200, data, cors.headers);
      } catch {
        sendError(res, 503, 'iptv_unavailable', 'The local TV guide could not be read.', cors.headers);
      }
      return;
    }

    if (pathname === '/api/v1/mission') {
      const snapshot = await missionMetrics?.getSnapshot();
      if (!snapshot) {
        sendError(res, 503, 'mission_unavailable', 'Gateway host metrics are unavailable.', cors.headers);
        return;
      }
      sendJson(res, 200, snapshot, cors.headers);
      return;
    }

    if (streamMatch) {
      library.streamItem(streamMatch[1], req, res, cors.headers);
      return;
    }

    if (pathname === '/api/v1/status') {
      const payload = await buildStatusPayload({
        env,
        fetchImpl,
        timeoutMs: adapterTimeoutMs,
        doorbellStatus: doorbell.getStatus(),
        libraryCatalog: library.listItems(),
      });
      sendJson(res, 200, payload, cors.headers);
      return;
    }

    if (pathname === '/api/v1/handoff/status') {
      const host = await probeSunshine({
        rawUrl: env.NEXUS_SUNSHINE_URL,
        fetchImpl,
        timeoutMs: adapterTimeoutMs,
      });
      sendJson(res, 200, { host, updatedAt: new Date().toISOString() }, cors.headers);
      return;
    }

    if (pathname === '/api/v1/gaming/catalog') {
      if (!gaming) return sendError(res, 503, 'gaming_unavailable', 'Gaming is not available.', cors.headers);
      sendJson(res, 200, await gaming.catalog(), cors.headers);
      return;
    }

    if (gamingArtMatch) {
      if (!gaming) return sendError(res, 404, 'not_found', 'No art for that game.', cors.headers);
      const art = await gaming.art(gamingArtMatch[1]);
      if (!art) return sendError(res, 404, 'not_found', 'No art for that game.', cors.headers);
      res.writeHead(200, {
        ...cors.headers,
        'Content-Type': art.contentType,
        'Content-Length': art.body.length,
        'Cache-Control': 'private, max-age=300',
        'X-Content-Type-Options': 'nosniff',
      });
      res.end(art.body);
      return;
    }

    if (pathname === '/api/v1/gaming/launch') {
      // Same CSRF gate as other state-changing local UI routes: a launch can wake the PC.
      if (!localUiAllowed(req)) return sendError(res, 403, 'launch_forbidden', 'Launch games from Nexus.', cors.headers);
      if (!gaming) return sendError(res, 503, 'gaming_unavailable', 'Gaming is not available.', cors.headers);
      const body = await readJsonBody(req);
      if (body === null) return sendError(res, 400, 'bad_request', 'Request body must be valid JSON.', cors.headers);
      const result = await gaming.launch(body);
      if (result.error) {
        const { status, code, message, details } = result.error;
        sendJson(res, status, { error: { code, message, ...details } }, cors.headers);
        return;
      }
      sendJson(res, result.status, result.data, cors.headers);
      return;
    }

    if (pathname === '/api/v1/library') {
      sendJson(res, 200, library.listItems(), cors.headers);
      return;
    }

    if (pathname === '/api/v1/doorbell/status') {
      sendJson(res, 200, doorbell.getStatus(), cors.headers);
      return;
    }

    if (pathname === '/api/v1/doorbell/events') {
      doorbell.subscribeEvents(req, res, cors.headers);
      return;
    }

    if (pathname === '/api/v1/doorbell/history') {
      const query = new URL(req.url, 'http://127.0.0.1').searchParams;
      const range = query.get('range') ?? 'today';
      const limit = Number(query.get('limit') ?? 200);
      if (!HISTORY_RANGES.includes(range)) {
        sendError(res, 400, 'bad_range', 'range must be today, 7d or 30d.', cors.headers);
        return;
      }
      if (!Number.isInteger(limit) || limit < 1 || limit > 1000) {
        sendError(res, 400, 'bad_limit', 'limit must be a whole number from 1 to 1000.', cors.headers);
        return;
      }
      sendJson(res, 200, doorbell.getHistory({ range, limit }), cors.headers);
      return;
    }

    if (pathname === '/api/v1/doorbell/stream/start') {
      const result = await doorbell.startStream();
      if (result.error) {
        sendError(res, result.error.status, result.error.code, result.error.message, cors.headers);
        return;
      }
      sendJson(res, 200, result.data, cors.headers);
      return;
    }

    if (pathname === '/api/v1/doorbell/stream/stop') {
      const query = new URL(req.url, PLACEHOLDER_BASE).searchParams;
      if (!query.has('failedViewer')) return sendJson(res, 200, doorbell.stopStream('user_stopped'), cors.headers);
      const viewer = readViewer(req, 'failedViewer');
      const session = query.get('session');
      if (!viewer || !session) return sendError(res, 400, 'bad_request', 'A failed screen must name itself and its session.', cors.headers);
      sendJson(res, 200, doorbell.viewerFailed(viewer, session), cors.headers);
      return;
    }

    if (pathname === '/api/v1/doorbell/mock/ring') {
      const result = doorbell.triggerMockRing();
      if (result.error) {
        sendError(res, result.error.status, result.error.code, result.error.message, cors.headers);
        return;
      }
      sendJson(res, 200, result.data, cors.headers);
    }
  };
}
