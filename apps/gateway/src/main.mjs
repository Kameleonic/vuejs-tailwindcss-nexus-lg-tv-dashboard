import { GATEWAY_HOST, readGatewayPort } from './config.mjs';
import { createGatewayServer, listenOnLoopback } from './server.mjs';

function describeSystemError(error) {
  return error?.code ?? 'unknown error';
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

  const server = createGatewayServer();
  try {
    await listenOnLoopback(server, port);
  } catch (error) {
    console.error(
      `Nexus gateway could not listen on ${GATEWAY_HOST}:${port} (${describeSystemError(error)}). ` +
        'Choose another NEXUS_GATEWAY_PORT or stop the process that uses this port.',
    );
    process.exitCode = 1;
    return;
  }

  server.on('error', (error) => {
    console.error(`Nexus gateway server error (${describeSystemError(error)}); stopping.`);
    server.close();
    process.exitCode = 1;
  });
  console.log(`Nexus gateway (mock mode) listening on http://${GATEWAY_HOST}:${port}`);
}

main().catch((error) => {
  console.error(`Nexus gateway failed to start: ${error.message}`);
  process.exitCode = 1;
});
