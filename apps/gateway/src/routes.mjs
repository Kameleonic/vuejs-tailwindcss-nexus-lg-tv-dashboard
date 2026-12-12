import { evaluateCors } from './cors.mjs';
import { sendError, sendJson, sendNoContent } from './http-response.mjs';
import { HEALTH_BODY, STATUS_BODY } from './mock-status.mjs';

// Exact-match routes only. Query strings are ignored; no route accepts parameters.
const ROUTES = new Map([
  ['/health', HEALTH_BODY],
  ['/api/v1/status', STATUS_BODY],
]);

const ALLOWED_METHODS = 'GET, OPTIONS';
const PLACEHOLDER_BASE = 'http://127.0.0.1';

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
 * Routes a request. Non-loopback origins are rejected with 403. Unknown paths
 * return 404; known paths support GET and OPTIONS preflight, returning 405 otherwise.
 * @param {import('node:http').IncomingMessage} req
 * @param {import('node:http').ServerResponse} res
 */
export function handleRequest(req, res) {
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
  if (!ROUTES.has(pathname)) {
    sendError(res, 404, 'not_found', 'The requested route does not exist.', cors.headers);
    return;
  }
  if (req.method === 'OPTIONS') {
    sendNoContent(res, { ...cors.headers, Allow: ALLOWED_METHODS });
    return;
  }
  if (req.method !== 'GET') {
    sendError(res, 405, 'method_not_allowed', 'Only GET is supported on this route.', {
      ...cors.headers,
      Allow: ALLOWED_METHODS,
    });
    return;
  }
  sendJson(res, 200, ROUTES.get(pathname), cors.headers);
}
