import { sendError, sendJson } from './http-response.mjs';
import { HEALTH_BODY, STATUS_BODY } from './mock-status.mjs';

// Exact-match routes only. Query strings are ignored; no route accepts parameters.
const ROUTES = new Map([
  ['/health', HEALTH_BODY],
  ['/api/v1/status', STATUS_BODY],
]);

const ALLOWED_METHOD = 'GET';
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
 * Routes a request. Unknown paths return 404 for any method; known paths return
 * 405 for anything other than GET.
 * @param {import('node:http').IncomingMessage} req
 * @param {import('node:http').ServerResponse} res
 */
export function handleRequest(req, res) {
  const pathname = readPathname(req.url);
  if (pathname === null) {
    sendError(res, 400, 'bad_request', 'The request target is malformed.');
    return;
  }
  if (!ROUTES.has(pathname)) {
    sendError(res, 404, 'not_found', 'The requested route does not exist.');
    return;
  }
  if (req.method !== ALLOWED_METHOD) {
    sendError(res, 405, 'method_not_allowed', 'Only GET is supported on this route.', {
      Allow: ALLOWED_METHOD,
    });
    return;
  }
  sendJson(res, 200, ROUTES.get(pathname));
}
