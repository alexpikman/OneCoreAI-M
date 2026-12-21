import { normalizeContractError } from '../../core/contracts/errors.js';
import type { EventEnvelope, SyncApiResponse } from '../../core/contracts/types.js';
import { assertEventEnvelope } from '../../core/contracts/validate.js';
import type { EventBus } from '../../core/event-bus/event-bus.js';
import type { SyncApi } from '../../core/sync-api/sync-api.js';
import { isRelayedEvent } from '../shared/event-relay.js';
import { invalidRequestError, isAuthorizedRequest, notFoundError, readJsonBody, requestIdFrom, resolveApiToken, sendFailure, sendJson, startHttpServer, unauthorizedError } from '../shared/http-server.js';
import type { RunningHttpServer } from '../shared/http-types.js';
import { ProcessTelemetryTracker } from '../shared/process-telemetry.js';
import { createServiceSyncApi } from '../shared/sync-api.js';
import { HubSessionStore } from './store.js';
import type { HubMessageRole, HubTaskStatus } from './types.js';

export interface HubServerOptions {
  port: number;
  host?: string;
  storagePath?: string;
  store?: HubSessionStore;
  syncApi?: SyncApi;
  eventBus?: EventBus;
  apiToken?: string;
}

export interface RunningHubServer extends RunningHttpServer {
  readonly store: HubSessionStore;
}

function createHubSyncApi(store: HubSessionStore): SyncApi {
  const api = createServiceSyncApi('hub');
  api.register({
    contractName: 'hub.sessions',
    action: 'list',
    apiVersion: '1.0.0',
    handle: () => ({ sessions: store.listSessions(), recoverableCount: store.countRecoverable() }),
  });
  api.register({
    contractName: 'hub.sessions',
    action: 'recover',
    apiVersion: '1.0.0',
    handle: (payload) => {
      const sessionId = typeof (payload as { sessionId?: unknown } | null)?.sessionId === 'string'
        ? (payload as { sessionId: string }).sessionId
        : '';
      return store.recoverSession(sessionId);
    },
  });
  return api;
}

const VALID_ROLES = new Set<HubMessageRole>(['system', 'user', 'assistant', 'tool']);
const VALID_TASK_STATUSES = new Set<HubTaskStatus>(['idle', 'running', 'paused', 'completed', 'failed']);

