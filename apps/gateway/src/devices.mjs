const STATES_URL = 'http://127.0.0.1:8123/api/states/';
const POLL_WINDOW_MS = 10_000;
const STALE_MS = 120_000;
const MAX_BODY_BYTES = 32_768;
const MAX_DEVICES = 16;
const DEVICE_ID = /^[a-z0-9][a-z0-9_-]{0,63}$/;
const ENTITY_ID = /^[a-z][a-z0-9_]*\.[a-z0-9_]+$/;
const ISO_TIMESTAMP = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:\d{2})$/;
const UNKNOWN_STATES = new Set(['unknown', 'unavailable']);
const COMPLETE_STATES = new Set(['complete', 'completed', 'cycle_complete', 'cycle_completed', 'end', 'finished']);
const EMPTY_ATTRIBUTES = Object.freeze({ programme: null, phase: null, remaining_min: null, door_locked: null, error: null });
const FIELDS = ['state', ...Object.keys(EMPTY_ATTRIBUTES)];

function cleanLabel(value) {
  if (typeof value !== 'string') return null;
  const text = value.trim();
  return /^[\p{L}\p{M}\p{N} .,'’()°%_+–-]{1,80}$/u.test(text) ? text : null;
}

function readDevice(raw) {
  if (!raw || !DEVICE_ID.test(raw.id ?? '') || !DEVICE_ID.test(raw.kind ?? '')
    || typeof raw.id !== 'string' || typeof raw.kind !== 'string' || !cleanLabel(raw.name)) return null;
  const entities = {};
  for (const field of FIELDS) {
    const entity = raw.entities?.[field];
    if (entity === undefined && field !== 'state') continue;
    if (typeof entity !== 'string' || entity.length > 128 || !ENTITY_ID.test(entity)) return null;
    entities[field] = entity;
  }
  return { id: raw.id, kind: raw.kind, name: cleanLabel(raw.name), room: cleanLabel(raw.room), entities };
}

function readDevices(raw) {
  if (!raw || raw.length > 32_768) return [];
  try {
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed) || parsed.length > MAX_DEVICES) return [];
    const devices = parsed.map(readDevice);
    if (devices.some((device) => !device)) return [];
    return new Set(devices.map(({ id }) => id)).size === devices.length ? devices : [];
  } catch {
    return [];
  }
}

async function readResponse(response) {
  let size = 0;
  const chunks = [];
  for await (const chunk of response.body ?? []) {
    size += chunk.byteLength;
    if (size > MAX_BODY_BYTES) return null;
    chunks.push(chunk);
  }
  return JSON.parse(Buffer.concat(chunks).toString('utf8'));
}

async function readEntity(entity, options) {
  const { fetchImpl, signal, token, now } = options;
  try {
    const response = await fetchImpl(`${STATES_URL}${entity}`, {
      method: 'GET', redirect: 'error', signal,
      headers: { Accept: 'application/json', Authorization: `Bearer ${token}` },
    });
    if (!response.ok) {
      await response.body?.cancel();
      return null;
    }
    const body = await readResponse(response);
    const label = cleanLabel(body?.state);
    if (body?.entity_id !== entity || !label || UNKNOWN_STATES.has(label.toLowerCase())) return null;
    const reported = body.last_reported ?? body.last_updated;
    if (typeof reported !== 'string' || !ISO_TIMESTAMP.test(reported)) return null;
    const timestamp = Date.parse(reported);
    if (!Number.isFinite(timestamp) || timestamp > now + 5_000) return null;
    return { label, timestamp: Math.min(now, timestamp) };
  } catch {
    return null;
  }
}

function getMinutes(label) {
  if (!label || !/^\d{1,4}(?:\.\d{1,2})?$/.test(label)) return null;
  return Math.ceil(Number(label));
}

function getDoorLock(label) {
  if (label === 'on' || label === 'locked' || label === 'true') return true;
  if (label === 'off' || label === 'unlocked' || label === 'false') return false;
  return null;
}

function toDevice({ id, name, kind, room, entities }, samples, lastSeen, now) {
  const primary = samples.get(entities.state);
  if (primary) lastSeen.set(id, Math.max(primary.timestamp, lastSeen.get(id) ?? 0));
  const updated = lastSeen.get(id);
  const stale = !primary || now - primary.timestamp >= STALE_MS;
  const { label } = primary ?? {};
  const key = label?.toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '');
  function read(field) {
    const sample = samples.get(entities[field]);
    return sample && now - sample.timestamp < STALE_MS ? sample.label : null;
  }
  return {
    id, name, kind, room, online: Boolean(primary), stale,
    state: stale || !key ? 'unknown' : COMPLETE_STATES.has(key) ? 'finished' : key,
    updated_at: updated === undefined ? null : new Date(updated).toISOString(),
    attributes: stale ? { ...EMPTY_ATTRIBUTES } : {
      programme: read('programme'), phase: read('phase'), remaining_min: getMinutes(read('remaining_min')),
      door_locked: getDoorLock(read('door_locked')?.toLowerCase()), error: read('error'),
    },
  };
}

export function createDeviceService({ env = process.env, fetchImpl = globalThis.fetch, now = Date.now, timeoutMs = 1_000 } = {}) {
  const devices = readDevices(env.NEXUS_IOT_DEVICES_JSON);
  const token = env.NEXUS_HOME_ASSISTANT_TOKEN?.trim();
  const configured = Boolean(devices.length && token && /^[\x21-\x7e]+$/.test(token));
  const entityIds = [...new Set(devices.flatMap(({ entities }) => Object.values(entities)))];
  const lastSeen = new Map();
  let samples = new Map();
  let nextPollAt = -Infinity;
  let inFlight;

  async function poll() {
    const signal = AbortSignal.timeout(timeoutMs);
    const options = { fetchImpl, signal, token, now: now() };
    samples = new Map(await Promise.all(entityIds.map(async (id) => [id, await readEntity(id, options)])));
    nextPollAt = now() + POLL_WINDOW_MS;
  }

  return {
    async list() {
      if (!configured) return { configured, devices: [] };
      if (now() >= nextPollAt) {
        inFlight ??= poll().finally(() => { inFlight = undefined; });
        await inFlight;
      }
      const checkedAt = now();
      return { configured, devices: devices.map((device) => toDevice(device, samples, lastSeen, checkedAt)) };
    },
  };
}
