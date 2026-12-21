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
    const forceCloseTimer = setTimeout(() => server.closeAllConnections(), 5_000);
    server.close((error) => {
      clearTimeout(forceCloseTimer);
      if (error !== undefined) reject(error);
      else resolve();
    });
    server.closeIdleConnections();
  });
}

export function invalidRequestError(message: string): ContractError {
  return createContractError('VALIDATION_ERROR', message, { target: 'http-request' });
}

export function notFoundError(path: string): ContractError {
  return createContractError('NOT_FOUND', `HTTP route not found: ${path}`, { target: path });
}

export function unauthorizedError(path: string): ContractError {
  return createContractError('FORBIDDEN', 'Authentication required', { retryable: false, target: path });
}

export function resolveApiToken(explicit?: string): string | undefined {
  const candidate = explicit ?? process.env.ONECORE_API_TOKEN;
  if (typeof candidate !== 'string') return undefined;
  const trimmed = candidate.trim();
  return trimmed.length > 0 ? trimmed : undefined;
}

function headerValue(headers: IncomingMessage['headers'], name: string): string | undefined {
  if (headers === undefined) return undefined;
  const raw = headers[name] ?? headers[name.toLowerCase()];
  if (typeof raw === 'string') return raw;
  if (Array.isArray(raw)) return raw[0];
  return undefined;
}

function constantTimeEquals(a: string, b: string): boolean {
  const maxLen = Math.max(a.length, b.length);
  let diff = a.length ^ b.length;
  for (let i = 0; i < maxLen; i += 1) {
    const codeA = i < a.length ? a.charCodeAt(i) : 0;
    const codeB = i < b.length ? b.charCodeAt(i) : 0;
    diff |= codeA ^ codeB;
  }
  return diff === 0;
}

export function extractAuthToken(request: IncomingMessage): string | undefined {
  const auth = headerValue(request.headers, 'authorization');
  if (auth !== undefined && auth.toLowerCase().startsWith('bearer ')) {
    const token = auth.slice(7).trim();
    return token.length > 0 ? token : undefined;
  }
  const direct = headerValue(request.headers, 'x-onecore-token');
  if (direct !== undefined) {
    const trimmed = direct.trim();
    return trimmed.length > 0 ? trimmed : undefined;
  }
  return undefined;
}

export function isAuthorizedRequest(request: IncomingMessage, expectedToken?: string): boolean {
  if (expectedToken === undefined || expectedToken.length === 0) return true;
  const provided = extractAuthToken(request);
  if (provided === undefined) return false;
  return constantTimeEquals(provided, expectedToken);
}

export function buildAuthHeaders(apiToken?: string, extra: Record<string, string> = {}): Record<string, string> {
  if (apiToken === undefined || apiToken.length === 0) return extra;
  return { ...extra, authorization: `Bearer ${apiToken}` };
}

export function isWildcardBindHost(host: string): boolean {
  const normalized = host.trim().toLowerCase();
  return normalized === '0.0.0.0' || normalized === '::' || normalized === '[::]';
}

export function resolveBindHost(explicitHost?: string, apiToken?: string): string {
  const raw = explicitHost ?? process.env.ONECORE_HOST ?? process.env.HOST ?? '127.0.0.1';
  const host = raw.trim() || '127.0.0.1';
  const effectiveToken = resolveApiToken(apiToken);
  if (isWildcardBindHost(host) && effectiveToken === undefined) {
    throw new Error(
      `Refusing to bind to ${host} without ONECORE_API_TOKEN. Set ONECORE_API_TOKEN or bind to 127.0.0.1.`,
    );
  }
  return host;
}
