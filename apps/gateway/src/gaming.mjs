// PC game launch broker (ADR 0013).
//
// The TV picks a game from an operator-owned catalogue file. The gateway checks the Sunshine host
// through its unauthenticated GameStream `serverinfo` endpoint and answers with the launch
// parameters Moonlight TV reads at start (`host_uuid`, `host_app_id`). Moonlight then pairs, asks
// Sunshine to start the allow-listed app and plays the stream with the TV's native decoder.
//
// The gateway holds no Sunshine credentials, never forwards commands, paths or app names from the
// TV, and only ever names apps that exist in the catalogue file.

import { createSocket } from 'node:dgram';
import { readFile, stat } from 'node:fs/promises';
import { basename, dirname, extname, join } from 'node:path';
import { crc32 } from 'node:zlib';
import { parsePrivateUpstreamUrl } from './adapters.mjs';

export const MOONLIGHT_WEBOS_APP_ID = 'com.limelight.webos';
export const GAME_ID_PATTERN = /^[a-z0-9][a-z0-9-]{0,47}$/;

const MAX_GAMES = 200;
const MAX_CATALOG_BYTES = 256 * 1024;
const MAX_ART_BYTES = 2 * 1024 * 1024;
const MAX_SERVERINFO_BYTES = 16 * 1024;
const SERVERINFO_TIMEOUT_MS = 1500;
const WAKE_COOLDOWN_MS = 30_000;
const WAKE_RETRY_SECONDS = 15;
const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const MAC_PATTERN = /^([0-9a-f]{2})[:-]([0-9a-f]{2})[:-]([0-9a-f]{2})[:-]([0-9a-f]{2})[:-]([0-9a-f]{2})[:-]([0-9a-f]{2})$/i;
const ART_TYPES = new Map([['.png', 'image/png'], ['.jpg', 'image/jpeg'], ['.jpeg', 'image/jpeg'], ['.webp', 'image/webp']]);
const INT32_MAX = 2_147_483_647;

function crcId(text) {
  return Math.abs(crc32(Buffer.from(text, 'utf8')) | 0);
}

/**
 * Computes the app ID Sunshine assigns to an app that has no custom PNG image: the CRC-32 of the
 * UTF-8 app name, read as a signed 32-bit integer, absolute value. Mirrors Sunshine
 * `proc::calculate_app_id`. Apps with an image hash the image too, so give those an explicit ID.
 * @param {string} name
 * @returns {number}
 */
export function computeSunshineAppId(name) {
  return crcId(name);
}

/**
 * Assigns IDs to a whole Sunshine app list exactly as Sunshine does when it loads apps.json:
 * hash name plus the image's lowercase SHA-256 hex (if it has a valid PNG), and on a collision with
 * an earlier app append the app's position in the list.
 * @param {Array<{ name: string, imageSha256?: string }>} apps
 * @returns {number[]}
 */
export function assignSunshineAppIds(apps) {
  const seen = new Set();
  return apps.map((app, index) => {
    const base = app.name + (app.imageSha256 ?? '');
    let id = crcId(base);
    if (seen.has(id)) id = crcId(base + index);
    seen.add(id);
    return id;
  });
}

function catalogError(message) {
  const error = new Error(message);
  error.code = 'catalog_invalid';
  return error;
}

function readText(value, field, max, { required = false } = {}) {
  if (value === undefined || value === null) {
    if (required) throw catalogError(`${field} is required.`);
    return null;
  }
  if (typeof value !== 'string') throw catalogError(`${field} must be a string.`);
  const text = value.trim();
  // Control characters would reach the TV UI unescaped in some renderers and logs.
  if (text === '' || text.length > max || /[\u0000-\u001f\u007f]/.test(text)) {
    throw catalogError(`${field} must be 1-${max} printable characters.`);
  }
  return text;
}

/**
 * Validates a parsed catalogue document. Throws a `catalog_invalid` error naming the first problem.
 * @param {unknown} doc
 * @param {string} catalogDir directory that art files must live in
 */
