import { createServer } from 'node:http';
import type { IncomingMessage, Server, ServerResponse } from 'node:http';
import { createContractError, normalizeContractError } from '../../core/contracts/errors.js';
import type { ContractError, SyncApiResponse } from '../../core/contracts/types.js';
import type { HttpHandler, RunningHttpServer } from './http-types.js';

const MAX_BODY_LENGTH = 1_048_576;

export function sendJson(response: ServerResponse, statusCode: number, value: unknown): void {
  response.statusCode = statusCode;
  response.setHeader('content-type', 'application/json; charset=utf-8');
  response.end(JSON.stringify(value));
}

export function sendFailure(response: ServerResponse, requestId: string, error: ContractError, statusCode = 400): void {
  const result: SyncApiResponse = { requestId, ok: false, error };
  sendJson(response, statusCode, result);
}

export async function readJsonBody(request: IncomingMessage): Promise<unknown> {
  return new Promise((resolve, reject) => {
    let body = '';
    let settled = false;
    request.on('data', (chunk) => {
      if (settled) return;
      body += chunk.toString();
      if (body.length > MAX_BODY_LENGTH) {
        settled = true;
        reject(new Error('Request body exceeds the 1 MiB limit'));
      }
    });
    request.on('error', (error) => {
      if (settled) return;
      settled = true;
      reject(error);
    });
    request.on('end', () => {
      if (settled) return;
      settled = true;
      try {
        resolve(JSON.parse(body) as unknown);
      } catch {
        reject(new Error('Request body must contain valid JSON'));
      }
    });
  });
}

export function requestIdFrom(value: unknown): string {
  if (typeof value !== 'object' || value === null || !('requestId' in value)) return 'unknown';
  const requestId = value.requestId;
  return typeof requestId === 'string' && requestId.trim().length > 0 ? requestId : 'unknown';
}

export async function startHttpServer(handler: HttpHandler, port: number, host = '127.0.0.1'): Promise<RunningHttpServer> {
  if (!Number.isInteger(port) || port < 0 || port > 65535) {
    throw new TypeError('HTTP port must be an integer between 0 and 65535');
  }

  const server: Server = createServer((request, response) => {
    void handler(request, response).catch((error: unknown) => {
      sendFailure(response, 'unknown', normalizeContractError(error, { target: 'http-server' }), 500);
    });
  });

  await new Promise<void>((resolve, reject) => {
    const onError = (error: Error): void => reject(error);
    server.once('error', onError);
    server.listen(port, host, () => {
      server.removeListener('error', onError);
      resolve();
    });
  });

  const address = server.address();
  if (address === null || typeof address === 'string') {
    await closeServer(server);
    throw new Error('HTTP server did not expose a TCP address');
  }

  return { port: address.port, close: () => closeServer(server) };
}

function closeServer(server: Server): Promise<void> {
  return new Promise((resolve, reject) => {
    server.close((error) => {
      if (error !== undefined) reject(error);
      else resolve();
    });
  });
}

export function invalidRequestError(message: string): ContractError {
  return createContractError('VALIDATION_ERROR', message, { target: 'http-request' });
}

export function notFoundError(path: string): ContractError {
  return createContractError('NOT_FOUND', `HTTP route not found: ${path}`, { target: path });
}
