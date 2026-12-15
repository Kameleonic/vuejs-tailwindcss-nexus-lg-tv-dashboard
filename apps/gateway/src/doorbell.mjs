import crypto from 'node:crypto';
import { Readable } from 'node:stream';
import { parsePrivateUpstreamUrl, parsePrivateWsUrl } from './adapters.mjs';
import { DEFAULT_DOORBELL_MAX_STREAM_SECONDS, DEFAULT_DOORBELL_MODE } from './config.mjs';
import { sendError } from './http-response.mjs';
import { createEventHistory } from './event-history.mjs';

const DOORBELL_MODEL = 'Eufy Video Doorbell C31 (T8223)';
const DEFAULT_WAKE_DELAY_MS = 250;
const RING_AUTO_CLEAR_MS = 20000;
const SSE_HEARTBEAT_MS = 25000;
const WS_CONNECT_TIMEOUT_MS = 3000;
const EUFY_COMMAND_TIMEOUT_MS = 15000;
const FEED_CONNECT_TIMEOUT_MS = 5000;
const BATTERY_POLL_MS = 60000;
const BATTERY_READ_TIMEOUT_MS = 2000;

/**
 * Creates a bounded, single-flight Eufy C31 doorbell controller supporting both
 * mock mode and live eufy-security-ws + go2rtc bridge mode (D3).
 * @param {{
 *   mode?: 'mock' | 'eufy' | 'bridge',
 *   maxStreamSeconds?: number,
 *   wakeDelayMs?: number,
 *   eufyWsUrl?: string,
 *   eufyDeviceSerial?: string,
 *   go2rtcUrl?: string,
 *   go2rtcStream?: string,
 *   createWebSocket?: (url: string) => WebSocket,
 *   eufyCommandTimeoutMs?: number,
 *   eventHistory?: ReturnType<import('./event-history.mjs').createEventHistory>
 * }} [options]
 */
