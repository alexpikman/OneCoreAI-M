import type { EventBus } from '../../core/event-bus/event-bus.js';
import type { EventEnvelope, SyncApiRequest, SyncApiResponse } from '../../core/contracts/types.js';
import { createContractError, normalizeContractError } from '../../core/contracts/errors.js';
import { assertEventEnvelope, assertSyncApiRequest, assertSyncApiResponse } from '../../core/contracts/validate.js';
import type { ModuleRegistry } from '../../core/registry/module-registry.js';
import type { SyncApi } from '../../core/sync-api/sync-api.js';
import { createServiceSyncApi } from '../shared/sync-api.js';
import { invalidRequestError, notFoundError, readJsonBody, requestIdFrom, sendFailure, sendJson, startHttpServer } from '../shared/http-server.js';
import type { RunningHttpServer } from '../shared/http-types.js';

export interface MainServerOptions {
  port: number;
  builderPort: number;
  runtimePort: number;
  registry: ModuleRegistry;
  syncApi?: SyncApi;
  eventBus: EventBus;
  statusTimeoutMs?: number;
  syncTimeoutMs?: number;
  host?: string;
}

interface ContourStatus {
  service: 'builder' | 'runtime';
  port: number;
  status: 'online' | 'offline';
  httpStatus?: number;
  data?: unknown;
  error?: ReturnType<typeof createContractError>;
}

const STANDARD_ERROR_CODES = new Set([
  'VALIDATION_ERROR', 'UNSUPPORTED_VERSION', 'TIMEOUT',
  'NOT_FOUND', 'FORBIDDEN', 'INTERNAL_ERROR',
]);

const VERSION_COMPATIBILITY_ERROR_CODES = new Set([
  'MAJOR_MISMATCH', 'REQUIRED_MINOR_UNAVAILABLE', 'PRERELEASE_MISMATCH',
]);

function safeRemoteResponse(value: unknown, requestId: string): SyncApiResponse {
  assertSyncApiResponse(value);
  if (value.requestId !== requestId) {
    throw new TypeError('Remote Sync API response requestId does not match the request');
  }
  if (!value.ok && VERSION_COMPATIBILITY_ERROR_CODES.has(value.error.code)) {
    return {
      requestId,
      ok: false,
      error: createContractError('UNSUPPORTED_VERSION', value.error.message, {
        retryable: value.error.retryable,
        target: value.error.target ?? 'remote-sync-api',
        details: { remoteCode: value.error.code, remoteDetails: value.error.details ?? null },
      }),
    };
  }
  if (!value.ok && !STANDARD_ERROR_CODES.has(value.error.code)) {
    return {
      requestId,
      ok: false,
      error: createContractError('INTERNAL_ERROR', 'Remote service returned an unsupported error code', {
        target: 'remote-sync-api',
        details: { remoteCode: value.error.code },
      }),
    };
  }
  return value;
}

async function checkContour(service: 'builder' | 'runtime', port: number, timeoutMs: number): Promise<ContourStatus> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const response = await fetch(`http://127.0.0.1:${port}/health`, { signal: controller.signal });
    let data: unknown;
    try { data = await response.json() as unknown; } catch { data = null; }
    if (!response.ok) {
      return {
        service, port, status: 'offline', httpStatus: response.status,
        error: createContractError('INTERNAL_ERROR', `${service} health endpoint returned HTTP ${response.status}`, { target: service }),
      };
    }
    return { service, port, status: 'online', httpStatus: response.status, data };
  } catch (error) {
    const timedOut = controller.signal.aborted || (error instanceof Error && (error.name === 'AbortError' || error.name === 'TimeoutError'));
    return {
      service, port, status: 'offline',
      error: createContractError(
        timedOut ? 'TIMEOUT' : 'INTERNAL_ERROR',
        timedOut ? `${service} health check timed out after ${timeoutMs}ms` : `${service} is unavailable`,
        { retryable: true, target: service },
      ),
    };
  } finally {
    clearTimeout(timer);
  }
}

