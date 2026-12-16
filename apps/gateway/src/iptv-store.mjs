import { randomBytes } from 'node:crypto';
import { mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

// Provider index and private per-provider files. Source URLs live only in
// <id>.source.json and are never returned by read methods.

const INDEX_NAME = 'providers.json';
const MAX_INDEX_BYTES = 64 * 1024;
const MAX_SOURCE_BYTES = 8 * 1024;
const MAX_PROVIDERS = 32;
const MAX_NAME = 80;
const MAX_URL = 2048;
const MIN_REFRESH_HOURS = 1;
const MAX_REFRESH_HOURS = 168;
const DEFAULT_REFRESH_HOURS = 12;
const PROVIDER_ID = /^[a-f0-9]{8}$/;

function fail(status, code, message) {
  return Object.assign(new Error(message), { status, code });
}

export function isProviderId(value) {
  return typeof value === 'string' && PROVIDER_ID.test(value);
}

function cleanName(value) {
  if (typeof value !== 'string') throw fail(400, 'invalid_provider', 'Provider name must be text.');
  const name = value.trim();
  if (!name || name.length > MAX_NAME || /[\p{Cc}\p{Cf}]/u.test(name)) {
    throw fail(400, 'invalid_provider', `Provider name must be 1 to ${MAX_NAME} visible characters.`);
  }
  return name;
}

function cleanRefreshHours(value) {
  if (!Number.isSafeInteger(value) || value < MIN_REFRESH_HOURS || value > MAX_REFRESH_HOURS) {
    throw fail(400, 'invalid_provider', `Refresh interval must be ${MIN_REFRESH_HOURS} to ${MAX_REFRESH_HOURS} hours.`);
  }
  return value;
}

function cleanBoolean(value, field) {
  if (typeof value !== 'boolean') throw fail(400, 'invalid_provider', `${field} must be true or false.`);
  return value;
}

// Accepts http(s) URLs without embedded credentials. The fetch layer enforces ports and addresses.
export function cleanSourceUrl(value) {
  if (typeof value !== 'string' || value.length === 0 || value.length > MAX_URL || /[\x00-\x20\x7f]/.test(value)) {
    throw fail(400, 'invalid_provider', 'Source URL must be an http or https address without spaces.');
  }
  let url;
  try { url = new URL(value); } catch { throw fail(400, 'invalid_provider', 'Source URL must be an http or https address.'); }
  if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password) {
    throw fail(400, 'invalid_provider', 'Source URL must be http or https without embedded credentials.');
  }
  return url.href;
}

function publicRecord(entry) {
  return {
    id: entry.id,
    name: entry.name,
    enabled: entry.enabled,
    playback: entry.playback,
    refreshHours: entry.refreshHours,
    sourceConfigured: entry.sourceConfigured,
    guideConfigured: entry.guideConfigured,
    createdAt: entry.createdAt,
    lastRefreshAt: entry.lastRefreshAt,
    lastError: entry.lastError,
  };
}