export function createDoorbellController(options = {}) {
  const mode = options.mode ?? DEFAULT_DOORBELL_MODE;
  const maxStreamSeconds = options.maxStreamSeconds ?? DEFAULT_DOORBELL_MAX_STREAM_SECONDS;
  const wakeDelayMs = options.wakeDelayMs ?? DEFAULT_WAKE_DELAY_MS;
  const eufyWsUrl = parsePrivateWsUrl(options.eufyWsUrl);
  const go2rtcUrl = parsePrivateUpstreamUrl(options.go2rtcUrl);
  const eufyDeviceSerial = options.eufyDeviceSerial;
  const go2rtcStream = options.go2rtcStream || 'doorbell_c31';
  const createWebSocket = options.createWebSocket ?? ((url) => new globalThis.WebSocket(url));
  const eufyCommandTimeoutMs = options.eufyCommandTimeoutMs ?? EUFY_COMMAND_TIMEOUT_MS;
  /** @type {Map<string, (msg: any) => void>} */
  const pendingEufyResults = new Map();

  const eufyConfigured = Boolean(mode === 'eufy' && eufyWsUrl && go2rtcUrl && eufyDeviceSerial);
  const bridgeConfigured = Boolean(mode === 'bridge' && go2rtcUrl);
  const idleState = () => (mode === 'mock' || eufyConfigured || bridgeConfigured ? 'sleeping' : 'offline');

  /** @type {'sleeping' | 'waking' | 'live' | 'ringing' | 'offline'} */
  let state = idleState();
  let lastEvent = null;
  const eventHistory = options.eventHistory ?? createEventHistory();

  /** Sets the last event shown in status and appends it to the persisted history. */
  function recordEvent(event) {
    lastEvent = event;
    eventHistory.record(event);
  }
  let activeSession = null;
  let pendingStart = null;
  let ttlTimer = null;
  let ringTimer = null;
  let eufySocket = null;
  let disposed = false;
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

  // Bridge mode: the bridge reads the C31's battery and serves it on /api/battery. The gateway
  // polls that endpoint in the background and reports the last good reading; null when unknown.
  let batteryPercent = null;
  let batteryCharging = null;
  let batteryUpdatedAt = null;
  let batteryTimer = null;

  async function refreshBattery(fetchImpl = globalThis.fetch) {
    if (mode !== 'bridge' || !go2rtcUrl || typeof fetchImpl !== 'function') return;
    try {
      const res = await fetchImpl(new URL('/api/battery', go2rtcUrl).toString(), {
        headers: { Accept: 'application/json' },
        signal: AbortSignal.timeout(BATTERY_READ_TIMEOUT_MS),
      });
      if (!res.ok) throw new Error('battery_http_status');
      const body = await res.json();
      const percent = body?.percent;
      if (Number.isInteger(percent) && percent >= 0 && percent <= 100) {
        batteryPercent = percent;
        batteryCharging = typeof body.charging === 'boolean' ? body.charging : null;
        batteryUpdatedAt = typeof body.updatedAt === 'string' ? body.updatedAt : new Date().toISOString();
      } else {
        batteryPercent = null;
        batteryCharging = null;
      }
    } catch {
      // Bridge down or slow: report unknown rather than the last value.
      batteryPercent = null;
      batteryCharging = null;
    }
  }

  if (mode === 'bridge' && go2rtcUrl) {
    void refreshBattery();
    batteryTimer = setInterval(() => void refreshBattery(), BATTERY_POLL_MS);
    batteryTimer.unref?.();
  }

  function getStatus() {
    return {
      model: DOORBELL_MODEL,
      mode,
      state,
      powerMode: 'wired_or_battery',
      batteryPercent: mode === 'mock' ? 86 : batteryPercent,
      batteryCharging: mode === 'bridge' ? batteryCharging : null,
      batteryUpdatedAt: mode === 'bridge' ? batteryUpdatedAt : null,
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

  function emitRing(sourceMessage = 'Front Door Ringing — Press OK to View Live') {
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
      message: sourceMessage,
    };
    recordEvent({ type: 'ring', at, message: sourceMessage });
    broadcast('ring', payload);
    return payload;
  }

  function sendEufyCommand(ws, command, extra = {}) {
    if (!ws || ws.readyState !== 1) return;
    const messageId = `nexus-${crypto.randomBytes(4).toString('hex')}`;
    ws.send(JSON.stringify({ messageId, command, ...extra }));
  }

  /**
   * Sends a command and resolves with the bridge's result message. Rejects if the socket is closed
   * or the bridge does not answer in time, so a failed start is never reported as live.
   */
  function sendEufyCommandAwait(ws, command, extra = {}) {
    return new Promise((resolve, reject) => {
      if (!ws || ws.readyState !== 1) return reject(new Error('eufy_ws_closed'));
      const messageId = `nexus-${crypto.randomBytes(4).toString('hex')}`;
      const timer = setTimeout(() => {
        pendingEufyResults.delete(messageId);
        reject(new Error('eufy_command_timeout'));
      }, eufyCommandTimeoutMs);
      timer.unref?.();
      pendingEufyResults.set(messageId, (msg) => {
        clearTimeout(timer);
        pendingEufyResults.delete(messageId);
        resolve(msg);
      });
      ws.send(JSON.stringify({ messageId, command, ...extra }));
    });
  }

  function handleEufyMessage(rawData) {
    let msg;
    try {
      msg = JSON.parse(typeof rawData === 'string' ? rawData : String(rawData));
    } catch {
      return;
    }
    if (msg?.type === 'result' && pendingEufyResults.has(msg.messageId)) {
      pendingEufyResults.get(msg.messageId)(msg);
      return;
    }
    if (msg?.type !== 'event' || msg?.event?.source !== 'device') return;
    if (eufyDeviceSerial && msg.event.serialNumber && msg.event.serialNumber !== eufyDeviceSerial) {
      return;
    }
    const evName = String(msg.event.event ?? '').toLowerCase();
    if (evName === 'rings' || evName === 'ring') {
      emitRing('Front Door Ringing — Press OK to View Live');
    } else if (evName === 'motion detected' || evName === 'motion_detected') {
      const at = new Date().toISOString();
      recordEvent({ type: 'motion', at });
      broadcast('motion', { type: 'motion', model: DOORBELL_MODEL, at });
    }
  }

  function ensureEufySocket() {
    if (eufySocket && eufySocket.readyState === 1) {
      return Promise.resolve(eufySocket);
    }
    return new Promise((resolve, reject) => {
      let settled = false;
      const ws = createWebSocket(eufyWsUrl.toString());
      eufySocket = ws;

      const timer = setTimeout(() => {
        if (settled) return;
        settled = true;
        try {
          ws.close();
        } catch {
          // Ignore close errors.
        }
        reject(new Error('eufy_ws_timeout'));
      }, WS_CONNECT_TIMEOUT_MS);
      timer.unref();

      const onOpen = () => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        sendEufyCommand(ws, 'start_listening');
        resolve(ws);
      };

      const onError = () => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        reject(new Error('eufy_ws_error'));
      };

      const onClose = () => {
        if (eufySocket === ws) eufySocket = null;
      };

      const onMessage = (event) => {
        handleEufyMessage(event?.data ?? event);
      };

      if (typeof ws.addEventListener === 'function') {
        ws.addEventListener('open', onOpen);
        ws.addEventListener('error', onError);
        ws.addEventListener('close', onClose);
        ws.addEventListener('message', onMessage);
      } else {
        ws.onopen = onOpen;
        ws.onerror = onError;
        ws.onclose = onClose;
        ws.onmessage = onMessage;
      }

      if (ws.readyState === 1) {
        onOpen();
      }
    });
  }

  function activateSession({ upstreamUrl, protocol }) {
    const nowMs = Date.now();
    const expiresAtMs = nowMs + maxStreamSeconds * 1000;
    const sessionId = `c31-${crypto.randomBytes(6).toString('hex')}`;
    activeSession = {
      sessionId,
      streamUrl: `/api/v1/doorbell/feed/${sessionId}`,
      upstreamUrl: upstreamUrl ?? null,
      abortController: new AbortController(),
      protocol,
      startedAt: new Date(nowMs).toISOString(),
      expiresAt: new Date(expiresAtMs).toISOString(),
      expiresAtMs,
    };
    state = 'live';
    recordEvent({ type: 'stream_live', sessionId, at: activeSession.startedAt });
    clearTtlTimer();
    ttlTimer = setTimeout(() => stopStream('ttl_expired'), maxStreamSeconds * 1000);
    ttlTimer.unref();

    const snapshot = formatSession();
    broadcast('stream_live', snapshot);
    return snapshot;
  }

  function stopStream(reason = 'user_stopped') {
    clearTtlTimer();
    clearRingTimer();
    const previousSessionId = activeSession?.sessionId ?? null;
    activeSession?.abortController?.abort();
    activeSession = null;
    pendingStart = null;
    if (mode === 'eufy' && eufySocket && eufySocket.readyState === 1 && eufyDeviceSerial) {
      try {
        sendEufyCommand(eufySocket, 'device.stop_livestream', { serialNumber: eufyDeviceSerial });
      } catch {
        // Best-effort stop command.
      }
    }
    state = idleState();
    const at = new Date().toISOString();
    recordEvent({ type: 'stream_stopped', reason, at });
    broadcast('stream_stopped', { sessionId: previousSessionId, reason, state, at });
    return { stopped: true, reason, state, sessionId: previousSessionId, at };
  }

  async function startStream() {
    if (mode === 'eufy' && !eufyConfigured) {
      return {
        error: {
          status: 503,
          code: 'eufy_provider_not_configured',
          message:
            'Configure private NEXUS_EUFY_WS_URL, NEXUS_EUFY_DEVICE_SERIAL, and NEXUS_GO2RTC_URL to enable live Eufy mode.',
        },
      };
    }
    if (mode === 'bridge' && !bridgeConfigured) {
      return {
        error: {
          status: 503,
          code: 'bridge_not_configured',
          message: 'Configure a private NEXUS_GO2RTC_URL to enable bridge mode.',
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
    recordEvent({ type: 'stream_waking', at: wakingAt });
    broadcast('stream_waking', { model: DOORBELL_MODEL, state, at: wakingAt });

    if (mode === 'bridge') {
      // The bridge answers the feed request immediately and holds the camera warm-up itself.
      const upstreamUrl = new URL(
        `/api/stream.mp4?src=${encodeURIComponent(go2rtcStream)}`,
        go2rtcUrl,
      ).toString();
      return { data: activateSession({ upstreamUrl, protocol: 'mse-mp4' }) };
    }

    if (mode === 'eufy') {
      pendingStart = (async () => {
        try {
          const ws = await ensureEufySocket();
          if (state !== 'waking' || disposed) {
            return { data: formatSession() ?? { sessionId: null, state, remainingSeconds: 0 } };
          }
          let reply;
          try {
            reply = await sendEufyCommandAwait(ws, 'device.start_livestream', { serialNumber: eufyDeviceSerial });
          } catch {
            reply = null;
          }
          if (state !== 'waking' || disposed) {
            return { data: formatSession() ?? { sessionId: null, state, remainingSeconds: 0 } };
          }
          if (!reply?.success) {
            // The bridge is reachable but did not start the camera stream. Do not report LIVE.
            state = idleState();
            const at = new Date().toISOString();
            broadcast('stream_stopped', { sessionId: null, reason: 'eufy_start_failed', state, at });
            return {
              error: {
                status: 502,
                code: 'eufy_livestream_failed',
                message: 'The C31 did not start a live stream. Check the bridge login and the device, then try again.',
              },
            };
          }
          const upstreamUrl = new URL(
            `/api/stream.mp4?src=${encodeURIComponent(go2rtcStream)}`,
            go2rtcUrl,
          ).toString();
          return { data: activateSession({ upstreamUrl, protocol: 'mse-mp4' }) };
        } catch {
          state = 'offline';
          return {
            error: {
              status: 502,
              code: 'eufy_bridge_unreachable',
              message: 'Could not reach local eufy-security-ws bridge.',
            },
          };
        } finally {
          pendingStart = null;
        }
      })();
      return pendingStart;
    }

    pendingStart = new Promise((resolve) => {
      const wakeTimer = setTimeout(() => {
        if (state !== 'waking' || disposed) {
          pendingStart = null;
          resolve({ data: formatSession() ?? { sessionId: null, state, remainingSeconds: 0 } });
          return;
        }
        const snapshot = activateSession({
          upstreamUrl: null,
          protocol: 'mock-live-stage',
        });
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
    return { data: emitRing('Front Door Ringing — Press OK to View Live') };
  }

  /**
   * Streams the private bridge feed through an authenticated, opaque gateway path.
   * The upstream URL never leaves this process; only generic errors are returned.
   * @param {string} sessionId
   * @param {import('node:http').IncomingMessage} req
   * @param {import('node:http').ServerResponse} res
   * @param {Record<string, string>} corsHeaders
   * @param {{ fetchImpl?: typeof fetch, connectTimeoutMs?: number }} [options]
   */
  function streamFeed(sessionId, req, res, corsHeaders, options = {}) {
    const fetchImpl = options.fetchImpl ?? globalThis.fetch;
    const session = activeSession;
    if (
      !session ||
      session.sessionId !== sessionId ||
      state !== 'live' ||
      Date.now() >= session.expiresAtMs
    ) {
      sendError(res, 404, 'not_found', 'Live feed not found or expired.', corsHeaders);
      return;
    }
    if (!session.upstreamUrl) {
      sendError(res, 503, 'no_live_feed', 'No live feed is available for this session.', corsHeaders);
      return;
    }

    const controller = new AbortController();
    let settled = false;
    let timedOut = false;
    const stop = () => {
      if (settled) return;
      settled = true;
      controller.abort();
    };
    const onSessionEnd = () => stop();
    session.abortController.signal.addEventListener('abort', onSessionEnd, { once: true });
    req.once('close', stop);
    res.once('close', stop);
    res.once('close', () => session.abortController.signal.removeEventListener('abort', onSessionEnd));
    const connectTimer = setTimeout(() => {
      timedOut = true;
      stop();
    }, options.connectTimeoutMs ?? FEED_CONNECT_TIMEOUT_MS);
    connectTimer.unref?.();

    void (async () => {
      let upstream;
      try {
        upstream = await fetchImpl(session.upstreamUrl, {
          signal: controller.signal,
          headers: { Accept: 'video/mp4' },
        });
      } catch {
        clearTimeout(connectTimer);
        // A connect timeout must still answer the client (unlike a real disconnect).
        if ((timedOut || !settled) && !res.headersSent && !res.destroyed) {
          sendError(res, 502, 'upstream_unreachable', 'Could not reach the local doorbell bridge.', corsHeaders);
        }
        return;
      }
      clearTimeout(connectTimer);
      const contentType = upstream.headers?.get?.('content-type') ?? '';
      if (!upstream.ok || !contentType.startsWith('video/') || !upstream.body) {
        try { upstream.body?.cancel?.(); } catch { /* Ignore cancellation errors. */ }
        if (!settled && !res.headersSent) {
          sendError(res, 502, 'upstream_unreachable', 'Could not reach the local doorbell bridge.', corsHeaders);
        }
        return;
      }
      if (settled || res.destroyed) {
        try { upstream.body.cancel(); } catch { /* Ignore cancellation errors. */ }
        return;
      }

      res.writeHead(200, {
        'Content-Type': 'video/mp4',
        'Cache-Control': 'no-store',
        'X-Content-Type-Options': 'nosniff',
        ...corsHeaders,
      });
      const stream = Readable.fromWeb(upstream.body);
      stream.on('error', () => {
        if (!res.destroyed) res.destroy();
      });
      res.once('close', () => {
        controller.abort();
        try { stream.destroy(); } catch { /* Ignore already-closed streams. */ }
      });
      stream.pipe(res);
    })().catch(() => {
      clearTimeout(connectTimer);
      if (!res.headersSent && !res.destroyed) {
        sendError(res, 502, 'upstream_unreachable', 'Could not reach the local doorbell bridge.', corsHeaders);
      } else if (!res.destroyed) {
        res.destroy();
      }
    });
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
    disposed = true;
    clearTtlTimer();
    clearRingTimer();
    clearInterval(batteryTimer);
    activeSession?.abortController?.abort();
    activeSession = null;
    if (eufySocket) {
      try {
        eufySocket.close();
      } catch {
        // Ignore close errors.
      }
      eufySocket = null;
    }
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
    getHistory: (query) => eventHistory.list(query),
    startStream,
    stopStream,
    triggerMockRing,
    subscribeEvents,
    streamFeed,
    dispose,
  };
}
