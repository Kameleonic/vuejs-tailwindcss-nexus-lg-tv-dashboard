import { buildStatusPayload, probeSunshine } from './adapters.mjs';
import { evaluateCors } from './cors.mjs';
import { sendError, sendJson, sendNoContent } from './http-response.mjs';
import { HEALTH_BODY } from './mock-status.mjs';

const PLACEHOLDER_BASE = 'http://127.0.0.1';
const LIBRARY_STREAM_PATTERN = /^\/api\/v1\/library\/items\/([a-zA-Z0-9_-]+)\/stream$/;

const ROUTE_METHODS = new Map([
  ['/health', ['GET', 'OPTIONS']],
  ['/api/v1/status', ['GET', 'OPTIONS']],
  ['/api/v1/handoff/status', ['GET', 'OPTIONS']],
  ['/api/v1/library', ['GET', 'OPTIONS']],
  ['/api/v1/doorbell/status', ['GET', 'OPTIONS']],
  ['/api/v1/doorbell/events', ['GET', 'OPTIONS']],
  ['/api/v1/doorbell/stream/start', ['POST', 'OPTIONS']],
  ['/api/v1/doorbell/stream/stop', ['POST', 'OPTIONS']],
  ['/api/v1/doorbell/mock/ring', ['POST', 'OPTIONS']],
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
 * Creates a request handler bound to runtime env, fetch implementation, library, and doorbell controller.
 * @param {{
 *   env?: Record<string, string | undefined>,
 *   fetchImpl?: typeof fetch,
 *   adapterTimeoutMs?: number,
 *   doorbell: ReturnType<import('./doorbell.mjs').createDoorbellController>,
 *   library: ReturnType<import('./library.mjs').createMediaLibrary>
 * }} context
 */
export function createRequestHandler(context) {
  const { env = process.env, fetchImpl = globalThis.fetch, adapterTimeoutMs, doorbell, library } = context;

  /**
   * @param {import('node:http').IncomingMessage} req
   * @param {import('node:http').ServerResponse} res
   */
  return async function handleRequest(req, res) {
    const origin = typeof req.headers?.origin === 'string' ? req.headers.origin : undefined;
    const cors = evaluateCors(origin);
    if (!cors.allowed) {
      sendError(
        res,
        403,
        'origin_not_allowed',
        'Cross-origin requests are only permitted from loopback origins.',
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
    const allowedMethods = streamMatch ? ['GET', 'OPTIONS'] : ROUTE_METHODS.get(pathname);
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

    if (streamMatch) {
      library.streamItem(streamMatch[1], req, res, cors.headers);
      return;
    }

    if (pathname === '/health') {
      sendJson(res, 200, HEALTH_BODY, cors.headers);
      return;
    }

    if (pathname === '/api/v1/status') {
      const payload = await buildStatusPayload({
        env,
        fetchImpl,
        timeoutMs: adapterTimeoutMs,
        doorbellStatus: doorbell.getStatus(),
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
