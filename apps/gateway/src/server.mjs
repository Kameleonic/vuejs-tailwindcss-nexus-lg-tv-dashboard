import http from 'node:http';
import { GATEWAY_HOST, readDoorbellConfig } from './config.mjs';
import { createDoorbellController } from './doorbell.mjs';
import { sendError } from './http-response.mjs';
import { createMediaLibrary } from './library.mjs';
import { createRequestHandler } from './routes.mjs';

/**
 * @param {{
 *   env?: Record<string, string | undefined>,
 *   fetchImpl?: typeof fetch,
 *   adapterTimeoutMs?: number,
 *   wakeDelayMs?: number,
 *   maxStreamSeconds?: number,
 *   createWebSocket?: (url: string) => WebSocket
 * }} [options]
 * @returns {import('node:http').Server}
 */
export function createGatewayServer(options = {}) {
  const env = options.env ?? process.env;
  const doorbellConfig = readDoorbellConfig(env);
  const doorbell = createDoorbellController({
    ...doorbellConfig,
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
  });

  const server = http.createServer((req, res) => {
    Promise.resolve(handleRequest(req, res)).catch((error) => {
      console.error('Nexus gateway request failed:', error);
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
 * Binds the server to the loopback address only. Resolves once listening; rejects
 * with the underlying system error (for example EADDRINUSE or EACCES) if binding fails.
 * @param {import('node:http').Server} server
 * @param {number} port
 * @returns {Promise<void>}
 */
export function listenOnLoopback(server, port) {
  return new Promise((resolve, reject) => {
    const onBindError = (error) => reject(error);
    server.once('error', onBindError);
    server.listen(port, GATEWAY_HOST, () => {
      server.off('error', onBindError);
      resolve();
    });
  });
}
