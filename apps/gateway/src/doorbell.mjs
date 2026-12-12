import crypto from 'node:crypto';
import { DEFAULT_DOORBELL_MAX_STREAM_SECONDS, DEFAULT_DOORBELL_MODE } from './config.mjs';

const DOORBELL_MODEL = 'Eufy Video Doorbell C31 (T8223)';
const DEFAULT_WAKE_DELAY_MS = 250;
const RING_AUTO_CLEAR_MS = 20000;
const SSE_HEARTBEAT_MS = 25000;

/**
 * Creates a bounded, single-flight Eufy C31 doorbell controller with mock provider & SSE fan-out.
 * @param {{ mode?: 'mock' | 'eufy', maxStreamSeconds?: number, wakeDelayMs?: number }} [options]
 */
export function createDoorbellController(options = {}) {
  const mode = options.mode ?? DEFAULT_DOORBELL_MODE;
  const maxStreamSeconds = options.maxStreamSeconds ?? DEFAULT_DOORBELL_MAX_STREAM_SECONDS;
  const wakeDelayMs = options.wakeDelayMs ?? DEFAULT_WAKE_DELAY_MS;

  /** @type {'sleeping' | 'waking' | 'live' | 'ringing' | 'offline'} */
  let state = mode === 'mock' ? 'sleeping' : 'offline';
  let lastEvent = null;
  let activeSession = null;
  let pendingStart = null;
  let ttlTimer = null;
  let ringTimer = null;
  /** @type {Set<import('node:http').ServerResponse>} */
  const sseClients = new Set();

  function clearTtlTimer() {
    if (ttlTimer) {
      clearTimeout(ttlTimer);
      ttlTimer = null;
    }
  }

  function clearRingTimer() {
    if (ringTimer) {
      clearTimeout(ringTimer);
      ringTimer = null;
    }
  }

  function formatSession() {
    if (!activeSession) return null;
    const remainingSeconds = Math.max(
      0,
      Math.ceil((activeSession.expiresAtMs - Date.now()) / 1000),
    );
    return {
      sessionId: activeSession.sessionId,
      state,
      streamUrl: activeSession.streamUrl,
      protocol: activeSession.protocol,
      startedAt: activeSession.startedAt,
      expiresAt: activeSession.expiresAt,
      remainingSeconds,
    };
  }

  function getStatus() {
    return {
      model: DOORBELL_MODEL,
      mode,
      state,
      powerMode: 'wired_or_battery',
      batteryPercent: mode === 'mock' ? 86 : null,
      lastEvent,
      session: formatSession(),
    };
  }

  function broadcast(eventName, payload) {
    const chunk = `event: ${eventName}\ndata: ${JSON.stringify(payload)}\n\n`;
    for (const res of sseClients) {
      try {
        res.write(chunk);
      } catch {
        sseClients.delete(res);
      }
    }
  }

  function stopStream(reason = 'user_stopped') {
    clearTtlTimer();
    clearRingTimer();
    const previousSessionId = activeSession?.sessionId ?? null;
    activeSession = null;
    pendingStart = null;
    state = mode === 'mock' ? 'sleeping' : 'offline';
    const at = new Date().toISOString();
    lastEvent = { type: 'stream_stopped', reason, at };
    broadcast('stream_stopped', { sessionId: previousSessionId, reason, state, at });
    return { stopped: true, reason, state, sessionId: previousSessionId, at };
  }

  async function startStream() {
    if (mode !== 'mock') {
      return {
        error: {
          status: 501,
          code: 'eufy_provider_not_configured',
          message: 'Native Eufy C31 provider is planned for D3. Use mock mode for local testing.',
        },
      };
    }

    if (activeSession && state === 'live') {
      return { data: formatSession() };
    }
    if (pendingStart) {
      return pendingStart;
    }

    clearRingTimer();
    state = 'waking';
    const wakingAt = new Date().toISOString();
    lastEvent = { type: 'stream_waking', at: wakingAt };
    broadcast('stream_waking', { model: DOORBELL_MODEL, state, at: wakingAt });

    pendingStart = new Promise((resolve) => {
      const wakeTimer = setTimeout(() => {
        // If stopStream() ran while waking, abort activation cleanly.
        if (state !== 'waking') {
          pendingStart = null;
          resolve({ data: formatSession() ?? { sessionId: null, state, remainingSeconds: 0 } });
          return;
        }
        const nowMs = Date.now();
        const expiresAtMs = nowMs + maxStreamSeconds * 1000;
        const sessionId = `c31-${crypto.randomBytes(6).toString('hex')}`;
        activeSession = {
          sessionId,
          streamUrl: `/api/v1/doorbell/mock/feed?session=${sessionId}`,
          protocol: 'mock-live-stage',
          startedAt: new Date(nowMs).toISOString(),
          expiresAt: new Date(expiresAtMs).toISOString(),
          expiresAtMs,
        };
        state = 'live';
        lastEvent = { type: 'stream_live', sessionId, at: activeSession.startedAt };
        clearTtlTimer();
        ttlTimer = setTimeout(() => stopStream('ttl_expired'), maxStreamSeconds * 1000);
        ttlTimer.unref();

        const snapshot = formatSession();
        broadcast('stream_live', snapshot);
        pendingStart = null;
        resolve({ data: snapshot });
      }, wakeDelayMs);
      wakeTimer.unref();
    });

    return pendingStart;
  }

  function triggerMockRing() {
    if (mode !== 'mock') {
      return {
        error: {
          status: 409,
          code: 'mock_mode_only',
          message: 'Mock ring trigger is only available when NEXUS_DOORBELL_MODE=mock.',
        },
      };
    }
    const at = new Date().toISOString();
    if (state !== 'live' && state !== 'waking') {
      state = 'ringing';
      clearRingTimer();
      ringTimer = setTimeout(() => {
        if (state === 'ringing') {
          state = 'sleeping';
        }
      }, RING_AUTO_CLEAR_MS);
      ringTimer.unref();
    }
    const payload = {
      type: 'ring',
      model: DOORBELL_MODEL,
      state,
      at,
      message: 'Front Door Ringing — Press OK to View Live',
    };
    lastEvent = { type: 'ring', at };
    broadcast('ring', payload);
    return { data: payload };
  }

  /**
   * Subscribes an HTTP response to Server-Sent Events for doorbell notifications.
   * @param {import('node:http').IncomingMessage} req
   * @param {import('node:http').ServerResponse} res
   * @param {Record<string, string>} corsHeaders
   */
  function subscribeEvents(req, res, corsHeaders) {
    res.writeHead(200, {
      'Content-Type': 'text/event-stream; charset=utf-8',
      'Cache-Control': 'no-cache',
      Connection: 'keep-alive',
      'X-Content-Type-Options': 'nosniff',
      ...corsHeaders,
    });
    res.write(`event: status\ndata: ${JSON.stringify(getStatus())}\n\n`);
    sseClients.add(res);

    const heartbeat = setInterval(() => {
      try {
        res.write(': keepalive\n\n');
      } catch {
        clearInterval(heartbeat);
        sseClients.delete(res);
      }
    }, SSE_HEARTBEAT_MS);
    heartbeat.unref();

    const cleanup = () => {
      clearInterval(heartbeat);
      sseClients.delete(res);
    };
    req.on('close', cleanup);
    res.on('close', cleanup);
  }

  function dispose() {
    clearTtlTimer();
    clearRingTimer();
    for (const res of sseClients) {
      try {
        res.end();
      } catch {
        // Ignore already-closed sockets during shutdown.
      }
    }
    sseClients.clear();
  }

  return {
    getStatus,
    startStream,
    stopStream,
    triggerMockRing,
    subscribeEvents,
    dispose,
  };
}
