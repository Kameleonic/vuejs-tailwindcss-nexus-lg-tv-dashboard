import http from 'node:http';
import { GATEWAY_HOST } from './config.mjs';
import { sendError } from './http-response.mjs';
import { handleRequest } from './routes.mjs';

/** @returns {import('node:http').Server} */
export function createGatewayServer() {
  return http.createServer(onRequest);
}

/**
 * Dispatches a request and converts unexpected failures into a generic 500 response.
 * @param {import('node:http').IncomingMessage} req
 * @param {import('node:http').ServerResponse} res
 */
function onRequest(req, res) {
  try {
    handleRequest(req, res);
  } catch (error) {
    console.error('Nexus gateway request failed:', error);
    if (res.headersSent) {
      res.destroy();
      return;
    }
    sendError(res, 500, 'internal_error', 'The gateway could not process the request.');
  }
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
