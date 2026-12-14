// JSON response helpers. Every response carries the same content and cache headers.

const BASE_HEADERS = Object.freeze({
  'Content-Type': 'application/json; charset=utf-8',
  'Cache-Control': 'no-store',
  'X-Content-Type-Options': 'nosniff',
});

const NO_CONTENT_HEADERS = Object.freeze({
  'Cache-Control': 'no-store',
  'X-Content-Type-Options': 'nosniff',
});

/**
 * @param {import('node:http').ServerResponse} res
 * @param {number} statusCode
 * @param {unknown} body
 * @param {Record<string, string>} [extraHeaders]
 */
export function sendJson(res, statusCode, body, extraHeaders = {}) {
  const payload = JSON.stringify(body);
  res.writeHead(statusCode, {
    ...BASE_HEADERS,
    ...extraHeaders,
    'Content-Length': Buffer.byteLength(payload),
  });
  res.end(payload);
}

/**
 * Sends a 204 No Content response (for example, CORS preflight).
 * @param {import('node:http').ServerResponse} res
 * @param {Record<string, string>} [extraHeaders]
 */
export function sendNoContent(res, extraHeaders = {}) {
  res.writeHead(204, {
    ...NO_CONTENT_HEADERS,
    ...extraHeaders,
  });
  res.end();
}

/**
 * Sends the documented error envelope. Messages are fixed, safe strings; no stack traces.
 * @param {import('node:http').ServerResponse} res
 * @param {number} statusCode
 * @param {string} code
 * @param {string} message
 * @param {Record<string, string>} [extraHeaders]
 */
export function sendError(res, statusCode, code, message, extraHeaders = {}) {
  sendJson(res, statusCode, { error: { code, message } }, extraHeaders);
}

/**
 * Redacts URLs, query strings and token-shaped values before anything is logged.
 * Proxy failures can carry a private upstream URL with a paired-token query.
 * @param {unknown} value
 * @returns {string}
 */
export function redactForLog(value) {
  const text = value instanceof Error ? `${value.name}: ${value.message}` : String(value ?? '');
  return text
    .replace(/https?:\/\/[^\s"']+/g, '[url]')
    .replace(/[?&](?:token|access_token|auth|key|password)=[^&\s"']+/gi, '[query-redacted]')
    .replace(/authorization\s*[=:]\s*bearer\s+\S+/gi, 'authorization=[redacted]')
    .replace(/\b(?:token|password|secret)\s*[=:]\s*\S+/gi, '[redacted]')
    .replace(/\b[A-Fa-f0-9]{32,}\b/g, '[redacted]')
    .slice(0, 500);
}
