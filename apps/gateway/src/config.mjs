// Runtime configuration for the first gateway slice. The bind address is fixed
// to loopback; it is intentionally not configurable until LAN access is designed.

export const GATEWAY_HOST = '127.0.0.1';
export const DEFAULT_GATEWAY_PORT = 8787;
export const DEFAULT_DOORBELL_MODE = 'mock';
export const DEFAULT_DOORBELL_MAX_STREAM_SECONDS = 120;

const PORT_ENV_NAME = 'NEXUS_GATEWAY_PORT';
const PORT_PATTERN = /^[1-9][0-9]{0,4}$/;
const MAX_PORT = 65535;
const MAX_STREAM_MIN = 5;
const MAX_STREAM_MAX = 600;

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
  const rawMode = (env.NEXUS_DOORBELL_MODE ?? DEFAULT_DOORBELL_MODE).trim().toLowerCase();
  const mode = rawMode === 'eufy' ? 'eufy' : 'mock';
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
