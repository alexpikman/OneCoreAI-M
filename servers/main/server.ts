import { CapabilityRegistry } from '../../core/capabilities/capability-registry.js';
import type { CapabilityStatus } from '../../core/capabilities/capability-registry.js';
import { HealthAggregator } from '../../core/observability/health-aggregator.js';
import type { EventBus } from '../../core/event-bus/event-bus.js';
import type { EventEnvelope, SyncApiRequest, SyncApiResponse } from '../../core/contracts/types.js';
import { createContractError, normalizeContractError } from '../../core/contracts/errors.js';
import { assertEventEnvelope, assertSyncApiRequest, assertSyncApiResponse } from '../../core/contracts/validate.js';
import type { ModuleRegistry } from '../../core/registry/module-registry.js';
import type { SyncApi } from '../../core/sync-api/sync-api.js';
import { createServiceSyncApi } from '../shared/sync-api.js';
import { invalidRequestError, notFoundError, readJsonBody, requestIdFrom, sendFailure, sendJson, startHttpServer } from '../shared/http-server.js';
import type { RunningHttpServer } from '../shared/http-types.js';
import { diagnosticsHtml } from './diagnostics.js';
import { buildDiagnosticsTopology } from './topology.js';
import type { ModuleService } from './topology.js';

export interface MainServerOptions {
  port: number;
  builderPort: number;
  runtimePort: number;
  registry: ModuleRegistry;
  capabilities?: CapabilityRegistry;
  healthAggregator?: HealthAggregator;
  syncApi?: SyncApi;
  eventBus: EventBus;
  statusTimeoutMs?: number;
  syncTimeoutMs?: number;
  host?: string;
  moduleServiceMap?: Readonly<Record<string, ModuleService>>;
}

interface ContourStatus {
  service: 'builder' | 'runtime';
  port: number;
  status: 'online' | 'offline';
  latencyMs: number;
  httpStatus?: number;
  data?: unknown;
  error?: ReturnType<typeof createContractError>;
}

interface DiagnosticEntry {
  id: number;
  type: 'event' | 'error';
  timestamp: string;
  name: string;
  data: unknown;
}

const DIAGNOSTIC_BUFFER_LIMIT = 200;
const diagnostics: DiagnosticEntry[] = [];
let nextDiagnosticId = 1;

function recordDiagnostic(type: DiagnosticEntry['type'], name: string, data: unknown): void {
  diagnostics.push({ id: nextDiagnosticId++, type, timestamp: new Date().toISOString(), name, data });
  if (diagnostics.length > DIAGNOSTIC_BUFFER_LIMIT) diagnostics.splice(0, diagnostics.length - DIAGNOSTIC_BUFFER_LIMIT);
}

function recordError(error: ReturnType<typeof createContractError>, name: string, context?: Record<string, unknown>): void {
  recordDiagnostic('error', name, { ...context, ...error });
}