async function dispatchRemoteSync(
  service: 'builder' | 'runtime',
  port: number,
  request: SyncApiRequest,
  defaultTimeoutMs: number,
): Promise<SyncApiResponse> {
  const timeoutMs = request.timeoutMs ?? defaultTimeoutMs;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const response = await fetch(`http://127.0.0.1:${port}/api/sync`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(request),
      signal: controller.signal,
    });
    if (!response.ok) {
      throw createContractError('INTERNAL_ERROR', `${service} Sync API returned HTTP ${response.status}`, {
        retryable: response.status >= 500,
        target: service,
        details: { requestId: request.requestId, httpStatus: response.status },
      });
    }
    let body: unknown;
    try { body = await response.json() as unknown; }
    catch { throw new TypeError(`${service} returned invalid JSON`); }
    return safeRemoteResponse(body, request.requestId);
  } catch (error) {
    if (controller.signal.aborted || (error instanceof Error && (error.name === 'AbortError' || error.name === 'TimeoutError'))) {
      return {
        requestId: request.requestId,
        ok: false,
        error: createContractError('TIMEOUT', `${service} Sync API timed out after ${timeoutMs}ms`, {
          retryable: true, target: service, details: { requestId: request.requestId },
        }),
      };
    }
    const normalized = normalizeContractError(error, {
      target: service,
      details: { requestId: request.requestId },
    });
    return {
      requestId: request.requestId,
      ok: false,
      error: STANDARD_ERROR_CODES.has(normalized.code)
        ? normalized
        : createContractError('INTERNAL_ERROR', normalized.message, {
            retryable: normalized.retryable, target: service,
            details: { requestId: request.requestId, remoteCode: normalized.code },
          }),
    };
  } finally {
    clearTimeout(timer);
  }
}

export async function createMainServer(options: MainServerOptions): Promise<RunningHttpServer> {
  const timeoutMs = options.statusTimeoutMs ?? 1_000;
  const syncTimeoutMs = options.syncTimeoutMs ?? 1_000;
  if (!Number.isInteger(timeoutMs) || timeoutMs <= 0) throw new TypeError('statusTimeoutMs must be a positive integer');
  if (!Number.isInteger(syncTimeoutMs) || syncTimeoutMs <= 0) throw new TypeError('syncTimeoutMs must be a positive integer');
  const syncApi = options.syncApi ?? createServiceSyncApi('main');

  return startHttpServer(async (request, response) => {
    const path = request.url?.split('?')[0] ?? '/';
    if (request.method === 'GET' && path === '/health') {
      sendJson(response, 200, { service: 'main', status: 'online' });
      return;
    }
    if (request.method === 'GET' && path === '/status') {
      const [builder, runtime] = await Promise.all([
        checkContour('builder', options.builderPort, timeoutMs),
        checkContour('runtime', options.runtimePort, timeoutMs),
      ]);
      sendJson(response, 200, {
        service: 'main', status: 'online', modules: options.registry.list(),
        contours: { builder, runtime },
      });
      return;
    }
    if (request.method === 'POST' && path === '/api/sync') {
      let body: unknown;
      try { body = await readJsonBody(request); }
      catch (error) {
        sendFailure(response, 'unknown', invalidRequestError(error instanceof Error ? error.message : 'Invalid JSON body'));
        return;
      }
      const requestId = requestIdFrom(body);
      try { assertSyncApiRequest(body); }
      catch (error) {
        sendFailure(response, requestId, normalizeContractError(error, { target: 'sync-api', details: { requestId } }));
        return;
      }
      const syncRequest = body as SyncApiRequest;
      const target = syncRequest.meta?.targetService;
      if (target !== undefined) {
        if (target !== 'builder' && target !== 'runtime') {
          sendFailure(response, requestId, invalidRequestError('meta.targetService must be "builder" or "runtime"'));
          return;
        }
        const port = target === 'builder' ? options.builderPort : options.runtimePort;
        const result = await dispatchRemoteSync(target, port, syncRequest, syncTimeoutMs);
        sendJson(response, 200, result);
        return;
      }
      const result: SyncApiResponse = await syncApi.execute(syncRequest);
      sendJson(response, 200, result);
      return;
    }
    if (request.method === 'POST' && path === '/api/events') {
      let body: unknown;
      try { body = await readJsonBody(request); }
      catch (error) {
        sendFailure(response, 'unknown', invalidRequestError(error instanceof Error ? error.message : 'Invalid JSON body'));
        return;
      }
      try {
        assertEventEnvelope(body);
        const result = await options.eventBus.publish(body as EventEnvelope);
        sendJson(response, 200, result);
      } catch (error) {
        sendFailure(response, requestIdFrom(body), normalizeContractError(error, { target: 'event-bus' }), 400);
      }
      return;
    }
    sendFailure(response, 'unknown', notFoundError(path), 404);
  }, options.port, options.host);
}