export function parseCatalog(doc, catalogDir) {
  if (!doc || typeof doc !== 'object' || Array.isArray(doc)) throw catalogError('Catalogue must be a JSON object.');
  if (doc.version !== 1) throw catalogError('Catalogue version must be 1.');
  if (!Array.isArray(doc.games)) throw catalogError('games must be an array.');
  if (doc.games.length > MAX_GAMES) throw catalogError(`At most ${MAX_GAMES} games are allowed.`);
  const seenIds = new Set();
  const seenApps = new Set();
  const games = doc.games.map((entry, index) => {
    const at = `games[${index}]`;
    if (!entry || typeof entry !== 'object' || Array.isArray(entry)) throw catalogError(`${at} must be an object.`);
    if (typeof entry.id !== 'string' || !GAME_ID_PATTERN.test(entry.id)) {
      throw catalogError(`${at}.id must match ${GAME_ID_PATTERN}.`);
    }
    if (seenIds.has(entry.id)) throw catalogError(`${at}.id is a duplicate.`);
    seenIds.add(entry.id);
    const title = readText(entry.title, `${at}.title`, 80, { required: true });
    const platform = readText(entry.platform, `${at}.platform`, 40);
    let appId;
    if (entry.sunshineAppId !== undefined) {
      if (!Number.isInteger(entry.sunshineAppId) || entry.sunshineAppId < 1 || entry.sunshineAppId > INT32_MAX) {
        throw catalogError(`${at}.sunshineAppId must be an integer from 1 to ${INT32_MAX}.`);
      }
      appId = entry.sunshineAppId;
    } else {
      const appName = readText(entry.sunshineAppName, `${at}.sunshineAppName`, 100);
      if (!appName) throw catalogError(`${at} needs sunshineAppId or sunshineAppName.`);
      // Sunshine hashes the name exactly as written in apps.json; do not use the trimmed copy.
      appId = computeSunshineAppId(entry.sunshineAppName);
      // abs(INT32_MIN) has no signed 32-bit value; Moonlight and Sunshine cannot use it.
      if (appId < 1 || appId > INT32_MAX) throw catalogError(`${at}.sunshineAppName hashes to an unusable ID; set sunshineAppId.`);
    }
    if (seenApps.has(appId)) throw catalogError(`${at} points at the same Sunshine app as another entry.`);
    seenApps.add(appId);
    let artPath = null;
    let artType = null;
    if (entry.art !== undefined) {
      const art = readText(entry.art, `${at}.art`, 120);
      // Art is a bare file name next to the catalogue: no folders, no traversal, known image types.
      if (basename(art) !== art || art.startsWith('.')) throw catalogError(`${at}.art must be a file name in the catalogue folder.`);
      artType = ART_TYPES.get(extname(art).toLowerCase()) ?? null;
      if (!artType) throw catalogError(`${at}.art must be a .png, .jpg, .jpeg or .webp file.`);
      artPath = join(catalogDir, art);
    }
    return { id: entry.id, title, platform, appId, artPath, artType };
  });
  return games;
}

/**
 * Reads only the fields Nexus needs from a GameStream serverinfo XML body.
 * @param {string} xml
 * @returns {{ uniqueId: string, busy: boolean, currentAppId: number } | null}
 */
export function parseServerInfo(xml) {
  if (typeof xml !== 'string' || xml.length > MAX_SERVERINFO_BYTES) return null;
  const field = (name) => {
    const match = new RegExp(`<${name}>([^<]{0,64})</${name}>`).exec(xml);
    return match ? match[1].trim() : null;
  };
  const statusCode = /<root[^>]*\sstatus_code="(\d{3})"/.exec(xml)?.[1];
  if (statusCode !== '200') return null;
  const uniqueId = field('uniqueid');
  const state = field('state');
  const current = field('currentgame');
  if (!uniqueId || !UUID_PATTERN.test(uniqueId)) return null;
  if (state !== 'SUNSHINE_SERVER_BUSY' && state !== 'SUNSHINE_SERVER_FREE') return null;
  const currentAppId = current && /^\d{1,10}$/.test(current) ? Number(current) : 0;
  const busy = state === 'SUNSHINE_SERVER_BUSY' && currentAppId > 0;
  return { uniqueId: uniqueId.toLowerCase(), busy, currentAppId: busy ? currentAppId : 0 };
}

/**
 * Builds a Wake-on-LAN magic packet: six 0xFF bytes then the MAC sixteen times.
 * @param {string} mac
 */
export function buildMagicPacket(mac) {
  const match = MAC_PATTERN.exec(mac ?? '');
  if (!match) return null;
  const macBytes = Buffer.from(match.slice(1, 7).map((byte) => Number.parseInt(byte, 16)));
  return Buffer.concat([Buffer.alloc(6, 0xff), ...Array.from({ length: 16 }, () => macBytes)]);
}

