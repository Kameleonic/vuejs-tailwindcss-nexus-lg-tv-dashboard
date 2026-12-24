import fs from 'node:fs';
import path from 'node:path';

export const HISTORY_RETENTION_DAYS = 30;
export const HISTORY_MAX_EVENTS = 5000;
const DAY_MS = 24 * 60 * 60 * 1000;

/** Range keys the history route accepts. `today` starts at local midnight. */
export const HISTORY_RANGES = ['today', '7d', '30d'];

/**
 * Doorbell event log. Entries are kept in memory and, when a file path is given, appended as
 * JSON lines so history survives a gateway restart. Only event type, time and short
 * non-secret detail are stored: never tokens, stream URLs or device serials.
 *
 * @param {{ filePath?: string, maxEvents?: number, retentionDays?: number, now?: () => number }} [options]
 */
export function createEventHistory(options = {}) {
  const filePath = options.filePath ?? null;
  const maxEvents = options.maxEvents ?? HISTORY_MAX_EVENTS;
  const retentionMs = (options.retentionDays ?? HISTORY_RETENTION_DAYS) * DAY_MS;
  const now = options.now ?? (() => Date.now());
  /** @type {Array<{ id: string, type: string, at: string, reason?: string, sessionId?: string, message?: string }>} */
  let entries = [];

  function load() {
    if (!filePath || !fs.existsSync(filePath)) return;
    let text;
    try {
      text = fs.readFileSync(filePath, 'utf8');
    } catch (error) {
      // Leave the file as it is: it may only be locked, and new events are still appended to it.
      console.warn(`Nexus doorbell history could not be read (${error?.code ?? 'unknown error'}); starting without it.`);
      return;
    }
    const cutoff = now() - retentionMs;
    const kept = [];
    let dropped = false;
    for (const line of text.split('\n')) {
      if (!line.trim()) continue;
      try {
        const item = JSON.parse(line);
        const atMs = Date.parse(item?.at);
        if (typeof item?.type !== 'string' || Number.isNaN(atMs)) {
          dropped = true;
          continue;
        }
        if (atMs < cutoff) {
          dropped = true;
          continue;
        }
        kept.push(item);
      } catch {
        dropped = true;
      }
    }
    entries = kept.slice(-maxEvents);
    if (!dropped && entries.length === kept.length) return;
    try {
      rewrite();
    } catch (error) {
      console.warn(`Nexus doorbell history could not be tidied (${error?.code ?? 'unknown error'}); it will be tried again at the next start.`);
    }
  }

  function rewrite() {
    if (!filePath) return;
    fs.mkdirSync(path.dirname(filePath), { recursive: true });
    const tmp = `${filePath}.tmp`;
    fs.writeFileSync(tmp, entries.map((e) => JSON.stringify(e)).join('\n') + (entries.length ? '\n' : ''), 'utf8');
    fs.renameSync(tmp, filePath);
  }

  /**
   * @param {{ type: string, at: string, reason?: string, sessionId?: string, message?: string }} event
   */
  function record(event) {
    const entry = { id: `${Date.parse(event.at)}-${entries.length}-${Math.random().toString(36).slice(2, 8)}`, ...event };
    entries.push(entry);
    if (entries.length > maxEvents) entries = entries.slice(-maxEvents);
    if (filePath) {
      try {
        fs.mkdirSync(path.dirname(filePath), { recursive: true });
        fs.appendFileSync(filePath, JSON.stringify(entry) + '\n', 'utf8');
      } catch {
        // History is best-effort: a failed write must not break the live doorbell path.
      }
    }
    return entry;
  }

  /**
   * Newest-first events since the start of a range.
   * @param {{ range?: string, limit?: number }} query
   */
  function list({ range = 'today', limit = 200 } = {}) {
    const since = rangeStartMs(range, now());
    const cap = Math.min(Math.max(1, Math.trunc(limit)), 1000);
    const matching = entries.filter((e) => Date.parse(e.at) >= since);
    return {
      range,
      since: new Date(since).toISOString(),
      total: matching.length,
      events: matching.slice(-cap).reverse(),
    };
  }

  load();
  return { record, list };
}

/**
 * Start of a history range in ms. `today` is local midnight; `7d` and `30d` are rolling windows.
 * @param {string} range
 * @param {number} nowMs
 */
export function rangeStartMs(range, nowMs) {
  if (range === '7d') return nowMs - 7 * DAY_MS;
  if (range === '30d') return nowMs - 30 * DAY_MS;
  const midnight = new Date(nowMs);
  midnight.setHours(0, 0, 0, 0);
  return midnight.getTime();
}
