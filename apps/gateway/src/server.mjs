import http from 'node:http';
import { createPairingAuth } from './auth.mjs';
import {
  GATEWAY_HOST,
  isLanAuthRequired,
  readAuthStorePath,
  readDoorbellConfig,
  readGatewayHost,
} from './config.mjs';
import { createDoorbellController } from './doorbell.mjs';
import { createEventHistory } from './event-history.mjs';
import { redactForLog, sendError } from './http-response.mjs';
import { createMediaLibrary } from './library.mjs';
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
  const eventHistory = options.eventHistory ?? createEventHistory({ filePath: options.eventHistoryPath ?? null });
  const doorbell = createDoorbellController({
    ...doorbellConfig,
    eventHistory,
    maxStreamSeconds: options.maxStreamSeconds ?? doorbellConfig.maxStreamSeconds,
    wakeDelayMs: options.wakeDelayMs,
    createWebSocket: options.createWebSocket,
  });
  const library = createMediaLibrary({ mediaRoot: env.NEXUS_MEDIA_ROOT });

  const handleRequest = createRequestHandler({
    env,
    fetchImpl: options.fetchImpl,
    adapterTimeoutMs: options.adapterTimeoutMs,
    doorbell,
    library,
    auth,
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

  server.on('close', () => doorbell.dispose());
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