function isWakeBroadcast(address) {
  if (address === '255.255.255.255') return true;
  const parsed = parsePrivateUpstreamUrl(`http://${address}`);
  return Boolean(parsed) && /^\d+\.\d+\.\d+\.\d+$/.test(address) && !address.startsWith('127.');
}

/**
 * Reads gaming settings from the environment. Invalid values disable the feature they control.
 * @param {Record<string, string | undefined>} env
 */
export function readGamingConfig(env) {
  const hostUrl = parsePrivateUpstreamUrl(env.NEXUS_GAMING_HOST_URL, ['http:']);
  // Sunshine's GameStream HTTP port; an address without a port would otherwise mean port 80.
  if (hostUrl && hostUrl.port === '') hostUrl.port = '47989';
  const catalogFile = env.NEXUS_GAMING_CATALOG_FILE?.trim() || null;
  const packet = buildMagicPacket(env.NEXUS_GAMING_WOL_MAC?.trim());
  const broadcast = env.NEXUS_GAMING_WOL_BROADCAST?.trim() || '255.255.255.255';
  const wake = packet && isWakeBroadcast(broadcast) ? { packet, broadcast, port: 9 } : null;
  return { hostUrl, catalogFile, wake };
}

function sendMagicPacket({ packet, broadcast, port }) {
  return new Promise((resolve, reject) => {
    const socket = createSocket('udp4');
    socket.once('error', (error) => {
      socket.close();
      reject(error);
    });
    socket.bind(() => {
      socket.setBroadcast(true);
      socket.send(packet, port, broadcast, (error) => {
        socket.close();
        if (error) reject(error);
        else resolve();
      });
    });
  });
}

async function readBoundedText(res, max) {
  const reader = res.body?.getReader?.();
  if (!reader) {
    const text = await res.text();
    return text.length > max ? null : text;
  }
  const chunks = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > max) {
      await reader.cancel().catch(() => {});
      return null;
    }
    chunks.push(value);
  }
  return Buffer.concat(chunks.map((chunk) => Buffer.from(chunk))).toString('utf8');
}

/**
 * Creates the gaming service. `fetchImpl`, `sendWake`, `now` and file reads are injectable for tests.
 * @param {{
 *   env?: Record<string, string | undefined>,
 *   fetchImpl?: typeof fetch,
 *   sendWake?: (wake: { packet: Buffer, broadcast: string, port: number }) => Promise<void>,
 *   now?: () => number,
 *   timeoutMs?: number,
 *   log?: (message: string) => void,
 * }} [options]
 */
