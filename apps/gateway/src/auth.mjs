import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

const DEFAULT_PIN_TTL_MS = 120_000;
const DEFAULT_MAX_ATTEMPTS = 5;
const LOOPBACK_REMOTE_ADDRESSES = new Set(['127.0.0.1', '::1', '::ffff:127.0.0.1']);

/**
 * Checks whether an incoming HTTP request originated from a loopback socket address.
 * @param {import('node:http').IncomingMessage} req
 * @returns {boolean}
 */
export function isLoopbackRequest(req) {
  const remote = req?.socket?.remoteAddress;
  return typeof remote === 'string' && LOOPBACK_REMOTE_ADDRESSES.has(remote);
}

function sha256Buffer(value) {
  return crypto.createHash('sha256').update(value, 'utf8').digest();
}

function timingSafeStringEqual(a, b) {
  const bufA = Buffer.from(String(a), 'utf8');
  const bufB = Buffer.from(String(b), 'utf8');
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

/**
 * Creates a fail-closed pairing and revocable Bearer token store for TV clients.
 * Optionally persists device SHA-256 hashes (never raw tokens) to storePath.
 * @param {{ lanAuthRequired?: boolean, pinTtlMs?: number, maxAttempts?: number, storePath?: string }} [options]
 */
export function createPairingAuth(options = {}) {
  const lanAuthRequired = Boolean(options.lanAuthRequired);
  const pinTtlMs = options.pinTtlMs ?? DEFAULT_PIN_TTL_MS;
  const maxAttempts = options.maxAttempts ?? DEFAULT_MAX_ATTEMPTS;
  const storePath = typeof options.storePath === 'string' && options.storePath.trim() !== ''
    ? options.storePath.trim()
    : null;

  /** @type {{ pin: string, expiresAtMs: number, expiresAt: string, attempts: number } | null} */
  let activePin = null;

  /** @type {Map<string, { deviceId: string, tokenHash: Buffer, deviceName: string, pairedAt: string }>} */
  const devices = new Map();
  /** Open long-lived responses by device, so revoking a device can close them. */
  const openResponses = new Map();
  /** Devices revoked in memory whose removal has not reached disk yet. */
  const unsavedRevocations = new Set();

  function loadPersistedDevices() {
    if (!storePath) return;
    try {
      if (!fs.existsSync(storePath)) return;
      const raw = JSON.parse(fs.readFileSync(storePath, 'utf8'));
      if (!Array.isArray(raw)) return;
      for (const item of raw) {
        if (
          typeof item?.deviceId === 'string' &&
          typeof item?.tokenHashHex === 'string' &&
          /^[0-9a-f]{64}$/i.test(item.tokenHashHex) &&
          typeof item?.deviceName === 'string' &&
          typeof item?.pairedAt === 'string'
        ) {
          devices.set(item.deviceId, {
            deviceId: item.deviceId,
            tokenHash: Buffer.from(item.tokenHashHex, 'hex'),
            deviceName: item.deviceName,
            pairedAt: item.pairedAt,
          });
        }
      }
    } catch {
      // Ignore missing or unreadable store files; start empty safely.
    }
  }

  /** Returns false when the store could not be written; in-memory state is still authoritative. */
  function savePersistedDevices() {
    if (!storePath) return true;
    try {
      fs.mkdirSync(path.dirname(storePath), { recursive: true });
      const serialized = Array.from(devices.values()).map((d) => ({
        deviceId: d.deviceId,
        tokenHashHex: d.tokenHash.toString('hex'),
        deviceName: d.deviceName,
        pairedAt: d.pairedAt,
      }));
      const tmpPath = `${storePath}.${process.pid}.tmp`;
      fs.writeFileSync(tmpPath, JSON.stringify(serialized, null, 2), { encoding: 'utf8', mode: 0o600 });
      fs.renameSync(tmpPath, storePath);
      unsavedRevocations.clear();
      return true;
    } catch {
      return false;
    }
  }

  loadPersistedDevices();

  function startPairing() {
    const pin = String(crypto.randomInt(0, 1_000_000)).padStart(6, '0');
    const expiresAtMs = Date.now() + pinTtlMs;
    const expiresAt = new Date(expiresAtMs).toISOString();
    activePin = { pin, expiresAtMs, expiresAt, attempts: 0 };
    return { pin, expiresAt };
  }

  /**
   * Claims an active 6-digit PIN and issues a revocable Bearer token.
   * Single-use; invalidates after maxAttempts failed guesses.
   * @param {{ pin?: unknown, deviceName?: unknown }} input
   */
  function claimPairing(input) {
    if (!activePin || Date.now() > activePin.expiresAtMs) {
      activePin = null;
      return {
        error: {
          status: 400,
          code: 'no_active_pin',
          message: 'No active pairing PIN. Start pairing from the workstation first.',
        },
      };
    }

    const candidatePin = typeof input?.pin === 'string' ? input.pin.trim() : '';
    const isValidFormat = /^[0-9]{6}$/.test(candidatePin);
    const matches = isValidFormat && timingSafeStringEqual(candidatePin, activePin.pin);

    if (!matches) {
      activePin.attempts += 1;
      if (activePin.attempts >= maxAttempts) {
        activePin = null;
        return {
          error: {
            status: 429,
            code: 'pin_locked',
            message: 'Too many failed PIN attempts. Start a new pairing session.',
          },
        };
      }
      return {
        error: {
          status: 401,
          code: 'invalid_pin',
          message: 'Invalid pairing PIN.',
        },
      };
    }

    // Consume single-use PIN immediately on success.
    activePin = null;

    const rawName = typeof input?.deviceName === 'string' ? input.deviceName.trim() : '';
    const deviceName = (rawName || 'LG webOS TV').slice(0, 64);
    const deviceId = `tv-${crypto.randomBytes(6).toString('hex')}`;
    const token = crypto.randomBytes(32).toString('hex');
    const pairedAt = new Date().toISOString();

    devices.set(deviceId, {
      deviceId,
      tokenHash: sha256Buffer(token),
      deviceName,
      pairedAt,
    });
    savePersistedDevices();

    return {
      data: {
        deviceId,
        token,
        deviceName,
        pairedAt,
      },
    };
  }

  /**
   * Verifies a Bearer token using constant-time SHA-256 hash comparison.
   * @param {string | undefined | null} rawToken
   */
  function verifyToken(rawToken) {
    if (typeof rawToken !== 'string' || rawToken.trim() === '') return null;
    const candidateHash = sha256Buffer(rawToken.trim());
    for (const device of devices.values()) {
      if (
        device.tokenHash.length === candidateHash.length &&
        crypto.timingSafeEqual(device.tokenHash, candidateHash)
      ) {
        return {
          deviceId: device.deviceId,
          deviceName: device.deviceName,
          pairedAt: device.pairedAt,
        };
      }
    }
    return null;
  }

  /**
   * Extracts Bearer token from Authorization header, or optionally from ?token= query param.
   * @param {import('node:http').IncomingMessage} req
   * @param {boolean} [allowQueryToken]
   */
  function extractToken(req, allowQueryToken = false) {
    const authHeader = typeof req.headers?.authorization === 'string' ? req.headers.authorization : '';
    if (authHeader.toLowerCase().startsWith('bearer ')) {
      const token = authHeader.slice(7).trim();
      if (token) return token;
    }
    if (allowQueryToken && typeof req.url === 'string') {
      try {
        const parsed = new URL(req.url, 'http://127.0.0.1');
        const q = parsed.searchParams.get('token');
        if (q && q.trim()) return q.trim();
      } catch {
        // Ignore malformed URL.
      }
    }
    return null;
  }

  function listDevices() {
    return Array.from(devices.values()).map(({ deviceId, deviceName, pairedAt }) => ({
      deviceId,
      deviceName,
      pairedAt,
    }));
  }

  /**
   * Remembers a long-lived response (events, doorbell feed, library file) until it closes.
   * @param {string} deviceId
   * @param {import('node:http').ServerResponse} res
   */
  function trackResponse(deviceId, res) {
    const open = openResponses.get(deviceId) ?? new Set();
    openResponses.set(deviceId, open.add(res));
    res.once('close', () => {
      open.delete(res);
      if (open.size === 0 && openResponses.get(deviceId) === open) openResponses.delete(deviceId);
    });
  }

  /**
   * Removes a device and closes everything it has open. Access ends at once either way; `saved`
   * is false when the removal did not reach disk, so a restart would let the device back in.
   * Revoking again retries the save.
   * @param {string} deviceId
   */
  function revokeDevice(deviceId) {
    if (devices.delete(deviceId)) unsavedRevocations.add(deviceId);
    else if (!unsavedRevocations.has(deviceId)) return { revoked: false, saved: true };
    for (const res of openResponses.get(deviceId) ?? []) res.destroy();
    return { revoked: true, saved: savePersistedDevices() };
  }

  return {
    lanAuthRequired,
    startPairing,
    claimPairing,
    verifyToken,
    extractToken,
    listDevices,
    revokeDevice,
    trackResponse,
  };
}