function diagnosticEntries(type: string, limit: number): DiagnosticEntry[] {
  return diagnostics
    .filter(entry => type === 'all' || entry.type === type)
    .slice(-limit)
    .reverse();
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
  const started = performance.now();
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const response = await fetch(`http://127.0.0.1:${port}/health`, { signal: controller.signal });
    let data: unknown;
    try { data = await response.json() as unknown; } catch { data = null; }
    const latencyMs = performance.now() - started;
    if (!response.ok) {
      return {
        service, port, status: 'offline', latencyMs, httpStatus: response.status,
        error: createContractError('INTERNAL_ERROR', `${service} health endpoint returned HTTP ${response.status}`, { target: service }),
      };
    }
    return { service, port, status: 'online', latencyMs, httpStatus: response.status, data };
  } catch (error) {
    const latencyMs = performance.now() - started;
    const timedOut = controller.signal.aborted || (error instanceof Error && (error.name === 'AbortError' || error.name === 'TimeoutError'));
    return {
      service, port, status: 'offline', latencyMs,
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
  const capabilities = options.capabilities ?? (() => {
    const fallback = new CapabilityRegistry();
    for (const registered of options.registry.list()) {
      const capStatus: CapabilityStatus = registered.status === 'running'
        ? 'active'
        : registered.status === 'degraded'
          ? 'degraded'
          : 'unavailable';
      fallback.registerFromManifest(registered.manifest, capStatus);
    }
    return fallback;
  })();
  const healthAggregator = options.healthAggregator ?? new HealthAggregator(capabilities);

  let mainPort = options.port;
  const server = await startHttpServer(async (request, response) => {
    const path = request.url?.split('?')[0] ?? '/';
    if (request.method === 'GET' && path === '/') {
      response.statusCode = 200;
      response.setHeader('content-type', 'text/html; charset=utf-8');
      response.setHeader('cache-control', 'no-store');
      response.end(diagnosticsHtml());
      return;
    }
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
        service: 'main', status: 'online',
        main: { service: 'main', port: mainPort, status: 'online' },
        modules: options.registry.list(),
        contours: { builder, runtime },
      });
      return;
    }
    if (request.method === 'GET' && path === '/api/diagnostics/topology') {
      const [builder, runtime] = await Promise.all([
        checkContour('builder', options.builderPort, timeoutMs),
        checkContour('runtime', options.runtimePort, timeoutMs),
      ]);
      const generatedAt = new Date().toISOString();
      sendJson(response, 200, buildDiagnosticsTopology(options.registry, {
        main: { reachable: true, latencyMs: 0, lastCheckedAt: generatedAt, errorCode: null },
        builder: {
          reachable: builder.status === 'online',
          latencyMs: builder.latencyMs,
          lastCheckedAt: generatedAt,
          errorCode: builder.error?.code ?? null,
        },
        runtime: {
          reachable: runtime.status === 'online',
          latencyMs: runtime.latencyMs,
          lastCheckedAt: generatedAt,
          errorCode: runtime.error?.code ?? null,
        },
      }, options.moduleServiceMap, generatedAt));
      return;
    }
    if (request.method === 'GET' && path === '/api/diagnostics/events') {
      const url = new URL(request.url ?? '/', 'http://127.0.0.1');
      const requestedType = url.searchParams.get('type') ?? 'all';
      const type = ['all', 'event', 'error'].includes(requestedType) ? requestedType : 'all';
      const requestedLimit = Number(url.searchParams.get('limit') ?? 100);
      const limit = Number.isInteger(requestedLimit) ? Math.min(200, Math.max(1, requestedLimit)) : 100;
      sendJson(response, 200, { entries: diagnosticEntries(type, limit), count: diagnostics.length, limit });
      return;
    }
    if (request.method === 'GET' && path === '/api/capabilities') {
      const url = new URL(request.url ?? '/', 'http://127.0.0.1');
      const rawStatus = url.searchParams.get('status');
      const status: CapabilityStatus | undefined = rawStatus === 'active' || rawStatus === 'degraded' || rawStatus === 'unavailable'
        ? rawStatus
        : undefined;
      const providerModule = url.searchParams.get('provider') ?? undefined;
      const prefix = url.searchParams.get('prefix') ?? undefined;
      const entries = capabilities.list({
        ...(status !== undefined ? { status } : {}),
        ...(providerModule !== undefined ? { providerModule } : {}),
        ...(prefix !== undefined ? { prefix } : {}),
      });
      sendJson(response, 200, { capabilities: entries, count: entries.length });
      return;
    }
    if (request.method === 'GET' && path === '/api/diagnostics/health') {
      sendJson(response, 200, healthAggregator.snapshot());
      return;
    }
    if (request.method === 'DELETE' && path === '/api/diagnostics/events') {
      diagnostics.length = 0;
      sendJson(response, 200, { cleared: true });
      return;
    }
    if (request.method === 'POST' && path === '/api/sync') {
      let body: unknown;
      try { body = await readJsonBody(request); }
      catch (error) {
        const normalized = invalidRequestError(error instanceof Error ? error.message : 'Invalid JSON body');
        recordError(normalized, 'sync-api');
        sendFailure(response, 'unknown', normalized);
        return;
      }
      const requestId = requestIdFrom(body);
      try { assertSyncApiRequest(body); }
      catch (error) {
        const normalized = normalizeContractError(error, { target: 'sync-api', details: { requestId } });
        recordError(normalized, 'sync-api', { requestId });
        sendFailure(response, requestId, normalized);
        return;
      }
      const syncRequest = body as SyncApiRequest;
      const target = syncRequest.meta?.targetService;
      let result: SyncApiResponse;
      if (target !== undefined) {
        if (target !== 'builder' && target !== 'runtime') {
          const normalized = invalidRequestError('meta.targetService must be "builder" or "runtime"');
          recordError(normalized, 'sync-api', { requestId });
          sendFailure(response, requestId, normalized);
          return;
        }
        const port = target === 'builder' ? options.builderPort : options.runtimePort;
        result = await dispatchRemoteSync(target, port, syncRequest, syncTimeoutMs);
      } else {
        try { result = await syncApi.execute(syncRequest); }
        catch (error) {
          result = { requestId, ok: false, error: normalizeContractError(error, { target: 'sync-api', details: { requestId } }) };
        }
      }
      if (!result.ok) recordError(result.error, 'sync-api', { requestId });
      sendJson(response, 200, result);
      return;
    }
    if (request.method === 'POST' && path === '/api/events') {
      let body: unknown;
      try { body = await readJsonBody(request); }
      catch (error) {
        const normalized = invalidRequestError(error instanceof Error ? error.message : 'Invalid JSON body');
        recordError(normalized, 'event-ingress');
        sendFailure(response, 'unknown', normalized);
        return;
      }
      try {
        assertEventEnvelope(body);
        const event = body as EventEnvelope;
        const result = await options.eventBus.publish(event);
        recordDiagnostic('event', event.eventName, { event, delivery: result });
        for (const deliveryError of result.errors) {
          recordError(deliveryError.error, 'event-delivery', {
            eventId: event.eventId, eventName: event.eventName, subscriptionId: deliveryError.subscriptionId,
          });
        }
        sendJson(response, 200, result);
      } catch (error) {
        const normalized = normalizeContractError(error, { target: 'event-bus' });
        recordError(normalized, 'event-ingress', { eventId: (body as { eventId?: unknown } | null)?.eventId });
        sendFailure(response, requestIdFrom(body), normalized, 400);
      }
      return;
    }
    const routeError = notFoundError(path);
    recordError(routeError, 'http-route', { path, method: request.method ?? 'unknown' });
    sendFailure(response, 'unknown', routeError, 404);
  }, options.port, options.host);
  mainPort = server.port;
  return server;
}
