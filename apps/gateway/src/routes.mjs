import { buildStatusPayload, probeSunshine } from './adapters.mjs';
import { isLoopbackRequest } from './auth.mjs';
import { readCorsConfig } from './config.mjs';
import { evaluateCors } from './cors.mjs';
import { HISTORY_RANGES } from './event-history.mjs';
import { sendError, sendJson, sendNoContent } from './http-response.mjs';
import { HEALTH_BODY } from './mock-status.mjs';

const PLACEHOLDER_BASE = 'http://127.0.0.1';
const MAX_JSON_BODY_BYTES = 8192;
const LIBRARY_STREAM_PATTERN = /^\/api\/v1\/library\/items\/([a-zA-Z0-9_-]+)\/stream$/;
const DOORBELL_FEED_PATTERN = /^\/api\/v1\/doorbell\/feed\/([a-zA-Z0-9_-]+)$/;
const PAIR_DEVICE_PATTERN = /^\/api\/v1\/pair\/devices\/([a-zA-Z0-9_-]+)$/;

const ROUTE_METHODS = new Map([
  ['/health', ['GET', 'OPTIONS']],
  ['/api/v1/status', ['GET', 'OPTIONS']],
  ['/api/v1/handoff/status', ['GET', 'OPTIONS']],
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
    isLoopbackCheck = isLoopbackRequest,
  } = context;
  const corsConfig = readCorsConfig(env);

  /**
   * @param {import('node:http').IncomingMessage} req
   * @param {import('node:http').ServerResponse} res
   */
  return async function handleRequest(req, res) {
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
    const allowedMethods = streamMatch || feedMatch
      ? ['GET', 'OPTIONS']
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
      const revoked = auth.revokeDevice(pairDeviceMatch[1]);
      if (!revoked) {
        sendError(res, 404, 'not_found', 'Paired device not found.', cors.headers);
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
      doorbell.streamFeed(feedMatch[1], req, res, cors.headers, { fetchImpl });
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
      sendJson(res, 200, doorbell.stopStream('user_stopped'), cors.headers);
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