export function createGamingService({
  env = process.env,
  fetchImpl = globalThis.fetch,
  sendWake = sendMagicPacket,
  now = Date.now,
  timeoutMs = SERVERINFO_TIMEOUT_MS,
  log = console.warn,
} = {}) {
  const config = readGamingConfig(env);
  let cached = { mtimeMs: -1, games: [], error: null };
  let lastWakeAt = -Infinity;
  const artWarned = new Set();

  async function loadGames() {
    if (!config.catalogFile) return { games: [], error: null };
    try {
      const info = await stat(config.catalogFile);
      if (info.mtimeMs === cached.mtimeMs) return cached;
      if (info.size > MAX_CATALOG_BYTES) throw catalogError('Catalogue file is too large.');
      const doc = JSON.parse(await readFile(config.catalogFile, 'utf8'));
      cached = { mtimeMs: info.mtimeMs, games: parseCatalog(doc, dirname(config.catalogFile)), error: null };
    } catch (error) {
      // Keep the message generic on the wire; the operator sees the reason in the gateway log.
      const reason = error?.code === 'catalog_invalid' ? error.message : error?.code === 'ENOENT' ? 'file not found' : 'unreadable';
      if (cached.error !== reason) log(`Nexus gaming catalogue rejected: ${reason}`);
      cached = { mtimeMs: -1, games: [], error: reason };
    }
    return cached;
  }

  async function probeHost() {
    if (!config.hostUrl) return { state: 'unconfigured' };
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const res = await fetchImpl(new URL('/serverinfo', config.hostUrl).toString(), {
        headers: { Accept: 'application/xml, text/xml' },
        redirect: 'error',
        signal: controller.signal,
      });
      if (!res.ok) return { state: 'offline' };
      const info = parseServerInfo(await readBoundedText(res, MAX_SERVERINFO_BYTES));
      if (!info) return { state: 'offline' };
      return { state: info.busy ? 'busy' : 'free', uniqueId: info.uniqueId, currentAppId: info.currentAppId };
    } catch {
      return { state: 'offline' };
    } finally {
      clearTimeout(timer);
    }
  }

  function publicHost(host, games) {
    const current = host.state === 'busy' ? games.find((game) => game.appId === host.currentAppId) : null;
    return {
      state: host.state,
      // A running app that is not in the catalogue is reported without its Sunshine name.
      currentGame: host.state === 'busy' ? (current ? { id: current.id, title: current.title } : { id: null, title: null }) : null,
    };
  }

  return {
    config,

    /** Catalogue plus live host state for the Gaming screen. */
    async catalog() {
      const [{ games, error }, host] = await Promise.all([loadGames(), probeHost()]);
      return {
        games: games.map((game) => ({ id: game.id, title: game.title, platform: game.platform, hasArt: Boolean(game.artPath) })),
        catalog: config.catalogFile ? (error ? 'invalid' : 'ok') : 'unconfigured',
        host: publicHost(host, games),
        canWake: Boolean(config.wake),
        updatedAt: new Date(now()).toISOString(),
      };
    },

    /** Reads one game's art file. Returns null when the game or file is missing or unsuitable. */
    async art(gameId) {
      if (!GAME_ID_PATTERN.test(gameId)) return null;
      const { games } = await loadGames();
      const game = games.find((entry) => entry.id === gameId);
      if (!game?.artPath) return null;
      try {
        const info = await stat(game.artPath);
        if (!info.isFile() || info.size > MAX_ART_BYTES) {
          if (!artWarned.has(game.id)) log(`Nexus gaming art for ${game.id} is not a file or is over 2 MB; showing a placeholder.`);
          artWarned.add(game.id);
          return null;
        }
        return { body: await readFile(game.artPath), contentType: game.artType };
      } catch {
        return null;
      }
    },

    /**
     * Prepares a launch. Never starts anything on the PC itself: Moonlight does that after the TV
     * opens it with the returned parameters.
     * @param {unknown} body
     */
    async launch(body) {
      const gameId = body && typeof body === 'object' ? body.gameId : undefined;
      if (typeof gameId !== 'string' || !GAME_ID_PATTERN.test(gameId)) {
        return { error: { status: 400, code: 'bad_game', message: 'gameId is required.' } };
      }
      const { games } = await loadGames();
      const game = games.find((entry) => entry.id === gameId);
      if (!game) return { error: { status: 404, code: 'not_found', message: 'That game is not in the catalogue.' } };
      if (!config.hostUrl) {
        return { error: { status: 503, code: 'gaming_unconfigured', message: 'No PC streaming host is configured.' } };
      }
      const host = await probeHost();
      if (host.state === 'offline') {
        if (!config.wake) {
          return { error: { status: 503, code: 'host_offline', message: 'The PC streaming host is offline.' } };
        }
        const at = now();
        if (at - lastWakeAt >= WAKE_COOLDOWN_MS) {
          // Claimed before the await so concurrent launches send one packet.
          lastWakeAt = at;
          try {
            await sendWake(config.wake);
          } catch {
            // A packet that was never sent must not hold the cooldown.
            lastWakeAt = -Infinity;
            return { error: { status: 503, code: 'wake_failed', message: 'The wake signal could not be sent.' } };
          }
        }
        return { status: 202, data: { status: 'waking', retryAfterSeconds: WAKE_RETRY_SECONDS } };
      }
      if (host.state === 'busy' && host.currentAppId !== game.appId) {
        return {
          error: {
            status: 409,
            code: 'host_busy',
            message: 'Another game is running on the PC. Quit it in Moonlight first.',
            details: { currentGame: publicHost(host, games).currentGame },
          },
        };
      }
      return {
        status: 200,
        data: {
          status: 'ready',
          resuming: host.state === 'busy',
          launch: {
            appId: MOONLIGHT_WEBOS_APP_ID,
            params: { host_uuid: host.uniqueId, host_app_id: game.appId },
          },
        },
      };
    },
  };
}
