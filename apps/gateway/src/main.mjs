import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { isLanAuthRequired, readAuthStorePath, readGatewayHost, readGatewayPort } from './config.mjs';
import { createGatewayServer, listenOnHost } from './server.mjs';

const DEFAULT_AUTH_STORE_PATH = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  '../.nexus-devices.json',
);
const DEFAULT_EVENT_HISTORY_PATH = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  '../.nexus-doorbell-events.jsonl',
);

const SHUTDOWN_TIMEOUT_MS = 5000;

function describeSystemError(error) {
  return error?.code ?? 'unknown error';
}

/** Forces the exit if anything still holds the process. Never keeps it alive by itself. */
function exitSoon() {
  setTimeout(() => {
    console.error('Nexus gateway shutdown timed out; forcing exit.');
    process.exit(1);
  }, SHUTDOWN_TIMEOUT_MS).unref();
}

/**
 * Registers graceful SIGINT/SIGTERM shutdown handlers for the HTTP server.
 * @param {import('node:http').Server} server
 */
function registerShutdownHandlers(server) {
  let shuttingDown = false;
  const shutdown = (signal) => {
    if (shuttingDown) return;
    shuttingDown = true;
    console.log(`Received ${signal}; shutting down Nexus gateway.`);
    exitSoon();
    server.close((error) => {
      if (error) {
        console.error(`Nexus gateway close error (${describeSystemError(error)}).`);
        process.exitCode = 1;
      }
    });
    // server.close() waits for open connections; the dashboard's SSE event stream and any
    // doorbell feed never end on their own, so end them now. Clients reconnect on their own.
    server.closeIdleConnections();
    server.closeAllConnections();
  };
  process.once('SIGINT', () => shutdown('SIGINT'));
  process.once('SIGTERM', () => shutdown('SIGTERM'));
}

async function main() {
  let port;
  try {
    port = readGatewayPort(process.env);
  } catch (error) {
    console.error(`Configuration error: ${error.message}`);
    process.exitCode = 1;
    return;
  }

  const host = readGatewayHost(process.env);
  const lanAuth = isLanAuthRequired(process.env, host);
  const authStorePath = readAuthStorePath(process.env) ?? DEFAULT_AUTH_STORE_PATH;
  // Doorbell history persists across restarts unless NEXUS_DOORBELL_EVENTS_PATH=off.
  const eventsEnv = process.env.NEXUS_DOORBELL_EVENTS_PATH?.trim();
  const eventHistoryPath =
    eventsEnv?.toLowerCase() === 'off' ? null : eventsEnv || DEFAULT_EVENT_HISTORY_PATH;
  const server = createGatewayServer({ authStorePath, eventHistoryPath });
  try {
    await listenOnHost(server, port, host);
  } catch (error) {
    console.error(
      `Nexus gateway could not listen on ${host}:${port} (${describeSystemError(error)}). ` +
        'Choose another NEXUS_GATEWAY_PORT or stop the process that uses this port.',
    );
    process.exitCode = 1;
    // The doorbell already has a connection open, which would keep this process alive unseen.
    server.close();
    exitSoon();
    return;
  }

  server.on('error', (error) => {
    console.error(`Nexus gateway server error (${describeSystemError(error)}); stopping.`);
    server.close();
    process.exitCode = 1;
  });
  registerShutdownHandlers(server);
  console.log(
    `Nexus gateway listening on http://${host}:${port} (lanAuthRequired=${lanAuth})`,
  );
}

main().catch((error) => {
  console.error(`Nexus gateway failed to start: ${error.message}`);
  process.exitCode = 1;
});
