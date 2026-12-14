// Strict loopback-only CORS policy by default, with opt-in allowlisted origins
// and opt-in webOS packaged file:// (null) origin support for LAN TV clients.

const ALLOWED_LOOPBACK_HOSTS = new Set(['localhost', '127.0.0.1']);
const WEBOS_FILE_ORIGINS = new Set(['null', 'file://']);

/**
 * Checks whether an Origin header is a valid loopback HTTP origin.
 * @param {string} origin
 * @returns {boolean}
 */
export function isAllowedLoopbackOrigin(origin) {
  if (typeof origin !== 'string' || origin.length === 0) {
    return false;
  }
  let parsed;
  try {
    parsed = new URL(origin);
  } catch {
    return false;
  }
  return (
    parsed.protocol === 'http:' &&
    ALLOWED_LOOPBACK_HOSTS.has(parsed.hostname) &&
    parsed.username === '' &&
    parsed.password === '' &&
    parsed.pathname === '/' &&
    parsed.search === '' &&
    parsed.hash === '' &&
    parsed.origin === origin
  );
}

/**
 * Evaluates the request Origin header and returns CORS headers or rejection status.
 * Requests without an Origin header (e.g. same-origin or non-browser) are allowed.
 * @param {string | undefined} origin
 * @param {{ allowedOrigins?: readonly string[], allowWebosFileOrigin?: boolean }} [options]
 * @returns {{ allowed: boolean, headers: Record<string, string> }}
 */
export function evaluateCors(origin, options = {}) {
  if (origin === undefined) {
    return { allowed: true, headers: { Vary: 'Origin' } };
  }
  const extraAllowed = Array.isArray(options.allowedOrigins) && options.allowedOrigins.includes(origin);
  const webosFileAllowed = Boolean(options.allowWebosFileOrigin) && WEBOS_FILE_ORIGINS.has(origin);

  if (!isAllowedLoopbackOrigin(origin) && !extraAllowed && !webosFileAllowed) {
    return { allowed: false, headers: { Vary: 'Origin' } };
  }
  return {
    allowed: true,
    headers: {
      Vary: 'Origin',
      'Access-Control-Allow-Origin': origin,
      'Access-Control-Allow-Methods': 'GET, POST, DELETE, OPTIONS',
      'Access-Control-Allow-Headers': 'Content-Type, Accept, Range, Authorization, X-Nexus-Playback',
    },
  };
}
