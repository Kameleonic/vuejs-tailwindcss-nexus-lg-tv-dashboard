import http from 'node:http';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { createIptvService } from './iptv.mjs';
import { createProviderStore } from './iptv-store.mjs';
import { startRefreshScheduler } from './iptv-refresh.mjs';
import { createPairingAuth } from './auth.mjs';
import {
  GATEWAY_HOST,
  isLanAuthRequired,
  readAuthStorePath,
  readDoorbellConfig,
  readGatewayHost,
} from './config.mjs';
import { createDoorbellController } from './doorbell.mjs';
import { createDeviceService } from './devices.mjs';
import { createEventHistory } from './event-history.mjs';
import { createGamingService } from './gaming.mjs';
import { redactForLog, sendError } from './http-response.mjs';
import { createMediaLibrary } from './library.mjs';
import { createMissionMetrics } from './mission-metrics.mjs';
import { createWeatherService } from './weather.mjs';
import { createRequestHandler } from './routes.mjs';

/**
 * @param {{
 *   env?: Record<string, string | undefined>,
 *   fetchImpl?: typeof fetch,
 *   adapterTimeoutMs?: number,
 *   wakeDelayMs?: number,
 *   maxStreamSeconds?: number,
 *   createWebSocket?: (url: string) => WebSocket,
 *   isLoopbackCheck?: (req: import('node:http').IncomingMessage) => boolean,
 *   lanAuthRequired?: boolean,
 *   authStorePath?: string
 * }} [options]
 * @returns {import('node:http').Server}
 */
export function createGatewayServer(options = {}) {
  const env = options.env ?? process.env;
  const host = readGatewayHost(env);
  const lanAuthRequired = options.lanAuthRequired ?? isLanAuthRequired(env, host);
  const storePath = options.authStorePath ?? readAuthStorePath(env);
  const auth = createPairingAuth({ lanAuthRequired, storePath });
  const doorbellConfig = readDoorbellConfig(env);
  if (doorbellConfig.mode === 'invalid') {
    console.warn('NEXUS_DOORBELL_MODE must be mock, eufy or bridge. The doorbell is off until it is corrected.');
  }
  const eventHistory = options.eventHistory ?? createEventHistory({ filePath: options.eventHistoryPath ?? null });
  const doorbell = createDoorbellController({
    ...doorbellConfig,
    eventHistory,
    maxStreamSeconds: options.maxStreamSeconds ?? doorbellConfig.maxStreamSeconds,
    wakeDelayMs: options.wakeDelayMs,
    createWebSocket: options.createWebSocket,
    eufyCommandTimeoutMs: options.eufyCommandTimeoutMs,
    ringAlertGraceMs: options.ringAlertGraceMs,
    feedConnectTimeoutMs: options.feedConnectTimeoutMs,
    feedFirstByteTimeoutMs: options.feedFirstByteTimeoutMs,
    feedStallTimeoutMs: options.feedStallTimeoutMs,
  });
  const iptvStore = createProviderStore({
    dir: env.NEXUS_IPTV_DIR?.trim() || join(homedir(), '.nexus-tv', 'iptv'),
  });
  const library = createMediaLibrary({ mediaRoot: env.NEXUS_MEDIA_ROOT });
  const weather = createWeatherService({ env, fetchImpl: options.fetchImpl, timeoutMs: 5000 });
  const missionMetrics = createMissionMetrics();

  const handleRequest = createRequestHandler({
    env,
    fetchImpl: options.fetchImpl,
    adapterTimeoutMs: options.adapterTimeoutMs,
    doorbell,
    library,
    auth,
    weather,
    devices: createDeviceService({ env, fetchImpl: options.fetchImpl }),
    missionMetrics,
    iptv: createIptvService({
      legacyFile: env.NEXUS_IPTV_FILE?.trim() || join(homedir(), '.nexus-tv', 'iptv.json'),
      store: iptvStore,
    }),
    iptvStore,
    gaming: options.gaming ?? createGamingService({ env, fetchImpl: options.fetchImpl }),
    logoFetchImpl: options.logoFetchImpl,
    isLoopbackCheck: options.isLoopbackCheck,
  });

  const server = http.createServer((req, res) => {
    Promise.resolve(handleRequest(req, res)).catch((error) => {
      console.error('Nexus gateway request failed:', redactForLog(error));
      if (res.headersSent) {
        res.destroy();
        return;
      }
      sendError(res, 500, 'internal_error', 'The gateway could not process the request.');
    });
  });

  // Scheduled provider refresh. The timer is unref'd so it never keeps a test or CLI process alive.
  const stopIptvRefresh = options.iptvRefresh === false || env.NEXUS_IPTV_REFRESH === 'off'
    ? () => {}
    : startRefreshScheduler({ store: iptvStore, log: (message) => console.info(message) });

  server.on('close', () => {
    stopIptvRefresh();
    doorbell.dispose();
  });
  return server;
}

/**
 * Binds the server to the given host (defaults to loopback 127.0.0.1).
 * @param {import('node:http').Server} server
 * @param {number} port
 * @param {string} [host]
 * @returns {Promise<void>}
 */
export function listenOnHost(server, port, host = GATEWAY_HOST) {
  return new Promise((resolve, reject) => {
    const onBindError = (error) => reject(error);
    server.once('error', onBindError);
    server.listen(port, host, () => {
      server.off('error', onBindError);
      resolve();
    });
  });
}

/**
 * Binds the server to the loopback address only.
 * @param {import('node:http').Server} server
 * @param {number} port
 * @returns {Promise<void>}
 */
export function listenOnLoopback(server, port) {
  return listenOnHost(server, port, GATEWAY_HOST);
}
