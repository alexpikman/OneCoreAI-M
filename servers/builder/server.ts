import { normalizeContractError } from '../../core/contracts/errors.js';
import type { EventEnvelope, SyncApiResponse } from '../../core/contracts/types.js';
import { assertEventEnvelope } from '../../core/contracts/validate.js';
import type { EventBus } from '../../core/event-bus/event-bus.js';
import { isRelayedEvent } from '../shared/event-relay.js';
import { createServiceSyncApi } from '../shared/sync-api.js';
import { invalidRequestError, isAuthorizedRequest, notFoundError, readJsonBody, requestIdFrom, resolveApiToken, sendFailure, sendJson, startHttpServer, unauthorizedError } from '../shared/http-server.js';
import type { RunningHttpServer } from '../shared/http-types.js';
import { ProcessTelemetryTracker } from '../shared/process-telemetry.js';
import type { SyncApi } from '../../core/sync-api/sync-api.js';
import { BuilderLayoutStore } from './layout-store.js';
import { verifyProjectScope } from '../shared/project-scope.js';
import { resolveBuilderUiStaticDir, tryServeBuilderUiStatic } from './static-ui.js';

export interface BuilderServerOptions {
  port: number;
  syncApi?: SyncApi;
  eventBus?: EventBus;
  host?: string;
  apiToken?: string;
  layoutStoragePath?: string;
  uiStaticDir?: string;
  scopeSecret?: string;
  mainServerPort?: number;
}

export async function createBuilderServer(options: BuilderServerOptions): Promise<RunningHttpServer> {
  const syncApi = options.syncApi ?? createServiceSyncApi('builder');
  const apiToken = resolveApiToken(options.apiToken);
  const scopeSecret = options.scopeSecret ?? process.env.ONECORE_INTERNAL_SECRET ?? apiToken ?? '';
  const telemetry = new ProcessTelemetryTracker('builder');
  const layoutStore = new BuilderLayoutStore(options.layoutStoragePath);
  const uiStaticDir = resolveBuilderUiStaticDir(options.uiStaticDir);
  let activePort = options.port;

  const server = await startHttpServer(async (request, response) => {
    telemetry.trackIncoming(response);
    const path = request.url?.split('?')[0] ?? '/';
    if (request.method === 'GET' && path === '/health') {
      sendJson(response, 200, { service: 'builder', status: 'online' });
      return;
    }
    if (tryServeBuilderUiStatic(request.method, path, response, uiStaticDir, options.mainServerPort ?? Number(process.env.MAIN_SERVER_PORT ?? 3101))) return;
    if (!isAuthorizedRequest(request, apiToken)) {
      sendFailure(response, 'unknown', unauthorizedError(path), 401);
      return;
    }
    if (request.method === 'POST' && path === '/internal/project-scope') {
      const token = request.headers?.['x-onecore-project-scope'];
      const scope = typeof token === 'string' ? verifyProjectScope(token, scopeSecret) : undefined;
      if (!scope) {
        sendFailure(response, 'unknown', unauthorizedError(path), 401);
        return;
      }
      sendJson(response, 200, {
        accepted: true,
        scope: {
          userId: scope.userId,
          projectId: scope.projectId,
          role: scope.role,
          expiresAt: scope.expiresAt,
        },
      });
      return;
    }
    if (request.method === 'GET' && path === '/process') {
      sendJson(response, 200, telemetry.snapshot(activePort, { host: options.host ?? '127.0.0.1' }));
      return;
    }
    if (request.method === 'GET' && path === '/api/layout') {
      sendJson(response, 200, { layout: layoutStore.get() });
      return;
    }
    if (request.method === 'PUT' && path === '/api/layout') {
      let body: unknown;
      try {
        body = await readJsonBody(request);
        if (typeof body !== 'object' || body === null || !('layout' in body)) {
          throw new TypeError('Request body must contain a layout object');
        }
        const layout = layoutStore.save(body.layout);
        sendJson(response, 200, { layout });
      } catch (error) {
        sendFailure(response, 'unknown', invalidRequestError(error instanceof Error ? error.message : 'Invalid layout'), 400);
      }
      return;
    }
    if (request.method === 'POST' && path === '/api/sync') {
      let body: unknown;
      try {
        body = await readJsonBody(request);
      } catch (error) {
        sendFailure(response, 'unknown', invalidRequestError(error instanceof Error ? error.message : 'Invalid JSON body'));
        return;
      }
      const result: SyncApiResponse = await syncApi.execute(body);
      sendJson(response, 200, result);
      return;
    }
    if (request.method === 'POST' && path === '/api/events' && options.eventBus !== undefined) {
      let body: unknown;
      try {
        body = await readJsonBody(request);
      } catch (error) {
        sendFailure(response, 'unknown', invalidRequestError(error instanceof Error ? error.message : 'Invalid JSON body'));
        return;
      }
      try {
        assertEventEnvelope(body);
        const result = await options.eventBus.publish(body as EventEnvelope, { skipTransport: isRelayedEvent(request) });
        sendJson(response, 200, result);
      } catch (error) {
        sendFailure(response, requestIdFrom(body), normalizeContractError(error, { target: 'event-bus' }), 400);
      }
      return;
    }
    sendFailure(response, 'unknown', notFoundError(path), 404);
  }, options.port, options.host);
  activePort = server.port;
  return {
    port: server.port,
    close: async () => {
      try { await server.close(); }
      finally { layoutStore.close(); }
    },
  };
}