export function createProviderStore({ dir } = {}) {
  let queue = Promise.resolve();
  const serialise = (task) => {
    const next = queue.then(task, task);
    queue = next.catch(() => {});
    return next;
  };

  function requireDir() {
    if (!dir) throw fail(503, 'providers_unavailable', 'Provider storage is not configured.');
    return dir;
  }

  async function readIndex() {
    if (!dir) return [];
    let raw;
    try {
      raw = await readFile(join(dir, INDEX_NAME));
    } catch (error) {
      if (error?.code === 'ENOENT') return [];
      throw fail(503, 'providers_unavailable', 'Provider index could not be read.');
    }
    if (raw.length > MAX_INDEX_BYTES) throw fail(503, 'providers_unavailable', 'Provider index is too large.');
    let data;
    try { data = JSON.parse(raw.toString('utf8')); } catch { throw fail(503, 'providers_unavailable', 'Provider index is invalid.'); }
    if (data?.version !== 1 || !Array.isArray(data.providers)) {
      throw fail(503, 'providers_unavailable', 'Provider index is invalid.');
    }
    return data.providers.filter((entry) => isProviderId(entry?.id));
  }

  async function writeIndex(entries) {
    const target = requireDir();
    await mkdir(target, { recursive: true });
    const path = join(target, INDEX_NAME);
    const temporary = `${path}.${randomBytes(6).toString('hex')}.tmp`;
    await writeFile(temporary, JSON.stringify({ version: 1, providers: entries }, null, 2), { encoding: 'utf8' });
    await rename(temporary, path);
  }

  async function writeSource(id, source) {
    const target = requireDir();
    await mkdir(target, { recursive: true });
    const path = join(target, `${id}.source.json`);
    const temporary = `${path}.${randomBytes(6).toString('hex')}.tmp`;
    await writeFile(temporary, JSON.stringify(source), { encoding: 'utf8', mode: 0o600 });
    await rename(temporary, path);
  }

  async function readSource(id) {
    if (!dir) return null;
    try {
      const raw = await readFile(join(dir, `${id}.source.json`));
      if (raw.length > MAX_SOURCE_BYTES) return null;
      const data = JSON.parse(raw.toString('utf8'));
      return {
        playlistUrl: typeof data?.playlistUrl === 'string' ? data.playlistUrl : null,
        guideUrl: typeof data?.guideUrl === 'string' ? data.guideUrl : null,
      };
    } catch {
      return null;
    }
  }

  return {
    // Public records: source URLs are never included.
    list() {
      return serialise(async () => (await readIndex()).map(publicRecord));
    },

    get(id) {
      return serialise(async () => {
        const entry = (await readIndex()).find((item) => item.id === id);
        return entry ? publicRecord(entry) : null;
      });
    },

    // Internal use by refresh and the guide service.
    entries() {
      return serialise(() => readIndex());
    },

    sourceFor(id) {
      return serialise(() => readSource(id));
    },

    snapshotPath(id) {
      if (!dir || !isProviderId(id)) return null;
      return join(dir, `${id}.json`);
    },

    // Public tvg-id list written on each successful refresh, read by the offline guide builder.
    idsPath(id) {
      if (!dir || !isProviderId(id)) return null;
      return join(dir, `${id}.ids.json`);
    },

    create(input = {}) {
      return serialise(async () => {
        requireDir();
        const entries = await readIndex();
        if (entries.length >= MAX_PROVIDERS) throw fail(409, 'provider_limit', 'Provider limit reached.');
        const name = cleanName(input.name);
        const playback = input.playback === undefined ? false : cleanBoolean(input.playback, 'playback');
        const refreshHours = input.refreshHours === undefined ? DEFAULT_REFRESH_HOURS : cleanRefreshHours(input.refreshHours);
        const playlistUrl = input.playlistUrl === undefined || input.playlistUrl === null ? null : cleanSourceUrl(input.playlistUrl);
        const guideUrl = input.guideUrl === undefined || input.guideUrl === null ? null : cleanSourceUrl(input.guideUrl);
        let id;
        do { id = randomBytes(4).toString('hex'); } while (entries.some((item) => item.id === id));
        const entry = {
          id,
          name,
          enabled: true,
          playback,
          refreshHours,
          sourceConfigured: Boolean(playlistUrl),
          guideConfigured: Boolean(guideUrl),
          createdAt: new Date().toISOString(),
          lastRefreshAt: null,
          lastError: null,
        };
        if (playlistUrl || guideUrl) await writeSource(id, { playlistUrl, guideUrl });
        await writeIndex([...entries, entry]);
        return publicRecord(entry);
      });
    },

    update(id, patch = {}) {
      return serialise(async () => {
        requireDir();
        const entries = await readIndex();
        const index = entries.findIndex((item) => item.id === id);
        if (index < 0) return null;
        const entry = { ...entries[index] };
        if (patch.name !== undefined) entry.name = cleanName(patch.name);
        if (patch.enabled !== undefined) entry.enabled = cleanBoolean(patch.enabled, 'enabled');
        if (patch.playback !== undefined) entry.playback = cleanBoolean(patch.playback, 'playback');
        if (patch.refreshHours !== undefined) entry.refreshHours = cleanRefreshHours(patch.refreshHours);
        if (patch.playlistUrl !== undefined || patch.guideUrl !== undefined) {
          const current = (await readSource(id)) ?? { playlistUrl: null, guideUrl: null };
          const next = {
            playlistUrl: patch.playlistUrl === undefined ? current.playlistUrl
              : patch.playlistUrl === null ? null : cleanSourceUrl(patch.playlistUrl),
            guideUrl: patch.guideUrl === undefined ? current.guideUrl
              : patch.guideUrl === null ? null : cleanSourceUrl(patch.guideUrl),
          };
          await writeSource(id, next);
          entry.sourceConfigured = Boolean(next.playlistUrl);
          entry.guideConfigured = Boolean(next.guideUrl);
        }
        const updated = [...entries];
        updated[index] = entry;
        await writeIndex(updated);
        return publicRecord(entry);
      });
    },

    recordRefresh(id, { at, error }) {
      return serialise(async () => {
        const entries = await readIndex();
        const index = entries.findIndex((item) => item.id === id);
        if (index < 0) return;
        const updated = [...entries];
        updated[index] = { ...entries[index], lastRefreshAt: at, lastError: error ?? null };
        await writeIndex(updated);
      });
    },

    remove(id) {
      return serialise(async () => {
        requireDir();
        const entries = await readIndex();
        if (!entries.some((item) => item.id === id)) return false;
        await writeIndex(entries.filter((item) => item.id !== id));
        await rm(join(dir, `${id}.source.json`), { force: true });
        await rm(join(dir, `${id}.json`), { force: true });
        await rm(join(dir, `${id}.ids.json`), { force: true });
        return true;
      });
    },
  };
}

export const providerDefaults = Object.freeze({
  MIN_REFRESH_HOURS, MAX_REFRESH_HOURS, DEFAULT_REFRESH_HOURS, MAX_PROVIDERS,
});
