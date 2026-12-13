import type { EventBus } from '../../core/event-bus/event-bus.js';
import type { EventEnvelope, SyncApiResponse } from '../../core/contracts/types.js';
import { createContractError, normalizeContractError } from '../../core/contracts/errors.js';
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
    const timedOut = error instanceof Error && (error.name === 'AbortError' || error.name === 'TimeoutError');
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

export async function createMainServer(options: MainServerOptions): Promise<RunningHttpServer> {
  const timeoutMs = options.statusTimeoutMs ?? 1_000;
  if (!Number.isInteger(timeoutMs) || timeoutMs <= 0) throw new TypeError('statusTimeoutMs must be a positive integer');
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
      const result: SyncApiResponse = await syncApi.execute(body);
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
