import { normalizeContractError } from '../../core/contracts/errors.js';
import type { EventEnvelope, SyncApiResponse } from '../../core/contracts/types.js';
import { assertEventEnvelope } from '../../core/contracts/validate.js';
import type { EventBus } from '../../core/event-bus/event-bus.js';
import type { SyncApi } from '../../core/sync-api/sync-api.js';
import type { ResourceEstimateRequest } from '../../contracts/local-runtime@1.js';
import { buildRuntimeProfiles, estimateModelResources, probeHardware } from '../../modules/local-runtime/engine.js';
import { isRelayedEvent } from '../shared/event-relay.js';
import { createServiceSyncApi } from '../shared/sync-api.js';
import {
  invalidRequestError,
  isAuthorizedRequest,
  notFoundError,
  readJsonBody,
  requestIdFrom,
  resolveApiToken,
  sendFailure,
  sendJson,
  startHttpServer,
  unauthorizedError,
} from '../shared/http-server.js';
import type { RunningHttpServer } from '../shared/http-types.js';
import { ProcessTelemetryTracker } from '../shared/process-telemetry.js';

export interface RuntimeServerOptions {
  port: number;
  syncApi?: SyncApi;
  eventBus?: EventBus;
  host?: string;
  apiToken?: string;
}

export async function createRuntimeServer(options: RuntimeServerOptions): Promise<RunningHttpServer> {
  const syncApi = options.syncApi ?? createServiceSyncApi('runtime');
  const apiToken = resolveApiToken(options.apiToken);
  const telemetry = new ProcessTelemetryTracker('runtime');
  let activePort = options.port;
  const activeProfile = process.env.RUNTIME_PROFILE === 'isolated-cluster' ? 'isolated-cluster' : 'embedded-local';

  // Register Sync API handlers for the isolated runtime node.
  syncApi.register({
    contractName: 'onecore.runtime',
    action: 'hardware',
    apiVersion: '1.0.0',
    handle: async () => probeHardware(),
  });
  syncApi.register({
    contractName: 'onecore.runtime',
    action: 'profiles',
    apiVersion: '1.0.0',
    handle: async () => {
      const hardware = await probeHardware();
      return {
        activeProfile,
        profiles: buildRuntimeProfiles({ activeProfile, runtimePort: activePort, hardware }),
      };
    },
  });
  syncApi.register({
    contractName: 'onecore.runtime',
    action: 'estimate',
    apiVersion: '1.0.0',
    handle: async (payload) => {
      const hardware = await probeHardware();
      const req = (typeof payload === 'object' && payload !== null ? payload : {}) as ResourceEstimateRequest;
      return estimateModelResources(req, hardware, activeProfile);
    },
  });

  const server = await startHttpServer(async (request, response) => {
    telemetry.trackIncoming(response);
    const path = request.url?.split('?')[0] ?? '/';
    if (request.method === 'GET' && path === '/health') {
      sendJson(response, 200, { service: 'runtime', status: 'online' });
      return;
    }
    if (!isAuthorizedRequest(request, apiToken)) {
      sendFailure(response, 'unknown', unauthorizedError(path), 401);
      return;
    }
    if (request.method === 'GET' && path === '/process') {
      sendJson(response, 200, telemetry.snapshot(activePort, { host: options.host ?? '127.0.0.1' }));
      return;
    }
    if (request.method === 'GET' && path === '/api/runtime/hardware') {
      sendJson(response, 200, { service: 'runtime', hardware: await probeHardware() });
      return;
    }
    if (request.method === 'GET' && path === '/api/runtime/profiles') {
      const hardware = await probeHardware();
      sendJson(response, 200, {
        service: 'runtime',
        activeProfile,
        profiles: buildRuntimeProfiles({ activeProfile, runtimePort: activePort, hardware }),
      });
      return;
    }
    if (request.method === 'GET' && path === '/api/runtime/instances') {
      sendJson(response, 200, {
        service: 'runtime',
        activeProfile,
        instances: [],
        note: 'Изолированный узел Runtime готов принимать задачи от модуля local-runtime.',
      });
      return;
    }
    if (request.method === 'POST' && path === '/api/runtime/estimate') {
      let body: unknown;
      try {
        body = await readJsonBody(request);
      } catch (error) {
        sendFailure(response, 'unknown', invalidRequestError(error instanceof Error ? error.message : 'Invalid JSON body'));
        return;
      }
      const hardware = await probeHardware();
      const estimate = estimateModelResources(
        (typeof body === 'object' && body !== null ? body : {}) as ResourceEstimateRequest,
        hardware,
        activeProfile,
      );
      sendJson(response, 200, { service: 'runtime', hardware, estimate });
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
  return server;
}
