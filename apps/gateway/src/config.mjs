// Runtime configuration for the first gateway slice. The bind address is fixed
// to loopback; it is intentionally not configurable until LAN access is designed.

export const GATEWAY_HOST = '127.0.0.1';
export const DEFAULT_GATEWAY_PORT = 8787;

const PORT_ENV_NAME = 'NEXUS_GATEWAY_PORT';
const PORT_PATTERN = /^[1-9][0-9]{0,4}$/;
const MAX_PORT = 65535;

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
