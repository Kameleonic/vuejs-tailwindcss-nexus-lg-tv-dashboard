// Runtime configuration for the gateway. Loopback is the default; a non-loopback
// bind forces paired-token authentication (fail-closed).

export const GATEWAY_HOST = '127.0.0.1';
export const DEFAULT_GATEWAY_PORT = 8787;
// No guessing: without a chosen mode the doorbell is reported as not set up, never as a mock one.
export const DEFAULT_DOORBELL_MODE = 'unset';
const DOORBELL_MODES = new Set(['mock', 'eufy', 'bridge']);
export const DEFAULT_DOORBELL_MAX_STREAM_SECONDS = 120;

const LOOPBACK_HOSTS = new Set(['127.0.0.1', 'localhost', '::1']);
const PORT_ENV_NAME = 'NEXUS_GATEWAY_PORT';
const PORT_PATTERN = /^[1-9][0-9]{0,4}$/;
const MAX_PORT = 65535;
const MAX_STREAM_MIN = 5;
const MAX_STREAM_MAX = 600;

/**
 * Returns whether the configured bind host is strictly loopback.
 * @param {string} host
 * @returns {boolean}
 */
export function isLoopbackHost(host) {
  return LOOPBACK_HOSTS.has(String(host).trim().toLowerCase());
}

/**
 * Reads NEXUS_GATEWAY_HOST, defaulting to loopback 127.0.0.1.
 * @param {Record<string, string | undefined>} env
 * @returns {string}
 */
export function readGatewayHost(env = process.env) {
  const raw = env.NEXUS_GATEWAY_HOST?.trim();
  return raw || GATEWAY_HOST;
}

/**
 * Fail-closed rule: LAN auth is forced true whenever bound to a non-loopback host,
 * or explicitly enabled via NEXUS_LAN_AUTH_REQUIRED=true.
 * @param {Record<string, string | undefined>} env
 * @param {string} [host]
 * @returns {boolean}
 */
export function isLanAuthRequired(env = process.env, host = readGatewayHost(env)) {
  if (!isLoopbackHost(host)) return true;
  return String(env.NEXUS_LAN_AUTH_REQUIRED ?? '').trim().toLowerCase() === 'true';
}

/**
 * Reads optional persistent auth device store path from NEXUS_AUTH_STORE_PATH.
 * @param {Record<string, string | undefined>} env
 * @returns {string | undefined}
 */
export function readAuthStorePath(env = process.env) {
  const raw = env.NEXUS_AUTH_STORE_PATH?.trim();
  return raw || undefined;
}

/**
 * Reads optional CORS configuration from environment variables.
 * @param {Record<string, string | undefined>} env
 */
export function readCorsConfig(env = process.env) {
  const rawOrigins = env.NEXUS_ALLOWED_ORIGINS ?? '';
  const allowedOrigins = rawOrigins
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
  const allowWebosFileOrigin =
    String(env.NEXUS_ALLOW_WEBOS_FILE_ORIGIN ?? '').trim().toLowerCase() === 'true';
  return { allowedOrigins, allowWebosFileOrigin };
}

/**
 * Reads extra Host names the gateway answers to, from NEXUS_ALLOWED_HOSTS (comma separated, no ports).
 * @param {Record<string, string | undefined>} env
 */
export function readAllowedHosts(env = process.env) {
  return (env.NEXUS_ALLOWED_HOSTS ?? '').split(',').map((s) => s.trim().toLowerCase()).filter(Boolean);
}

/**
 * Reads NEXUS_GATEWAY_PORT. Unset means the default port. Any other value must be
 * a plain decimal integer from 1 to 65535 with no sign, spaces or leading zeros.
 * @param {Record<string, string | undefined>} env
 * @returns {number}
 */
export function readGatewayPort(env = process.env) {
  const raw = env[PORT_ENV_NAME];
  if (raw === undefined) {
    return DEFAULT_GATEWAY_PORT;
  }
  if (!PORT_PATTERN.test(raw) || Number(raw) > MAX_PORT) {
    throw new Error(
      `${PORT_ENV_NAME} must be a whole number from 1 to ${MAX_PORT} with no sign, spaces, or leading zeros.`,
    );
  }
  return Number(raw);
}

/**
 * Reads doorbell runtime config from environment variables.
 * @param {Record<string, string | undefined>} env
 */
export function readDoorbellConfig(env = process.env) {
  const rawMode = (env.NEXUS_DOORBELL_MODE ?? '').trim().toLowerCase();
  // 'bridge': media from a private go2rtc-compatible upstream (NEXUS_GO2RTC_URL) with no
  // eufy-security-ws; the bridge owns camera login, so this mode has no ring events.
  // 'unset' and 'invalid' keep the doorbell off; the TV says so instead of showing a sample one.
  const mode = rawMode === '' ? DEFAULT_DOORBELL_MODE : DOORBELL_MODES.has(rawMode) ? rawMode : 'invalid';
  const rawMax = env.NEXUS_DOORBELL_MAX_STREAM_SECONDS;
  let maxStreamSeconds = DEFAULT_DOORBELL_MAX_STREAM_SECONDS;
  if (rawMax !== undefined && rawMax.trim() !== '') {
    const parsed = Number(rawMax);
    if (Number.isInteger(parsed) && parsed >= MAX_STREAM_MIN && parsed <= MAX_STREAM_MAX) {
      maxStreamSeconds = parsed;
    }
  }
  return {
    mode,
    maxStreamSeconds,
    eufyWsUrl: env.NEXUS_EUFY_WS_URL?.trim() || undefined,
    eufyDeviceSerial: env.NEXUS_EUFY_DEVICE_SERIAL?.trim() || undefined,
    go2rtcUrl: env.NEXUS_GO2RTC_URL?.trim() || undefined,
    go2rtcStream: env.NEXUS_GO2RTC_STREAM?.trim() || 'doorbell_c31',
  };
}