export async function createHubServer(options: HubServerOptions): Promise<RunningHubServer> {
  const store = options.store ?? new HubSessionStore(options.storagePath);
  const ownsStore = options.store === undefined;
  const syncApi = options.syncApi ?? createHubSyncApi(store);
  const apiToken = resolveApiToken(options.apiToken);
  const telemetry = new ProcessTelemetryTracker('hub');
  let activePort = options.port;

  const server = await startHttpServer(async (request, response) => {
    telemetry.trackIncoming(response);
    const rawUrl = request.url ?? '/';
    const url = new URL(rawUrl, 'http://127.0.0.1');
    const path = url.pathname;
    const method = request.method ?? 'GET';

    if (method === 'GET' && path === '/health') {
      const sessions = store.listSessions();
      sendJson(response, 200, {
        service: 'hub',
        status: 'online',
        sessionsCount: sessions.length,
        recoverableCount: store.countRecoverable(),
        persistent: store.getStoragePath() !== undefined,
      });
      return;
    }

    if (!isAuthorizedRequest(request, apiToken)) {
      sendFailure(response, 'unknown', unauthorizedError(path), 401);
      return;
    }

    if (method === 'GET' && path === '/process') {
      sendJson(response, 200, telemetry.snapshot(activePort, { host: options.host ?? '127.0.0.1' }));
      return;
    }

    if (method === 'POST' && path === '/api/sync') {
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

    if (method === 'POST' && path === '/api/events' && options.eventBus !== undefined) {
      let body: unknown;
      try { body = await readJsonBody(request); }
      catch (error) {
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

    if (method === 'GET' && path === '/api/hub/sessions') {
      const agentId = url.searchParams.get('agentId') ?? undefined;
      const recoveryStatus = url.searchParams.get('status') ?? undefined;
      const sessions = store.listSessions({
        ...(agentId !== undefined ? { agentId } : {}),
        ...(recoveryStatus !== undefined ? { recoveryStatus } : {}),
      });
      sendJson(response, 200, {
        sessions,
        count: sessions.length,
        recoverableCount: store.countRecoverable(),
      });
      return;
    }

    if (method === 'POST' && path === '/api/hub/sessions') {
      let body: unknown;
      try { body = await readJsonBody(request); }
      catch (error) {
        sendFailure(response, 'unknown', invalidRequestError(error instanceof Error ? error.message : 'Invalid JSON body'));
        return;
      }
      const record = (typeof body === 'object' && body !== null ? body : {}) as Record<string, unknown>;
      const agentId = typeof record.agentId === 'string' ? record.agentId : '';
      const modelId = typeof record.modelId === 'string' ? record.modelId : '';
      if (!agentId.trim() || !modelId.trim()) {
        sendFailure(response, 'unknown', invalidRequestError('agentId and modelId are required'));
        return;
      }
      try {
        const session = store.createSession({
          ...(typeof record.sessionId === 'string' ? { sessionId: record.sessionId } : {}),
          agentId,
          modelId,
          ...(typeof record.goal === 'string' ? { goal: record.goal } : {}),
        });
        sendJson(response, 201, { session });
      } catch (error) {
        sendFailure(response, 'unknown', invalidRequestError(error instanceof Error ? error.message : 'Failed to create session'), 409);
      }
      return;
    }

    const sessionMatch = /^\/api\/hub\/sessions\/([^/]+)$/.exec(path);
    if (sessionMatch !== null) {
      const sessionId = decodeURIComponent(sessionMatch[1]!);
      if (method === 'GET') {
        const session = store.getSession(sessionId);
        if (session === undefined) {
          sendFailure(response, 'unknown', notFoundError(path), 404);
          return;
        }
        sendJson(response, 200, { session });
        return;
      }
      if (method === 'DELETE') {
        const deleted = store.deleteSession(sessionId);
        if (!deleted) {
          sendFailure(response, 'unknown', notFoundError(path), 404);
          return;
        }
        sendJson(response, 200, { deleted: true, sessionId });
        return;
      }
    }

    const messagesMatch = /^\/api\/hub\/sessions\/([^/]+)\/messages$/.exec(path);
    if (method === 'POST' && messagesMatch !== null) {
      const sessionId = decodeURIComponent(messagesMatch[1]!);
      let body: unknown;
      try { body = await readJsonBody(request); }
      catch (error) {
        sendFailure(response, 'unknown', invalidRequestError(error instanceof Error ? error.message : 'Invalid JSON body'));
        return;
      }
      const record = (typeof body === 'object' && body !== null ? body : {}) as Record<string, unknown>;
      const role = typeof record.role === 'string' && VALID_ROLES.has(record.role as HubMessageRole)
        ? (record.role as HubMessageRole)
        : undefined;
      const content = typeof record.content === 'string' ? record.content : '';
      if (role === undefined || content.length === 0) {
        sendFailure(response, 'unknown', invalidRequestError('valid role and non-empty content are required'));
        return;
      }
      try {
        const session = store.appendMessage(sessionId, {
          role,
          content,
          ...(typeof record.metadata === 'object' && record.metadata !== null ? { metadata: record.metadata as Record<string, unknown> } : {}),
        });
        sendJson(response, 200, { session });
      } catch (error) {
        sendFailure(response, 'unknown', notFoundError(error instanceof Error ? error.message : path), 404);
      }
      return;
    }

    const taskMatch = /^\/api\/hub\/sessions\/([^/]+)\/task$/.exec(path);
    if (method === 'PATCH' && taskMatch !== null) {
      const sessionId = decodeURIComponent(taskMatch[1]!);
      let body: unknown;
      try { body = await readJsonBody(request); }
      catch (error) {
        sendFailure(response, 'unknown', invalidRequestError(error instanceof Error ? error.message : 'Invalid JSON body'));
        return;
      }
      const record = (typeof body === 'object' && body !== null ? body : {}) as Record<string, unknown>;
      const status = typeof record.status === 'string' && VALID_TASK_STATUSES.has(record.status as HubTaskStatus)
        ? (record.status as HubTaskStatus)
        : undefined;
      try {
        const session = store.updateTask(sessionId, {
          ...(typeof record.goal === 'string' ? { goal: record.goal } : {}),
          ...(status !== undefined ? { status } : {}),
          ...(typeof record.step === 'string' ? { step: record.step } : {}),
          ...('appendIntermediateResult' in record ? { appendIntermediateResult: record.appendIntermediateResult } : {}),
          ...(typeof record.metadata === 'object' && record.metadata !== null ? { metadata: record.metadata as Record<string, unknown> } : {}),
        });
        sendJson(response, 200, { session });
      } catch (error) {
        sendFailure(response, 'unknown', notFoundError(error instanceof Error ? error.message : path), 404);
      }
      return;
    }

    const requestsMatch = /^\/api\/hub\/sessions\/([^/]+)\/requests$/.exec(path);
    if (method === 'POST' && requestsMatch !== null) {
      const sessionId = decodeURIComponent(requestsMatch[1]!);
      let body: unknown;
      try { body = await readJsonBody(request); }
      catch (error) {
        sendFailure(response, 'unknown', invalidRequestError(error instanceof Error ? error.message : 'Invalid JSON body'));
        return;
      }
      const record = (typeof body === 'object' && body !== null ? body : {}) as Record<string, unknown>;
      try {
        const created = store.recordRequest(sessionId, {
          ...(typeof record.requestId === 'string' ? { requestId: record.requestId } : {}),
          ...(typeof record.modelId === 'string' ? { modelId: record.modelId } : {}),
          input: record.input ?? null,
          ...(typeof record.idempotencyKey === 'string' ? { idempotencyKey: record.idempotencyKey } : {}),
        });
        sendJson(response, 201, created);
      } catch (error) {
        sendFailure(response, 'unknown', notFoundError(error instanceof Error ? error.message : path), 404);
      }
      return;
    }

    const requestCompleteMatch = /^\/api\/hub\/sessions\/([^/]+)\/requests\/([^/]+)\/complete$/.exec(path);
    if (method === 'POST' && requestCompleteMatch !== null) {
      const sessionId = decodeURIComponent(requestCompleteMatch[1]!);
      const requestId = decodeURIComponent(requestCompleteMatch[2]!);
      let body: unknown;
      try { body = await readJsonBody(request); }
      catch (error) {
        sendFailure(response, 'unknown', invalidRequestError(error instanceof Error ? error.message : 'Invalid JSON body'));
        return;
      }
      const record = (typeof body === 'object' && body !== null ? body : {}) as Record<string, unknown>;
      const status = record.status === 'completed' || record.status === 'failed' || record.status === 'interrupted'
        ? record.status
        : 'completed';
      try {
        const session = store.updateRequest(sessionId, requestId, {
          status,
          ...(typeof record.partialOutput === 'string' ? { partialOutput: record.partialOutput } : {}),
          ...('result' in record ? { result: record.result } : {}),
          ...(typeof record.error === 'string' ? { error: record.error } : {}),
        });
        sendJson(response, 200, { session });
      } catch (error) {
        sendFailure(response, 'unknown', notFoundError(error instanceof Error ? error.message : path), 404);
      }
      return;
    }

    const checkpointMatch = /^\/api\/hub\/sessions\/([^/]+)\/checkpoint$/.exec(path);
    if (method === 'POST' && checkpointMatch !== null) {
      const sessionId = decodeURIComponent(checkpointMatch[1]!);
      let body: unknown = {};
      try { body = await readJsonBody(request); } catch { body = {}; }
      const record = (typeof body === 'object' && body !== null ? body : {}) as Record<string, unknown>;
      try {
        const session = store.createCheckpoint(
          sessionId,
          typeof record.summary === 'string' ? record.summary : undefined,
        );
        sendJson(response, 200, { session, checkpoint: session.checkpoint });
      } catch (error) {
        sendFailure(response, 'unknown', notFoundError(error instanceof Error ? error.message : path), 404);
      }
      return;
    }

    const recoverMatch = /^\/api\/hub\/sessions\/([^/]+)\/recover$/.exec(path);
    if (method === 'POST' && recoverMatch !== null) {
      const sessionId = decodeURIComponent(recoverMatch[1]!);
      try {
        const snapshot = store.recoverSession(sessionId);
        sendJson(response, 200, snapshot);
      } catch (error) {
        sendFailure(response, 'unknown', notFoundError(error instanceof Error ? error.message : path), 404);
      }
      return;
    }

    sendFailure(response, 'unknown', notFoundError(path), 404);
  }, options.port, options.host);
  activePort = server.port;

  return {
    port: server.port,
    store,
    close: async () => {
      try {
        await server.close();
      } finally {
        if (ownsStore) store.close();
      }
    },
  };
}
