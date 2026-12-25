import { existsSync } from 'node:fs';
import { mkdir, rm, writeFile } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import type { BootstrapHost } from '../../core/bootstrap/host.js';
import { CapabilityRegistry } from '../../core/capabilities/capability-registry.js';
import type { CapabilityStatus } from '../../core/capabilities/capability-registry.js';
import { DirectionRegistry } from '../../core/direction-registry/direction-registry.js';
import { createContractError, normalizeContractError } from '../../core/contracts/errors.js';
import type { EventEnvelope, SyncApiRequest, SyncApiResponse } from '../../core/contracts/types.js';
import { assertEventEnvelope, assertSyncApiRequest, assertSyncApiResponse } from '../../core/contracts/validate.js';
import type { EventBus } from '../../core/event-bus/event-bus.js';
import { CircuitBreaker, runWithBoundary } from '../../core/isolation/error-boundary.js';
import { validateManifest } from '../../core/manifest/validate.js';
import {
  ModuleLoader,
  resolveProvidedAddress,
  validateModuleCompatibility,
  validateModulePermissions,
} from '../../core/module-loader/loader.js';
import { DEFAULT_HOST_API_VERSION } from '../../core/module-loader/types.js';
import type { ModuleWatcher } from '../../core/module-loader/watcher.js';
import { HealthAggregator } from '../../core/observability/health-aggregator.js';
import { ANONYMOUS_PRINCIPAL } from '../../core/policy/contract.js';
import type { PolicyGate } from '../../core/policy/contract.js';
import type { ModuleRegistry } from '../../core/registry/module-registry.js';
import type { ConfigProvider, StateStore } from '../../core/storage/isolated-stores.js';
import type { SyncApi } from '../../core/sync-api/sync-api.js';
import type { ModuleManifest, RegisteredModule } from '../../core/types.js';
import { DIRECTION_CATALOG, inferModuleDirection, isKnownDirectionId, resolveModuleTargetService } from '../shared/directions.js';
import { isRelayedEvent } from '../shared/event-relay.js';
import {
  buildAuthHeaders,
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
import { ProcessTelemetryTracker, type ProcessTelemetrySnapshot } from '../shared/process-telemetry.js';
import { createServiceSyncApi } from '../shared/sync-api.js';
import { agentsPageHtml } from './agents-page.js';
import { chatPageHtml } from './chat.js';
import { diagnosticsHtml } from './diagnostics.js';
import { handleEcosystemRoute } from './ecosystem-routes.js';
import { homeHtml } from './home.js';
import { journalPageHtml } from './journal-page.js';
import { projectHomeHtml } from './project-home.js';
import { computeLiveRoadmap, roadmapPageHtml, saveRoadmapNote } from './roadmap.js';
import type { TasksModule } from '../../modules/tasks/index.js';
import type { ToolsModule } from '../../modules/tools/index.js';
import { createSseHub } from './sse.js';
import { resolveUiStaticDir, tryServeUiStatic } from './static-ui.js';
import { buildDiagnosticsTopology } from './topology.js';
import { MainProjectPlatform } from './project-platform.js';
import {
  clearServerConsoleLogs,
  getProviderStatuses,
  getServerConsoleLogs,
  installServerConsoleCapture,
  runProviderChat,
  WorkspaceConfigStore,
  type ChatTurnMessage,
  type ProviderId,
} from './workspace.js';
import {
  WorkspaceStructureStore,
  ENTITY_TYPES,
  type BlockDisplayMode,
  type BlockRole,
  type BlockUpdateMode,
  type RelationKind,
  type StructureEntityType,
} from './structure-store.js';
import type { EntityStatus } from './entity-registry.js';
import {
  ListBlockStore,
  type CardComponentCategory,
  type ListBlockMode,
  type ListHeaderConfig,
} from './list-registry.js';
import { signProjectScope } from '../shared/project-scope.js';
import type { ModuleService } from './topology.js';

export interface MainServerOptions {
  port: number;
  builderPort: number;
  runtimePort: number;
  hubPort?: number;
  hubHost?: string;
  registry: ModuleRegistry;
  capabilities?: CapabilityRegistry;
  healthAggregator?: HealthAggregator;
  policyGate?: PolicyGate;
  enforcePolicyOnInvoke?: boolean;
  apiToken?: string;
  syncApi?: SyncApi;
  eventBus: EventBus;
  statusTimeoutMs?: number;
  syncTimeoutMs?: number;
  host?: string;
  uiStaticDir?: string;
  moduleServiceMap?: Readonly<Record<string, ModuleService>>;
  hostInstance?: BootstrapHost;
  watcher?: ModuleWatcher;
  directionRegistry?: DirectionRegistry;
  pluginsDirectory?: string;
  configProvider?: ConfigProvider;
  stateStore?: StateStore;
  getPreviewTelemetry?: () => ProcessTelemetrySnapshot | null;
  projectPlatformStoragePath?: string;
  toolsModule?: ToolsModule;
  tasksModule?: TasksModule;
}

interface ContourStatus {
  service: 'hub' | 'builder' | 'runtime';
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

export type CommunicationMechanism =
  | 'sync_api'
  | 'event_bus'
  | 'event_relay'
  | 'capability_invoke'
  | 'hub_proxy';

interface CommunicationTraceEntry {
  id: number;
  mechanism: CommunicationMechanism;
  source: string;
  target: string;
  process: string;
  operation: string;
  status: 'ok' | 'error' | 'timeout';
  startedAt: string;
  durationMs: number | null;
  correlationId?: string;
  error?: string;
  details?: unknown;
}

interface RemoteProcessProbeResult {
  service: 'hub' | 'builder' | 'runtime';
  port: number;
  status: 'online' | 'offline';
  latencyMs: number;
  telemetry: ProcessTelemetrySnapshot | null;
  error?: ReturnType<typeof createContractError>;
}

interface UploadedFileInput {
  path: string;
  content: string;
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

function normalizeClientHost(rawHost: string | undefined): string {
  const trimmed = rawHost?.trim() ?? '';
  if (trimmed === '' || trimmed === '0.0.0.0' || trimmed === '::' || trimmed === '[::]') {
    return '127.0.0.1';
  }
  if (trimmed.includes(':') && !trimmed.startsWith('[')) {
    return `[${trimmed}]`;
  }
  return trimmed;
}

function sanitizeUploadRelativePath(rawPath: string): string | null {
  if (typeof rawPath !== 'string') return null;
  const trimmed = rawPath.trim();
  if (trimmed.length === 0 || trimmed.includes('\0') || trimmed.includes('\\')) return null;
  if (trimmed.startsWith('/') || trimmed.startsWith('~')) return null;
  const segments = trimmed.split('/').filter(Boolean);
  if (segments.length === 0) return null;
  if (segments.some(seg => seg === '.' || seg === '..')) return null;
  return segments.join('/');
}

async function checkContour(
  service: 'hub' | 'builder' | 'runtime',
  port: number,
  timeoutMs: number,
  host = '127.0.0.1',
): Promise<ContourStatus> {
  const started = performance.now();
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const response = await fetch(`http://${host}:${port}/health`, { signal: controller.signal });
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

async function probeRemoteProcess(
  service: 'hub' | 'builder' | 'runtime',
  port: number,
  timeoutMs: number,
  host = '127.0.0.1',
  apiToken?: string,
): Promise<RemoteProcessProbeResult> {
  const contour = await checkContour(service, port, timeoutMs, host);
  if (contour.status !== 'online') {
    return {
      service,
      port,
      status: 'offline',
      latencyMs: contour.latencyMs,
      telemetry: null,
      ...(contour.error ? { error: contour.error } : {}),
    };
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(`http://${host}:${port}/process`, {
      headers: buildAuthHeaders(apiToken),
      signal: controller.signal,
    });
    if (!res.ok) {
      return { service, port, status: 'online', latencyMs: contour.latencyMs, telemetry: null };
    }
    const parsed = await res.json() as ProcessTelemetrySnapshot;
    return {
      service,
      port,
      status: 'online',
      latencyMs: contour.latencyMs,
      telemetry: typeof parsed?.pid === 'number' ? parsed : null,
    };
  } catch {
    return { service, port, status: 'online', latencyMs: contour.latencyMs, telemetry: null };
  } finally {
    clearTimeout(timer);
  }
}

async function dispatchRemoteSync(
  service: 'hub' | 'builder' | 'runtime',
  port: number,
  request: SyncApiRequest,
  defaultTimeoutMs: number,
  breaker: CircuitBreaker,
  healthAggregator: HealthAggregator,
  host = '127.0.0.1',
  apiToken?: string,
): Promise<SyncApiResponse> {
  const timeoutMs = request.timeoutMs ?? defaultTimeoutMs;
  const correlationId = typeof request.trace?.correlationId === 'string'
    ? request.trace.correlationId
    : undefined;
  const result = await runWithBoundary<SyncApiResponse>(
    async (signal) => {
      const response = await fetch(`http://${host}:${port}/api/sync`, {
        method: 'POST',
        headers: buildAuthHeaders(apiToken, { 'content-type': 'application/json' }),
        body: JSON.stringify(request),
        signal,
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
    },
    { target: service, timeoutMs, breaker },
  );

  healthAggregator.recordCall(service, result.latencyMs, result.ok, `${service}/api/sync`, correlationId);

  if (result.ok) return result.value;

  const normalized = normalizeContractError(result.error, {
    target: service,
    details: { requestId: request.requestId },
  });
  return {
    requestId: request.requestId,
    ok: false,
    error: STANDARD_ERROR_CODES.has(normalized.code) || normalized.code === 'CAPABILITY_UNAVAILABLE'
      ? normalized
      : createContractError('INTERNAL_ERROR', normalized.message, {
          retryable: normalized.retryable, target: service,
          details: { requestId: request.requestId, remoteCode: normalized.code },
        }),
  };
}

export async function createMainServer(options: MainServerOptions): Promise<RunningHttpServer> {
  const timeoutMs = options.statusTimeoutMs ?? 1_000;
  const syncTimeoutMs = options.syncTimeoutMs ?? 1_000;
  if (!Number.isInteger(timeoutMs) || timeoutMs <= 0) throw new TypeError('statusTimeoutMs must be a positive integer');
  if (!Number.isInteger(syncTimeoutMs) || syncTimeoutMs <= 0) throw new TypeError('syncTimeoutMs must be a positive integer');

  const hostInstance = options.hostInstance;
  const registry = hostInstance?.registry ?? options.registry;
  const syncApi = options.syncApi ?? createServiceSyncApi('main');
  const capabilities = options.capabilities ?? hostInstance?.capabilities ?? (() => {
    const fallback = new CapabilityRegistry();
    for (const registered of registry.list()) {
      const capStatus: CapabilityStatus = registered.status === 'running'
        ? 'active'
        : registered.status === 'degraded'
          ? 'degraded'
          : 'unavailable';
      fallback.registerFromManifest(registered.manifest, capStatus);
    }
    return fallback;
  })();
  const healthAggregator = options.healthAggregator ?? hostInstance?.healthAggregator ?? new HealthAggregator(capabilities);
  const directionRegistry = options.directionRegistry ?? hostInstance?.directionRegistry ?? new DirectionRegistry();
  const configProvider = options.configProvider ?? hostInstance?.configProvider;
  const stateStore = options.stateStore ?? hostInstance?.stateStore;
  const pluginsDir = resolve(options.pluginsDirectory ?? options.watcher?.modulesDirectory ?? 'modules');
  const pluginLoader = options.watcher?.loader ?? new ModuleLoader({ directionRegistry });

  const contourBreakers: Record<'hub' | 'builder' | 'runtime', CircuitBreaker> = {
    hub: new CircuitBreaker({ failureThreshold: 3, resetTimeoutMs: 5_000 }),
    builder: new CircuitBreaker({ failureThreshold: 3, resetTimeoutMs: 5_000 }),
    runtime: new CircuitBreaker({ failureThreshold: 3, resetTimeoutMs: 5_000 }),
  };

  const mainTelemetry = new ProcessTelemetryTracker('main');
  const communicationTrace: CommunicationTraceEntry[] = [];
  let nextCommId = 1;
  const recordCommunication = (entry: Omit<CommunicationTraceEntry, 'id'>): void => {
    communicationTrace.push({ id: nextCommId++, ...entry });
    if (communicationTrace.length > 250) {
      communicationTrace.splice(0, communicationTrace.length - 250);
    }
  };

  const trackedIds = (): Set<string> => new Set(options.watcher?.getTrackedModuleIds() ?? []);
  const builtInSourceIds = new Set([
    'journal', 'permissions', 'models', 'local-runtime', 'memory', 'knowledge', 'skills',
    'integrations', 'interaction', 'tools', 'context', 'agents', 'tasks',
    'evaluation', 'orchestrator', 'scheduler',
  ]);
  const builtInModuleIds = new Set(['system.diagnostics', ...builtInSourceIds]);

  const enrichModule = (record: RegisteredModule) => {
    const direction = inferModuleDirection(record.manifest);
    const targetService = resolveModuleTargetService(record.manifest, directionRegistry, options.moduleServiceMap);
    const config = configProvider?.get(record.manifest.id);
    const launchPlan = hostInstance?.getLaunchPlan();
    const launchPlanStatus = launchPlan?.statuses.get(record.manifest.id);
    const launchPlanReasons = launchPlan?.reasons.get(record.manifest.id);
    const watcherTracked = trackedIds().has(record.manifest.id);
    const pendingReload = options.watcher?.hasPendingReload(record.manifest.id) ?? false;
    const sourceType: 'built-in' | 'plugin' | 'manifest' =
      builtInModuleIds.has(record.manifest.id)
        ? 'built-in'
        : watcherTracked
          ? 'plugin'
          : 'manifest';

    return {
      ...record,
      ...(direction !== undefined ? { direction } : {}),
      targetService,
      watcherTracked,
      pendingReload,
      sourceType,
      ...(launchPlanStatus !== undefined ? { launchPlanStatus } : {}),
      ...(launchPlanReasons !== undefined && launchPlanReasons.length > 0 ? { launchPlanReasons: [...launchPlanReasons] } : {}),
      ...(config !== undefined ? { config } : {}),
    };
  };

  const buildDirectionSummaries = () => {
    const allModules = registry.list().map(enrichModule);
    const allCaps = capabilities.list();
    const capsByModule = new Map<string, string[]>();
    for (const cap of allCaps) {
      const list = capsByModule.get(cap.providerModule) ?? [];
      list.push(cap.address);
      capsByModule.set(cap.providerModule, list);
    }

    return DIRECTION_CATALOG.map((meta) => {
      const targetService = directionRegistry.getTargetService(meta.id) ?? meta.defaultTargetService;
      const matched = allModules.filter((m) => m.direction === meta.id);
      const capSet = new Set<string>();
      for (const mod of matched) {
        for (const addr of capsByModule.get(mod.manifest.id) ?? []) capSet.add(addr);
        for (const prov of mod.manifest.provides) {
          capSet.add(resolveProvidedAddress(prov));
        }
      }
      return {
        direction: meta.id,
        label: meta.label,
        targetService,
        moduleCount: matched.length,
        runningCount: matched.filter((m) => m.status === 'running').length,
        degradedCount: matched.filter((m) => m.status === 'degraded').length,
        failedCount: matched.filter((m) => m.status === 'failed').length,
        capabilities: [...capSet],
        modules: matched,
      };
    });
  };

  const hubHost = normalizeClientHost(options.hubHost);
  const apiToken = resolveApiToken(options.apiToken);
  const uiStaticDir = resolveUiStaticDir(options.uiStaticDir);
  const sseHub = createSseHub(options.eventBus);
  const trustedBuilderOrigins = [`http://127.0.0.1:${options.builderPort}`, `http://localhost:${options.builderPort}`];
  installServerConsoleCapture();
  const workspaceStoragePath = options.projectPlatformStoragePath !== undefined
    ? join(dirname(resolve(options.projectPlatformStoragePath)), 'workspace.json')
    : resolve(process.env.MAIN_WORKSPACE_STORAGE_PATH ?? '.onecoreai/main/workspace.json');
  const workspaceStore = new WorkspaceConfigStore(workspaceStoragePath);
  const structureStoragePath = options.projectPlatformStoragePath !== undefined
    ? join(dirname(resolve(options.projectPlatformStoragePath)), 'chat-builder.json')
    : resolve(process.env.MAIN_STRUCTURE_STORAGE_PATH ?? '.onecoreai/main/chat-builder.json');
  const structureStore = new WorkspaceStructureStore(structureStoragePath);
  const listRegistryStoragePath = options.projectPlatformStoragePath !== undefined
    ? join(dirname(resolve(options.projectPlatformStoragePath)), 'list-registry.json')
    : resolve(process.env.MAIN_LIST_REGISTRY_STORAGE_PATH ?? '.onecoreai/main/list-registry.json');
  const listBlockStore = new ListBlockStore(listRegistryStoragePath);
  const projectPlatform = new MainProjectPlatform(options.projectPlatformStoragePath, trustedBuilderOrigins, options.builderPort);
  try { projectPlatform.initialize(); }
  catch (error) { projectPlatform.close(); throw error; }

  // Bind real host Builder / OneCore Studio tools into the unified Tools module
  if (options.toolsModule !== undefined) {
    options.toolsModule.registerHostHandler('builder.projects.list', () => ({
      projects: projectPlatform.listProjectsForAgent(),
    }));
    options.toolsModule.registerHostHandler('builder.project.create', (input, ctx) => {
      const name = typeof input.name === 'string' ? input.name : '';
      const description = typeof input.description === 'string' ? input.description : undefined;
      return projectPlatform.createProjectForAgent({
        name,
        ...(description !== undefined ? { description } : {}),
        ownerId: ctx.callerId,
      });
    });
    options.toolsModule.registerHostHandler('builder.project.delete', (input) => {
      const projectId = typeof input.projectId === 'string' ? input.projectId.trim() : '';
      return projectPlatform.deleteProjectForAgent(projectId);
    });
    options.toolsModule.registerHostHandler('builder.structure.get', () => structureStore.get());
    options.toolsModule.registerHostHandler('builder.entity.create', (input) => {
      const name = typeof input.name === 'string' ? input.name.trim() : '';
      if (!name) throw new TypeError('builder.entity.create requires name');
      const rawType = typeof input.type === 'string' ? input.type.trim() : 'block';
      const entityType: StructureEntityType = ENTITY_TYPES.has(rawType as StructureEntityType)
        ? (rawType as StructureEntityType)
        : 'block';
      return structureStore.createEntity({
        name,
        type: entityType,
        ...(typeof input.description === 'string' ? { description: input.description } : {}),
      });
    });
  }

  // Bind optional HUB session task sync hook into Tasks module
  if (options.tasksModule !== undefined && options.hubPort !== undefined) {
    const hubPortRef = options.hubPort;
    options.tasksModule.setHubSyncHook(async (task) => {
      if (!task.sessionId) return;
      await fetch(`http://${hubHost}:${hubPortRef}/api/hub/sessions/${encodeURIComponent(task.sessionId)}/task`, {
        method: 'PATCH',
        headers: buildAuthHeaders(apiToken, { 'content-type': 'application/json' }),
        body: JSON.stringify({
          operationId: task.operationId,
          status: task.status,
          progress: task.progress,
          title: task.title,
        }),
        signal: AbortSignal.timeout(3000),
      }).catch(() => undefined);
    });
  }
  const unsubscribeComms = options.eventBus.observe((envelope) => {
    const payloadObj = typeof envelope.payload === 'object' && envelope.payload !== null
      ? envelope.payload as Record<string, unknown>
      : undefined;
    recordCommunication({
      mechanism: payloadObj?.relayed === true ? 'event_relay' : 'event_bus',
      source: envelope.sourceModuleId,
      target: 'event-bus',
      process: 'main',
      operation: envelope.eventName,
      status: envelope.eventName.includes('failed') ? 'error' : 'ok',
      startedAt: envelope.timestamp,
      durationMs: null,
      ...(envelope.correlationId !== undefined ? { correlationId: envelope.correlationId } : {}),
      details: {
        eventId: envelope.eventId,
        contractVersion: envelope.contractVersion,
        ...(envelope.causationId !== undefined ? { causationId: envelope.causationId } : {}),
      },
    });
  });
  const shouldEnforcePolicy = options.policyGate !== undefined && options.enforcePolicyOnInvoke !== false;
  let mainPort = options.port;
  let server: RunningHttpServer;
  try {
    server = await startHttpServer(async (request, response) => {
    mainTelemetry.trackIncoming(response);
    const path = request.url?.split('?')[0] ?? '/';
    if (request.method === 'GET' && path === '/') {
      response.statusCode = 200;
      response.setHeader('content-type', 'text/html; charset=utf-8');
      response.setHeader('cache-control', 'no-store');
      response.end(homeHtml({
        mainPort,
        builderPort: options.builderPort,
        runtimePort: options.runtimePort,
        ...(options.hubPort !== undefined ? { hubPort: options.hubPort } : {}),
      }));
      return;
    }
    if (request.method === 'GET' && path === '/chat') {
      response.statusCode = 200;
      response.setHeader('content-type', 'text/html; charset=utf-8');
      response.setHeader('cache-control', 'no-store');
      response.end(chatPageHtml());
      return;
    }
    if (request.method === 'GET' && path === '/journal') {
      response.statusCode = 200;
      response.setHeader('content-type', 'text/html; charset=utf-8');
      response.setHeader('cache-control', 'no-store');
      response.end(journalPageHtml());
      return;
    }
    if (request.method === 'GET' && path === '/agents') {
      response.statusCode = 200;
      response.setHeader('content-type', 'text/html; charset=utf-8');
      response.setHeader('cache-control', 'no-store');
      response.end(agentsPageHtml());
      return;
    }
    if (request.method === 'GET' && path === '/roadmap') {
      response.statusCode = 200;
      response.setHeader('content-type', 'text/html; charset=utf-8');
      response.setHeader('cache-control', 'no-store');
      response.end(roadmapPageHtml());
      return;
    }
    if (request.method === 'GET' && path === '/api/roadmap') {
      const snapshot = await computeLiveRoadmap({
        registry,
        capabilities,
        contourHealth: async () => {
          const [hubS, builderS, runtimeS] = await Promise.all([
            options.hubPort !== undefined ? checkContour('hub', options.hubPort, timeoutMs, hubHost) : Promise.resolve({ status: 'offline' as const }),
            checkContour('builder', options.builderPort, timeoutMs),
            checkContour('runtime', options.runtimePort, timeoutMs),
          ]);
          const online = 1 + (hubS.status === 'online' ? 1 : 0) + (builderS.status === 'online' ? 1 : 0) + (runtimeS.status === 'online' ? 1 : 0);
          return { online, total: 4 };
        },
      });
      sendJson(response, 200, snapshot);
      return;
    }
    if (request.method === 'POST' && path === '/api/roadmap/notes') {
      if (!projectPlatform.isTrustedBrowserRequest(request)) {
        await readJsonBody(request).catch(() => undefined);
        sendJson(response, 403, { error: 'Origin check failed' });
        return;
      }
      try {
        const body = await readJsonBody(request);
        const saved = saveRoadmapNote(body);
        sendJson(response, 200, { ok: true, notesCount: Object.keys(saved.notes).length });
      } catch (error) {
        sendFailure(response, 'unknown', invalidRequestError(error instanceof Error ? error.message : 'Invalid roadmap note'));
      }
      return;
    }
    if (await handleEcosystemRoute(request, response, path, capabilities, projectPlatform)) {
      return;
    }
    if (request.method === 'GET' && path === '/diagnostics') {
      response.statusCode = 200;
      response.setHeader('content-type', 'text/html; charset=utf-8');
      response.setHeader('cache-control', 'no-store');
      response.end(diagnosticsHtml());
      return;
    }
    if ((request.method === 'GET' || request.method === 'HEAD') && path === '/project') {
      response.statusCode = 302;
      response.setHeader('location', '/project/');
      response.end();
      return;
    }
    if ((request.method === 'GET' || request.method === 'HEAD') && (path === '/project/' || /^\/project\/[0-9a-f-]{36}$/i.test(path))) {
      const requestedProjectId = path.length > '/project/'.length ? path.slice('/project/'.length) : '';
      response.statusCode = 200;
      response.setHeader('content-type', 'text/html; charset=utf-8');
      response.setHeader('cache-control', 'no-store');
      if (request.method === 'HEAD') response.end();
      else response.end(projectHomeHtml(requestedProjectId));
      return;
    }
    if ((request.method === 'GET' || request.method === 'HEAD') && path === '/studio') {
      response.statusCode = 302;
      response.setHeader('location', '/studio/');
      response.end();
      return;
    }
    if ((request.method === 'GET' || request.method === 'HEAD') && path.startsWith('/studio/')) {
      const targetSubpath = path.slice('/studio'.length);
      let decodedSubpath = targetSubpath;
      try { decodedSubpath = decodeURIComponent(targetSubpath); }
      catch {
        sendJson(response, 400, { error: 'Invalid path encoding' });
        return;
      }
      if (
        decodedSubpath.includes('\0') ||
        decodedSubpath.includes('\\') ||
        decodedSubpath.split('/').some(segment => segment === '..')
      ) {
        sendJson(response, 400, { error: 'Invalid path' });
        return;
      }
      const allowedStudioAsset =
        decodedSubpath === '/' ||
        decodedSubpath === '/builder.js' ||
        decodedSubpath === '/builder.css' ||
        decodedSubpath.startsWith('/assets/');
      if (!allowedStudioAsset) {
        sendJson(response, 404, { error: 'Studio asset not found' });
        return;
      }
      if (options.builderPort <= 0) {
        response.statusCode = 503;
        response.setHeader('content-type', 'text/html; charset=utf-8');
        response.setHeader('cache-control', 'no-store');
        response.end('<!doctype html><html lang="ru"><head><meta charset="utf-8"><title>OneCore Studio недоступна</title></head><body style="font-family:system-ui,sans-serif;padding:32px;max-width:560px;margin:0 auto"><h1>OneCore Studio не настроена</h1><p>Контур Builder не запущен или отключён.</p><p><a href="/">← Вернуться на главную</a> · <a href="/ui/">Управление системой</a></p></body></html>');
        return;
      }
      try {
        const remote = await fetch(`http://127.0.0.1:${options.builderPort}${targetSubpath}`, {
          method: request.method,
          signal: AbortSignal.timeout(timeoutMs),
        });
        response.statusCode = remote.status;
        const contentType = remote.headers.get('content-type');
        const cacheControl = remote.headers.get('cache-control');
        const nosniff = remote.headers.get('x-content-type-options');
        if (contentType !== null) response.setHeader('content-type', contentType);
        if (cacheControl !== null) response.setHeader('cache-control', cacheControl);
        if (nosniff !== null) response.setHeader('x-content-type-options', nosniff);
        if (request.method === 'HEAD') {
          response.end();
        } else {
          response.end(Buffer.from(new Uint8Array(await remote.arrayBuffer())));
        }
      } catch {
        response.statusCode = 503;
        response.setHeader('content-type', 'text/html; charset=utf-8');
        response.setHeader('cache-control', 'no-store');
        response.end(`<!doctype html><html lang="ru"><head><meta charset="utf-8"><title>OneCore Studio недоступна</title></head><body style="font-family:system-ui,sans-serif;padding:32px;max-width:560px;margin:0 auto"><h1>Контур Builder (:${options.builderPort}) недоступен</h1><p>Запустите сервис Builder, чтобы открыть OneCore Studio.</p><p><a href="/">← Вернуться на главную</a> · <a href="/ui/">Управление системой</a></p></body></html>`);
      }
      return;
    }
    if (tryServeUiStatic(request.method, path, response, uiStaticDir)) {
      return;
    }
    if (request.method === 'GET' && path === '/health') {
      sendJson(response, 200, { service: 'main', status: 'online' });
      return;
    }
    const requestOrigin = request.headers?.origin;
    const requestHost = request.headers?.host;
    const allowedBuilderOrigin = typeof requestOrigin === 'string' && (
      trustedBuilderOrigins.includes(requestOrigin) ||
      (typeof requestHost === 'string' && (() => {
        try {
          const originUrl = new URL(requestOrigin);
          const hostUrl = new URL('http://' + requestHost);
          return originUrl.protocol === 'http:' &&
            originUrl.hostname.toLowerCase() === hostUrl.hostname.toLowerCase() &&
            originUrl.port === String(options.builderPort);
        } catch { return false; }
      })())
    );
    if (allowedBuilderOrigin && typeof requestOrigin === 'string') {
      response.setHeader('access-control-allow-origin', requestOrigin);
      response.setHeader('access-control-allow-credentials', 'true');
      response.setHeader('vary', 'Origin');
    }
    if (request.method === 'OPTIONS' && path.startsWith('/api/')) {
      if (!allowedBuilderOrigin) {
        sendJson(response, 403, { error: 'Origin is not allowed' });
        return;
      }
      response.statusCode = 204;
      response.setHeader('access-control-allow-methods', 'GET,POST,PUT,PATCH,DELETE,OPTIONS');
      response.setHeader('access-control-allow-headers', 'content-type');
      response.setHeader('access-control-max-age', '600');
      response.end();
      return;
    }
    if (path === '/api/builder/layout' && (request.method === 'GET' || request.method === 'PUT')) {
      if (request.method === 'PUT' && !projectPlatform.isTrustedBrowserRequest(request)) {
        await readJsonBody(request).catch(() => undefined);
        sendJson(response, 403, { error: 'Origin check failed' });
        return;
      }
      if (!projectPlatform.getAuthenticatedUser(request)) {
        sendJson(response, 401, { error: 'Authentication required' });
        return;
      }
      if (!apiToken && !projectPlatform.isOpenWorkspaceMode()) {
        sendJson(response, 503, { error: 'Main-to-Builder service credentials are not configured' });
        return;
      }
      try {
        let body: unknown;
        if (request.method === 'PUT') body = await readJsonBody(request);
        const remote = await fetch('http://127.0.0.1:' + options.builderPort + '/api/layout', {
          method: request.method,
          headers: {
            ...(apiToken ? { authorization: 'Bearer ' + apiToken } : {}),
            ...(request.method === 'PUT' ? { 'content-type': 'application/json' } : {}),
          },
          ...(request.method === 'PUT' ? { body: JSON.stringify(body) } : {}),
          signal: AbortSignal.timeout(timeoutMs),
        });
        const remoteBody: unknown = await remote.json().catch(() => null);
        sendJson(response, remote.status, remoteBody);
      } catch (error) {
        sendJson(response, 503, { error: 'Builder layout service unavailable', detail: error instanceof Error ? error.message : 'unknown error' });
      }
      return;
    }
    const builderScopeMatch = request.method === 'GET'
      ? path.match(/^\/api\/projects\/([0-9a-f-]{36})\/builder-context$/i)
      : null;
    if (builderScopeMatch) {
      const projectId = builderScopeMatch[1]!;
      const scope = projectPlatform.resolveProjectScope(request, projectId);
      if (!scope) {
        sendFailure(response, 'unknown', unauthorizedError(path), 404);
        return;
      }
      const scopeSecret = process.env.ONECORE_INTERNAL_SECRET ?? apiToken;
      if (!scopeSecret || !apiToken) {
        sendFailure(response, 'unknown', createContractError('CAPABILITY_UNAVAILABLE', 'Secure Main-to-Builder credentials are not configured', {
          retryable: false, target: 'builder',
        }), 503);
        return;
      }
      try {
        const scopeToken = signProjectScope({ userId: scope.userId, projectId: scope.projectId, role: scope.role }, scopeSecret);
        const remote = await fetch('http://127.0.0.1:' + options.builderPort + '/internal/project-scope', {
          method: 'POST',
          headers: {
            authorization: 'Bearer ' + apiToken,
            'x-onecore-project-scope': scopeToken,
          },
          signal: AbortSignal.timeout(timeoutMs),
        });
        const remoteBody: unknown = await remote.json().catch(() => null);
        if (!remote.ok) {
          sendFailure(response, 'unknown', createContractError('CAPABILITY_UNAVAILABLE', 'Builder rejected the project scope', {
            retryable: remote.status >= 500, target: 'builder', details: { status: remote.status },
          }), remote.status === 401 || remote.status === 403 ? 502 : 503);
          return;
        }
        sendJson(response, 200, { projectId, builder: remoteBody });
      } catch (error) {
        sendFailure(response, 'unknown', createContractError('CAPABILITY_UNAVAILABLE', 'Builder project-scope handoff failed', {
          retryable: true, target: 'builder', details: { message: error instanceof Error ? error.message : 'unknown error' },
        }), 503);
      }
      return;
    }
    if (await projectPlatform.handle(request, response)) return;
    if (!isAuthorizedRequest(request, apiToken)) {
      sendFailure(response, 'unknown', unauthorizedError(path), 401);
      return;
    }
    if (request.method === 'GET' && path === '/process') {
      sendJson(response, 200, mainTelemetry.snapshot(mainPort, { host: options.host ?? '127.0.0.1' }));
      return;
    }
    if (request.method === 'GET' && path === '/status') {
      const [builder, runtime, hub] = await Promise.all([
        checkContour('builder', options.builderPort, timeoutMs),
        checkContour('runtime', options.runtimePort, timeoutMs),
        options.hubPort !== undefined ? checkContour('hub', options.hubPort, timeoutMs, hubHost) : Promise.resolve(undefined),
      ]);
      const preview = options.getPreviewTelemetry?.() ?? null;
      sendJson(response, 200, {
        service: 'main', status: 'online',
        main: { service: 'main', port: mainPort, status: 'online' },
        modules: registry.list().map(enrichModule),
        contours: {
          builder,
          runtime,
          ...(hub !== undefined ? { hub } : {}),
        },
        ...(preview !== null ? { previewProxy: { ...preview, status: 'online' } } : {}),
      });
      return;
    }
    if (request.method === 'GET' && path === '/api/diagnostics/processes') {
      const [hubProbe, builderProbe, runtimeProbe] = await Promise.all([
        options.hubPort !== undefined
          ? probeRemoteProcess('hub', options.hubPort, timeoutMs, hubHost, apiToken)
          : Promise.resolve(null),
        probeRemoteProcess('builder', options.builderPort, timeoutMs, '127.0.0.1', apiToken),
        probeRemoteProcess('runtime', options.runtimePort, timeoutMs, '127.0.0.1', apiToken),
      ]);
      const mainSnap = mainTelemetry.snapshot(mainPort, { host: options.host ?? '127.0.0.1' });
      const previewSnap = options.getPreviewTelemetry?.() ?? null;
      const processes = [
        {
          service: 'main',
          configured: true,
          status: 'online' as const,
          port: mainPort,
          latencyMs: 0,
          pid: mainSnap.pid,
          startedAt: mainSnap.startedAt,
          uptimeMs: mainSnap.uptimeMs,
          incomingRequests: mainSnap.incomingRequests,
          outgoingRequests: mainSnap.outgoingRequests,
          errors: mainSnap.errors,
          outgoingErrors: mainSnap.outgoingErrors,
          memoryRssBytes: mainSnap.memoryRssBytes,
          heapUsedBytes: mainSnap.heapUsedBytes,
          circuitBreaker: 'not-applicable' as const,
          error: null,
        },
        ...[hubProbe, builderProbe, runtimeProbe].map((probe, idx) => {
          const svc = (['hub', 'builder', 'runtime'] as const)[idx]!;
          const configuredPort = svc === 'hub' ? options.hubPort : svc === 'builder' ? options.builderPort : options.runtimePort;
          return {
            service: svc,
            configured: configuredPort !== undefined && configuredPort > 0,
            status: probe === null ? 'unavailable' as const : probe.status,
            port: configuredPort ?? null,
            latencyMs: probe !== null ? probe.latencyMs : null,
            pid: probe?.telemetry?.pid ?? null,
            startedAt: probe?.telemetry?.startedAt ?? null,
            uptimeMs: probe?.telemetry?.uptimeMs ?? null,
            incomingRequests: probe?.telemetry?.incomingRequests ?? null,
            outgoingRequests: probe?.telemetry?.outgoingRequests ?? null,
            errors: probe?.telemetry?.errors ?? null,
            outgoingErrors: probe?.telemetry?.outgoingErrors ?? null,
            memoryRssBytes: probe?.telemetry?.memoryRssBytes ?? null,
            heapUsedBytes: probe?.telemetry?.heapUsedBytes ?? null,
            circuitBreaker: contourBreakers[svc].getState(),
            error: probe?.error ?? null,
          };
        }),
        {
          service: 'preview-proxy' as const,
          configured: previewSnap !== null,
          status: previewSnap !== null ? 'online' as const : 'unavailable' as const,
          port: previewSnap?.port ?? null,
          targetPort: previewSnap?.targetPort ?? mainPort,
          latencyMs: null,
          pid: previewSnap?.pid ?? null,
          startedAt: previewSnap?.startedAt ?? null,
          uptimeMs: previewSnap?.uptimeMs ?? null,
          incomingRequests: previewSnap?.incomingRequests ?? null,
          outgoingRequests: previewSnap?.outgoingRequests ?? null,
          errors: previewSnap?.errors ?? null,
          outgoingErrors: previewSnap?.outgoingErrors ?? null,
          memoryRssBytes: previewSnap?.memoryRssBytes ?? null,
          heapUsedBytes: previewSnap?.heapUsedBytes ?? null,
          circuitBreaker: 'not-applicable' as const,
          error: null,
        },
      ];
      sendJson(response, 200, {
        generatedAt: new Date().toISOString(),
        sseClients: sseHub.clientCount(),
        processes,
      });
      return;
    }
    if (request.method === 'GET' && path === '/api/diagnostics/logs') {
      const url = new URL(request.url ?? '/', 'http://127.0.0.1');
      const moduleId = url.searchParams.get('moduleId') ?? undefined;
      const correlationId = url.searchParams.get('correlationId') ?? undefined;
      const requestedLimit = Number(url.searchParams.get('limit') ?? 150);
      const limit = Number.isInteger(requestedLimit) ? Math.min(500, Math.max(1, requestedLimit)) : 150;
      const plan = hostInstance?.getLaunchPlan();
      const launchPlan = plan
        ? {
            order: plan.order.map(m => m.id),
            statuses: Object.fromEntries(plan.statuses.entries()),
            reasons: Object.fromEntries([...plan.reasons.entries()].map(([id, reasons]) => [id, [...reasons]])),
          }
        : null;
      sendJson(response, 200, {
        generatedAt: new Date().toISOString(),
        logs: healthAggregator.getLogs({
          ...(moduleId !== undefined && moduleId.length > 0 ? { moduleId } : {}),
          ...(correlationId !== undefined && correlationId.length > 0 ? { correlationId } : {}),
          limit,
        }).slice().reverse(),
        breakers: {
          hub: contourBreakers.hub.getState(),
          builder: contourBreakers.builder.getState(),
          runtime: contourBreakers.runtime.getState(),
        },
        launchPlan,
      });
      return;
    }
    if (request.method === 'GET' && path === '/api/diagnostics/communications') {
      const url = new URL(request.url ?? '/', 'http://127.0.0.1');
      const mechanism = url.searchParams.get('mechanism') ?? 'all';
      const requestedLimit = Number(url.searchParams.get('limit') ?? 100);
      const limit = Number.isInteger(requestedLimit) ? Math.min(250, Math.max(1, requestedLimit)) : 100;
      const items = communicationTrace
        .filter(item => mechanism === 'all' || item.mechanism === mechanism)
        .slice(-limit)
        .reverse();
      sendJson(response, 200, {
        generatedAt: new Date().toISOString(),
        sseClients: sseHub.clientCount(),
        entries: items,
        total: communicationTrace.length,
      });
      return;
    }
    if (request.method === 'GET' && path === '/api/diagnostics/topology') {
      const [builder, runtime, hub] = await Promise.all([
        checkContour('builder', options.builderPort, timeoutMs),
        checkContour('runtime', options.runtimePort, timeoutMs),
        options.hubPort !== undefined ? checkContour('hub', options.hubPort, timeoutMs, hubHost) : Promise.resolve(undefined),
      ]);
      const generatedAt = new Date().toISOString();
      sendJson(response, 200, buildDiagnosticsTopology(registry, {
        main: { reachable: true, latencyMs: 0, lastCheckedAt: generatedAt, errorCode: null },
        ...(hub !== undefined ? {
          hub: {
            reachable: hub.status === 'online',
            latencyMs: hub.latencyMs,
            lastCheckedAt: generatedAt,
            errorCode: hub.error?.code ?? null,
          },
        } : {}),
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
      }, options.moduleServiceMap, generatedAt, directionRegistry));
      return;
    }
    if (request.method === 'GET' && path === '/api/events/stream') {
      sseHub.handleRequest(request, response);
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

    // D.9: Directions API
    if (request.method === 'GET' && path === '/api/directions') {
      const directions = buildDirectionSummaries();
      sendJson(response, 200, { directions, count: directions.length });
      return;
    }
    const dirModulesMatch = /^\/api\/directions\/([^/]+)\/modules$/.exec(path);
    if (request.method === 'GET' && dirModulesMatch !== null) {
      const rawDir = decodeURIComponent(dirModulesMatch[1]!);
      if (!isKnownDirectionId(rawDir)) {
        sendFailure(response, 'unknown', notFoundError(path), 404);
        return;
      }
      const summary = buildDirectionSummaries().find((item) => item.direction === rawDir);
      sendJson(response, 200, {
        direction: rawDir,
        label: summary?.label ?? rawDir,
        targetService: summary?.targetService ?? 'main',
        modules: summary?.modules ?? [],
        count: summary?.modules.length ?? 0,
      });
      return;
    }

    // D.9: Modules list, upload, inspect, lifecycle & delete API
    if (request.method === 'GET' && path === '/api/modules') {
      const modules = registry.list().map(enrichModule);
      sendJson(response, 200, { modules, count: modules.length });
      return;
    }

    if (request.method === 'POST' && path === '/api/modules/upload') {
      let body: unknown;
      try { body = await readJsonBody(request); }
      catch (error) {
        sendFailure(response, 'unknown', invalidRequestError(error instanceof Error ? error.message : 'Invalid JSON body'), 400);
        return;
      }
      const rec = (typeof body === 'object' && body !== null ? body : {}) as Record<string, unknown>;
      const rawFiles = Array.isArray(rec.files) ? rec.files : [];
      const confirm = rec.confirm === true;

      if (rawFiles.length === 0) {
        sendFailure(response, 'unknown', invalidRequestError('files array must be non-empty'), 400);
        return;
      }

      const sanitizedFiles: UploadedFileInput[] = [];
      const errors: string[] = [];
      for (let i = 0; i < rawFiles.length; i += 1) {
        const item = rawFiles[i] as Partial<UploadedFileInput> | null;
        if (!item || typeof item.path !== 'string' || typeof item.content !== 'string') {
          errors.push(`files[${i}] must contain string path and content`);
          continue;
        }
        const safePath = sanitizeUploadRelativePath(item.path);
        if (safePath === null) {
          errors.push(`Unsafe file path: ${item.path}`);
          continue;
        }
        sanitizedFiles.push({ path: safePath, content: item.content });
      }

      const manifestFile = sanitizedFiles.find((f) => f.path === 'manifest.json');
      let parsedManifest: ModuleManifest | undefined;
      let moduleId = '';
      let direction: string | undefined;
      let targetService = 'main';
      let provides: string[] = [];
      let requires: string[] = [];
      let permissions: string[] = [];

      if (manifestFile === undefined) {
        errors.push('manifest.json is required');
      } else {
        try {
          const parsedJson: unknown = JSON.parse(manifestFile.content);
          validateManifest(parsedJson);
          validateModuleCompatibility(parsedJson, DEFAULT_HOST_API_VERSION);
          validateModulePermissions(parsedJson);
          parsedManifest = parsedJson;
          moduleId = parsedJson.id;
          direction = inferModuleDirection(parsedJson);
          targetService = resolveModuleTargetService(parsedJson, directionRegistry, options.moduleServiceMap);
          provides = parsedJson.provides.map((p) => resolveProvidedAddress(p));
          requires = [
            ...(parsedJson.requires ?? []).map((r) => `${r.address}${r.optional ? ' (optional)' : ''}`),
            ...(parsedJson.dependencies ?? []).map((d) => `${d.id}@${d.version}${d.optional ? ' (optional)' : ''}`),
          ];
          permissions = [...parsedJson.permissions];

          if (registry.get(moduleId) !== undefined) {
            errors.push(`Module "${moduleId}" is already registered`);
          }
        } catch (error) {
          errors.push(error instanceof Error ? error.message : 'Invalid manifest.json');
        }
      }

      const hasEntryFile = sanitizedFiles.some((f) =>
        ['src/index.js', 'src/index.mjs', 'index.js', 'index.mjs'].includes(f.path),
      );
      if (!hasEntryFile) {
        errors.push('Module entry file is required (src/index.js, src/index.mjs, index.js, or index.mjs)');
      }

      const preview = {
        moduleId,
        valid: errors.length === 0 && parsedManifest !== undefined,
        ...(direction !== undefined ? { direction } : {}),
        targetService,
        provides,
        requires,
        permissions,
        errors,
      };

      if (!confirm) {
        sendJson(response, 200, { preview, installed: false });
        return;
      }

      if (!preview.valid || parsedManifest === undefined) {
        sendJson(response, 400, { preview, installed: false });
        return;
      }

      const moduleTargetDir = resolve(pluginsDir, parsedManifest.id);
      if (!moduleTargetDir.startsWith(pluginsDir + '/') && moduleTargetDir !== pluginsDir) {
        sendFailure(response, 'unknown', invalidRequestError('Invalid module target directory'), 400);
        return;
      }

      try {
        await mkdir(moduleTargetDir, { recursive: true });
        for (const file of sanitizedFiles) {
          const dest = resolve(moduleTargetDir, file.path);
          if (!dest.startsWith(moduleTargetDir + '/')) {
            throw new Error(`Refusing write outside module directory: ${file.path}`);
          }
          await mkdir(dirname(dest), { recursive: true });
          await writeFile(dest, file.content);
        }

        let registeredRecord: RegisteredModule;
        if (options.watcher !== undefined) {
          registeredRecord = await options.watcher.loadAndRegisterDirectory(moduleTargetDir, parsedManifest.id);
        } else if (hostInstance !== undefined) {
          const loaded = await pluginLoader.loadFromDirectory(moduleTargetDir, { expectedId: parsedManifest.id });
          registeredRecord = await hostInstance.registerDynamicModule(loaded.manifest, loaded.adapter, { autoStart: true });
        } else {
          const loaded = await pluginLoader.loadFromDirectory(moduleTargetDir, { expectedId: parsedManifest.id });
          registeredRecord = registry.register(loaded.manifest);
          capabilities.registerFromManifest(loaded.manifest, 'unavailable', 0, 'host not attached');
        }

        sendJson(response, 200, {
          preview,
          installed: true,
          module: enrichModule(registeredRecord),
        });
      } catch (error) {
        await rm(moduleTargetDir, { recursive: true, force: true }).catch(() => undefined);
        if (hostInstance !== undefined) {
          await hostInstance.unregisterModule(parsedManifest.id).catch(() => undefined);
        } else {
          registry.unregister(parsedManifest.id);
          capabilities.unregisterModule(parsedManifest.id);
        }
        const message = error instanceof Error ? error.message : 'Module installation failed';
        sendJson(response, 400, {
          preview: { ...preview, valid: false, errors: [message] },
          installed: false,
        });
      }
      return;
    }

    const moduleActionMatch = /^\/api\/modules\/([^/]+)\/(start|stop|reload)$/.exec(path);
    if (request.method === 'POST' && moduleActionMatch !== null) {
      const moduleId = decodeURIComponent(moduleActionMatch[1]!);
      const action = moduleActionMatch[2]! as 'start' | 'stop' | 'reload';
      const existing = registry.get(moduleId);
      if (existing === undefined) {
        sendFailure(response, 'unknown', notFoundError(path), 404);
        return;
      }

      try {
        if (action === 'start') {
          if (hostInstance !== undefined) {
            await hostInstance.startModule(moduleId);
          } else {
            registry.updateStatus(moduleId, 'running');
            capabilities.markModuleActive(moduleId);
          }
        } else if (action === 'stop') {
          if (hostInstance !== undefined) {
            await hostInstance.stopModule(moduleId);
          } else {
            registry.updateStatus(moduleId, 'stopped');
            capabilities.markModuleUnavailable(moduleId, 'module stopped');
          }
        } else {
          const pluginDir = join(pluginsDir, moduleId);
          const isBuiltIn = builtInModuleIds.has(moduleId);
          const isWatcherTracked = trackedIds().has(moduleId);
          const pluginCandidate = join(pluginDir, 'manifest.json');
          const shouldReloadPlugin = (!isBuiltIn || isWatcherTracked) && existsSync(pluginCandidate);
          if (shouldReloadPlugin && options.watcher !== undefined) {
            await options.watcher.reloadModule(moduleId);
          } else if (shouldReloadPlugin && hostInstance !== undefined) {
            const loaded = await pluginLoader.loadFromDirectory(pluginDir, { expectedId: moduleId });
            await hostInstance.unregisterModule(moduleId);
            await hostInstance.registerDynamicModule(loaded.manifest, loaded.adapter, { autoStart: true });
          } else if (hostInstance !== undefined) {
            await hostInstance.stopModule(moduleId);
            await hostInstance.startModule(moduleId);
          } else {
            registry.updateStatus(moduleId, 'running');
            capabilities.markModuleActive(moduleId);
          }
        }

        const updated = registry.get(moduleId);
        sendJson(response, 200, { ok: true, status: updated?.status ?? 'unknown' });
      } catch (error) {
        const normalized = normalizeContractError(error, { target: moduleId });
        recordError(normalized, `module-${action}`, { moduleId });
        sendFailure(response, 'unknown', normalized, 400);
      }
      return;
    }

    const moduleItemMatch = /^\/api\/modules\/([^/]+)$/.exec(path);
    if (moduleItemMatch !== null) {
      const moduleId = decodeURIComponent(moduleItemMatch[1]!);
      if (request.method === 'GET') {
        const found = registry.get(moduleId);
        if (found === undefined) {
          sendFailure(response, 'unknown', notFoundError(path), 404);
          return;
        }
        const snap = healthAggregator.snapshot();
        const healthEntry = snap.modules.find((entry) => entry.moduleId === moduleId);
        const modCaps = capabilities.list({ providerModule: moduleId });
        const config = configProvider?.get(moduleId) ?? {};
        const stateSnapshot = stateStore?.snapshot(moduleId) ?? {};

        sendJson(response, 200, {
          ...enrichModule(found),
          ...(healthEntry !== undefined ? { health: healthEntry } : {}),
          config,
          stateSnapshot,
          capabilities: modCaps,
        });
        return;
      }

      if (request.method === 'DELETE') {
        const found = registry.get(moduleId);
        if (found === undefined) {
          sendFailure(response, 'unknown', notFoundError(path), 404);
          return;
        }
        if (moduleId === 'system.diagnostics') {
          sendFailure(response, 'unknown', invalidRequestError('Cannot delete core diagnostics module'), 400);
          return;
        }

        if (options.watcher !== undefined) {
          await options.watcher.removeModule(moduleId);
        } else if (hostInstance !== undefined) {
          await hostInstance.unregisterModule(moduleId);
        } else {
          registry.unregister(moduleId);
          capabilities.unregisterModule(moduleId);
        }

        // Remove uploaded/external plugin directory if present (never destroy tracked built-in module sources).
        const pluginDir = resolve(pluginsDir, moduleId);
        const isBuiltInSource = builtInSourceIds.has(moduleId);
        if (!isBuiltInSource && existsSync(pluginDir) && pluginDir.startsWith(pluginsDir + '/')) {
          await rm(pluginDir, { recursive: true, force: true }).catch(() => undefined);
        }

        sendJson(response, 200, { ok: true, deleted: true });
        return;
      }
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
      sendJson(response, 200, {
        capabilities: entries,
        count: entries.length,
        policyEnforced: shouldEnforcePolicy,
        policyConfigured: options.policyGate !== undefined,
      });
      return;
    }
    if (request.method === 'POST' && path === '/api/capabilities/invoke') {
      let body: unknown;
      try { body = await readJsonBody(request); }
      catch (error) {
        const normalized = invalidRequestError(error instanceof Error ? error.message : 'Invalid JSON body');
        recordError(normalized, 'capability-invoke');
        sendFailure(response, 'unknown', normalized);
        return;
      }
      const record = (typeof body === 'object' && body !== null ? body : {}) as Record<string, unknown>;
      const address = typeof record.address === 'string' ? record.address : '';
      const requestId = requestIdFrom(body);
      if (address.trim().length === 0) {
        sendFailure(response, requestId, invalidRequestError('address is required'));
        return;
      }
      const correlationId = typeof record.correlationId === 'string' ? record.correlationId : undefined;
      const invokeTimeoutMs = typeof record.timeoutMs === 'number' && Number.isInteger(record.timeoutMs) && record.timeoutMs > 0
        ? record.timeoutMs
        : undefined;
      const authenticatedByToken = apiToken !== undefined && isAuthorizedRequest(request, apiToken);
      const principal = authenticatedByToken
        ? {
            id: typeof record.callerId === 'string' && record.callerId.trim().length > 0
              ? record.callerId.trim()
              : 'service:main',
            kind: 'service',
            roles: ['service'],
            authenticated: true,
          }
        : typeof record.callerId === 'string' && record.callerId.trim().length > 0
          ? { id: record.callerId.trim(), kind: 'caller', authenticated: false }
          : ANONYMOUS_PRINCIPAL;
      const capEntry = capabilities.list({ prefix: address }).find(c => c.address === address);
      const targetModule = capEntry?.providerModule ?? 'unknown';
      const targetModRecord = registry.get(targetModule);
      const targetProc = targetModRecord
        ? resolveModuleTargetService(targetModRecord.manifest, directionRegistry, options.moduleServiceMap)
        : 'main';
      const invokeStartedAt = new Date().toISOString();
      const invokeResult = await capabilities.invoke(address, record.payload ?? null, {
        ...(correlationId !== undefined ? { correlationId } : {}),
        ...(invokeTimeoutMs !== undefined ? { timeoutMs: invokeTimeoutMs } : {}),
        ...(shouldEnforcePolicy ? { policyGate: options.policyGate, principal } : {}),
        onOutcome: (moduleId, latencyMs, ok, capAddress, corrId) => {
          healthAggregator.recordCall(moduleId, latencyMs, ok, capAddress, corrId);
        },
      });
      recordCommunication({
        mechanism: 'capability_invoke',
        source: principal.id,
        target: targetModule !== 'unknown' ? targetModule : address,
        process: targetProc,
        operation: address,
        status: invokeResult.ok ? 'ok' : invokeResult.error.code === 'TIMEOUT' ? 'timeout' : 'error',
        startedAt: invokeStartedAt,
        durationMs: invokeResult.latencyMs,
        ...(correlationId !== undefined ? { correlationId } : {}),
        ...(!invokeResult.ok ? { error: `${invokeResult.error.code}: ${invokeResult.error.message}` } : {}),
        details: { requestId, address, providerModule: targetModule },
      });
      if (!invokeResult.ok) {
        recordError(invokeResult.error, 'capability-invoke', { address, requestId });
        sendJson(response, 200, { requestId, ok: false, error: invokeResult.error });
        return;
      }
      sendJson(response, 200, { requestId, ok: true, data: invokeResult.value, latencyMs: invokeResult.latencyMs });
      return;
    }
    if (request.method === 'GET' && path === '/api/diagnostics/health') {
      sendJson(response, 200, healthAggregator.snapshot());
      return;
    }
    if (request.method === 'GET' && path === '/api/diagnostics/server-console') {
      const url = new URL(request.url ?? '/', 'http://127.0.0.1');
      const requestedLimit = Number(url.searchParams.get('limit') ?? 200);
      const limit = Number.isInteger(requestedLimit) ? Math.min(500, Math.max(1, requestedLimit)) : 200;
      sendJson(response, 200, {
        generatedAt: new Date().toISOString(),
        logs: getServerConsoleLogs(limit),
      });
      return;
    }
    if (request.method === 'DELETE' && path === '/api/diagnostics/server-console') {
      if (!projectPlatform.isTrustedBrowserRequest(request)) {
        sendJson(response, 403, { error: 'Origin check failed' });
        return;
      }
      clearServerConsoleLogs();
      sendJson(response, 200, { cleared: true });
      return;
    }
    if (request.method === 'GET' && path === '/api/workspace/config') {
      const regRes = await capabilities.invoke<unknown, { providers?: unknown[] }>('models.registry.list@1', {}, { timeoutMs: 2500 }).catch(() => null);
      sendJson(response, 200, {
        config: workspaceStore.get(),
        providers: regRes?.ok && Array.isArray(regRes.value.providers) && regRes.value.providers.length > 0
          ? regRes.value.providers
          : getProviderStatuses(),
      });
      return;
    }
    if (request.method === 'PUT' && path === '/api/workspace/config') {
      if (!projectPlatform.isTrustedBrowserRequest(request)) {
        await readJsonBody(request).catch(() => undefined);
        sendJson(response, 403, { error: 'Origin check failed' });
        return;
      }
      try {
        const body = await readJsonBody(request);
        const config = workspaceStore.update(body);
        const regRes = await capabilities.invoke<unknown, { providers?: unknown[] }>('models.registry.list@1', {}, { timeoutMs: 2500 }).catch(() => null);
        sendJson(response, 200, {
          config,
          providers: regRes?.ok && Array.isArray(regRes.value.providers) && regRes.value.providers.length > 0
            ? regRes.value.providers
            : getProviderStatuses(),
        });
      } catch (error) {
        sendFailure(response, 'unknown', invalidRequestError(error instanceof Error ? error.message : 'Invalid workspace config'));
      }
      return;
    }
    // §7 & §8 Extensible Block Catalog
    if (request.method === 'GET' && path === '/api/blocks/catalog') {
      sendJson(response, 200, structureStore.getCatalog());
      return;
    }
    if (request.method === 'POST' && path === '/api/blocks/catalog') {
      if (!projectPlatform.isTrustedBrowserRequest(request)) {
        await readJsonBody(request).catch(() => undefined);
        sendJson(response, 403, { error: 'Origin check failed' });
        return;
      }
      try {
        const body = await readJsonBody(request);
        if (typeof body !== 'object' || body === null || Array.isArray(body)) {
          throw new TypeError('Request body must be an object');
        }
        const rec = body as Record<string, unknown>;
        const entry = structureStore.registerBlockType({
          type: typeof rec.type === 'string' ? rec.type : '',
          label: typeof rec.label === 'string' ? rec.label : '',
          ...(typeof rec.description === 'string' ? { description: rec.description } : {}),
          ...(typeof rec.defaultDisplayMode === 'string' ? { defaultDisplayMode: rec.defaultDisplayMode as BlockDisplayMode } : {}),
          ...(typeof rec.defaultUpdateMode === 'string' ? { defaultUpdateMode: rec.defaultUpdateMode as BlockUpdateMode } : {}),
          ...(typeof rec.supportsNesting === 'boolean' ? { supportsNesting: rec.supportsNesting } : {}),
          ...(Array.isArray(rec.allowedRoles) ? { allowedRoles: rec.allowedRoles as BlockRole[] } : {}),
        });
        sendJson(response, 201, { entry, catalog: structureStore.getCatalog() });
      } catch (error) {
        sendFailure(response, 'unknown', invalidRequestError(error instanceof Error ? error.message : 'Invalid block type'));
      }
      return;
    }
    // §7 Explicit ID-based Relation Manager
    if (request.method === 'GET' && path === '/api/relations') {
      sendJson(response, 200, { siteId: structureStore.siteId, relations: structureStore.listRelations() });
      return;
    }
    // §20 Card Component Registry
    if (request.method === 'GET' && path === '/api/card-components') {
      sendJson(response, 200, { components: listBlockStore.listCardComponents() });
      return;
    }
    if (request.method === 'POST' && path === '/api/card-components') {
      if (!projectPlatform.isTrustedBrowserRequest(request)) {
        await readJsonBody(request).catch(() => undefined);
        sendJson(response, 403, { error: 'Origin check failed' });
        return;
      }
      try {
        const body = await readJsonBody(request);
        if (typeof body !== 'object' || body === null || Array.isArray(body)) {
          throw new TypeError('Request body must be an object');
        }
        const rec = body as Record<string, unknown>;
        const component = listBlockStore.registerCardComponent({
          id: typeof rec.id === 'string' ? rec.id : '',
          label: typeof rec.label === 'string' ? rec.label : '',
          ...(typeof rec.category === 'string' ? { category: rec.category as CardComponentCategory } : {}),
          ...(typeof rec.description === 'string' ? { description: rec.description } : {}),
          ...(Array.isArray(rec.allowedModes) ? { allowedModes: rec.allowedModes as ListBlockMode[] } : {}),
          ...(typeof rec.dataField === 'string' ? { dataField: rec.dataField } : {}),
        });
        sendJson(response, 201, { component, components: listBlockStore.listCardComponents() });
      } catch (error) {
        sendFailure(response, 'unknown', invalidRequestError(error instanceof Error ? error.message : 'Invalid component'));
      }
      return;
    }
    const cardCompMatch = request.method === 'PATCH' ? /^\/api\/card-components\/([^/]+)$/.exec(path) : null;
    if (cardCompMatch !== null) {
      if (!projectPlatform.isTrustedBrowserRequest(request)) {
        await readJsonBody(request).catch(() => undefined);
        sendJson(response, 403, { error: 'Origin check failed' });
        return;
      }
      try {
        const compId = decodeURIComponent(cardCompMatch[1]!);
        const body = await readJsonBody(request);
        if (typeof body !== 'object' || body === null || Array.isArray(body)) {
          throw new TypeError('Request body must be an object');
        }
        const rec = body as Record<string, unknown>;
        const component = listBlockStore.updateCardComponent(compId, {
          ...(typeof rec.label === 'string' ? { label: rec.label } : {}),
          ...(typeof rec.description === 'string' ? { description: rec.description } : {}),
          ...(typeof rec.enabled === 'boolean' ? { enabled: rec.enabled } : {}),
          ...(Array.isArray(rec.allowedModes) ? { allowedModes: rec.allowedModes as ListBlockMode[] } : {}),
          ...(typeof rec.displaySettings === 'object' && rec.displaySettings !== null && !Array.isArray(rec.displaySettings)
            ? { displaySettings: rec.displaySettings as Record<string, unknown> }
            : {}),
        });
        sendJson(response, 200, { component, components: listBlockStore.listCardComponents() });
      } catch (error) {
        const msg = error instanceof Error ? error.message : 'Invalid component update';
        const status = msg.includes('not found') ? 404 : 400;
        sendFailure(response, 'unknown', status === 404 ? notFoundError(msg) : invalidRequestError(msg), status);
      }
      return;
    }
    // §21–§24 List Registry & List Items CRUD
    if (request.method === 'GET' && path === '/api/lists') {
      sendJson(response, 200, {
        lists: listBlockStore.listSummaries(),
        cardComponents: listBlockStore.listCardComponents(),
      });
      return;
    }
    if (request.method === 'POST' && path === '/api/lists') {
      if (!projectPlatform.isTrustedBrowserRequest(request)) {
        await readJsonBody(request).catch(() => undefined);
        sendJson(response, 403, { error: 'Origin check failed' });
        return;
      }
      try {
        const body = await readJsonBody(request);
        if (typeof body !== 'object' || body === null || Array.isArray(body)) {
          throw new TypeError('Request body must be an object');
        }
        const rec = body as Record<string, unknown>;
        const bundle = listBlockStore.createList({
          ...(typeof rec.id === 'string' ? { id: rec.id } : {}),
          ...(typeof rec.entityId === 'string' ? { entityId: rec.entityId } : {}),
          name: typeof rec.name === 'string' ? rec.name : '',
          ...(typeof rec.description === 'string' ? { description: rec.description } : {}),
          ...(rec.mode === 'read-only' || rec.mode === 'editable' ? { mode: rec.mode } : {}),
          ...(typeof rec.header === 'object' && rec.header !== null ? { header: rec.header as Partial<ListHeaderConfig> } : {}),
          ...(typeof rec.card === 'object' && rec.card !== null ? { card: rec.card as { components?: Record<string, boolean>; customActionLabel?: string } } : {}),
        });
        sendJson(response, 201, bundle);
      } catch (error) {
        sendFailure(response, 'unknown', invalidRequestError(error instanceof Error ? error.message : 'Invalid list config'));
      }
      return;
    }
    const listItemDetailMatch = /^\/api\/lists\/([^/]+)\/items\/([^/]+)$/.exec(path);
    if (listItemDetailMatch !== null && (request.method === 'PATCH' || request.method === 'DELETE')) {
      if (!projectPlatform.isTrustedBrowserRequest(request)) {
        await readJsonBody(request).catch(() => undefined);
        sendJson(response, 403, { error: 'Origin check failed' });
        return;
      }
      try {
        const listId = decodeURIComponent(listItemDetailMatch[1]!);
        const itemId = decodeURIComponent(listItemDetailMatch[2]!);
        if (request.method === 'DELETE') {
          const removed = listBlockStore.deleteItem(listId, itemId);
          if (!removed) {
            sendFailure(response, 'unknown', notFoundError(`Item "${itemId}" not found`), 404);
            return;
          }
          sendJson(response, 200, { deleted: true, bundle: listBlockStore.getListBundle(listId) });
          return;
        }
        const body = await readJsonBody(request);
        if (typeof body !== 'object' || body === null || Array.isArray(body)) {
          throw new TypeError('Request body must be an object');
        }
        const item = listBlockStore.updateItem(listId, itemId, body as Record<string, unknown>);
        sendJson(response, 200, { item, bundle: listBlockStore.getListBundle(listId) });
      } catch (error) {
        const msg = error instanceof Error ? error.message : 'Item update failed';
        const status = msg.includes('not found') ? 404 : 400;
        sendFailure(response, 'unknown', status === 404 ? notFoundError(msg) : invalidRequestError(msg), status);
      }
      return;
    }
    const listItemsMatch = /^\/api\/lists\/([^/]+)\/items$/.exec(path);
    if (listItemsMatch !== null) {
      const listId = decodeURIComponent(listItemsMatch[1]!);
      if (request.method === 'GET') {
        const url = new URL(request.url ?? '/', 'http://127.0.0.1');
        const bundle = listBlockStore.getListBundle(listId, {
          search: url.searchParams.get('search') ?? '',
          filter1: url.searchParams.get('filter1') ?? '',
          filter2: url.searchParams.get('filter2') ?? '',
        });
        if (!bundle) {
          sendFailure(response, 'unknown', notFoundError(`List "${listId}" not found`), 404);
          return;
        }
        sendJson(response, 200, bundle);
        return;
      }
      if (request.method === 'POST') {
        if (!projectPlatform.isTrustedBrowserRequest(request)) {
          await readJsonBody(request).catch(() => undefined);
          sendJson(response, 403, { error: 'Origin check failed' });
          return;
        }
        try {
          const body = await readJsonBody(request);
          if (typeof body !== 'object' || body === null || Array.isArray(body)) {
            throw new TypeError('Request body must be an object');
          }
          const item = listBlockStore.createItem(listId, body as Record<string, unknown>);
          sendJson(response, 201, { item, bundle: listBlockStore.getListBundle(listId) });
        } catch (error) {
          const msg = error instanceof Error ? error.message : 'Item creation failed';
          const status = msg.includes('not found') ? 404 : 400;
          sendFailure(response, 'unknown', status === 404 ? notFoundError(msg) : invalidRequestError(msg), status);
        }
        return;
      }
    }
    const listDetailMatch = /^\/api\/lists\/([^/]+)$/.exec(path);
    if (listDetailMatch !== null && (request.method === 'GET' || request.method === 'PATCH' || request.method === 'DELETE')) {
      const listId = decodeURIComponent(listDetailMatch[1]!);
      if (request.method === 'GET') {
        const url = new URL(request.url ?? '/', 'http://127.0.0.1');
        const bundle = listBlockStore.getListBundle(listId, {
          search: url.searchParams.get('search') ?? '',
          filter1: url.searchParams.get('filter1') ?? '',
          filter2: url.searchParams.get('filter2') ?? '',
        });
        if (!bundle) {
          sendFailure(response, 'unknown', notFoundError(`List "${listId}" not found`), 404);
          return;
        }
        sendJson(response, 200, bundle);
        return;
      }
      if (!projectPlatform.isTrustedBrowserRequest(request)) {
        await readJsonBody(request).catch(() => undefined);
        sendJson(response, 403, { error: 'Origin check failed' });
        return;
      }
      try {
        if (request.method === 'DELETE') {
          const removed = listBlockStore.deleteList(listId);
          if (!removed) {
            sendFailure(response, 'unknown', notFoundError(`List "${listId}" not found`), 404);
            return;
          }
          sendJson(response, 200, { deleted: true });
          return;
        }
        const body = await readJsonBody(request);
        if (typeof body !== 'object' || body === null || Array.isArray(body)) {
          throw new TypeError('Request body must be an object');
        }
        const rec = body as Record<string, unknown>;
        const bundle = listBlockStore.updateList(listId, {
          ...(typeof rec.name === 'string' ? { name: rec.name } : {}),
          ...(typeof rec.description === 'string' ? { description: rec.description } : {}),
          ...(rec.entityId === null || typeof rec.entityId === 'string' ? { entityId: rec.entityId } : {}),
          ...(rec.mode === 'read-only' || rec.mode === 'editable' ? { mode: rec.mode } : {}),
          ...(typeof rec.header === 'object' && rec.header !== null ? { header: rec.header as Partial<ListHeaderConfig> } : {}),
          ...(typeof rec.card === 'object' && rec.card !== null ? { card: rec.card as { components?: Record<string, boolean>; customActionLabel?: string } } : {}),
        });
        sendJson(response, 200, bundle);
      } catch (error) {
        const msg = error instanceof Error ? error.message : 'List update failed';
        const status = msg.includes('not found') ? 404 : 400;
        sendFailure(response, 'unknown', status === 404 ? notFoundError(msg) : invalidRequestError(msg), status);
      }
      return;
    }
    // §11 Canonical ID-first Entity API
    const entityDetachMatch = request.method === 'POST'
      ? /^\/api\/entities\/([^/]+)\/detach$/.exec(path)
      : null;
    if (entityDetachMatch !== null) {
      if (!projectPlatform.isTrustedBrowserRequest(request)) {
        await readJsonBody(request).catch(() => undefined);
        sendJson(response, 403, { error: 'Origin check failed' });
        return;
      }
      try {
        const entityId = decodeURIComponent(entityDetachMatch[1]!);
        sendJson(response, 200, structureStore.detachEntity(entityId));
      } catch (error) {
        sendFailure(response, 'unknown', notFoundError(error instanceof Error ? error.message : path), 404);
      }
      return;
    }
    const entityRelDeleteMatch = request.method === 'DELETE'
      ? /^\/api\/entities\/([^/]+)\/relations\/([^/]+)$/.exec(path)
      : null;
    if (entityRelDeleteMatch !== null) {
      if (!projectPlatform.isTrustedBrowserRequest(request)) {
        sendJson(response, 403, { error: 'Origin check failed' });
        return;
      }
      const entityId = decodeURIComponent(entityRelDeleteMatch[1]!);
      const relId = decodeURIComponent(entityRelDeleteMatch[2]!);
      const removed = structureStore.removeRelation(relId);
      sendJson(response, removed ? 200 : 404, {
        ok: removed,
        relationId: relId,
        relations: structureStore.listRelations(entityId),
      });
      return;
    }
    const entityRelMatch = /^\/api\/entities\/([^/]+)\/relations$/.exec(path);
    if (entityRelMatch !== null) {
      const entityId = decodeURIComponent(entityRelMatch[1]!);
      if (request.method === 'GET') {
        const bundle = structureStore.getEntityBundle(entityId);
        if (!bundle) {
          sendFailure(response, 'unknown', notFoundError(`Entity "${entityId}" not found`), 404);
          return;
        }
        sendJson(response, 200, {
          siteId: structureStore.siteId,
          entityId,
          structuralRelations: bundle.structuralRelations,
          explicitRelations: bundle.explicitRelations,
        });
        return;
      }
      if (request.method === 'POST') {
        if (!projectPlatform.isTrustedBrowserRequest(request)) {
          await readJsonBody(request).catch(() => undefined);
          sendJson(response, 403, { error: 'Origin check failed' });
          return;
        }
        try {
          const body = await readJsonBody(request);
          if (typeof body !== 'object' || body === null || Array.isArray(body)) {
            throw new TypeError('Request body must be an object');
          }
          const rec = body as Record<string, unknown>;
          const relation = structureStore.addRelation({
            sourceId: entityId,
            targetId: typeof rec.targetId === 'string' ? rec.targetId : '',
            kind: (typeof rec.kind === 'string' ? rec.kind : 'linked-to') as RelationKind,
            ...(typeof rec.label === 'string' ? { label: rec.label } : {}),
          });
          sendJson(response, 201, { relation, relations: structureStore.listRelations(entityId) });
        } catch (error) {
          const msg = error instanceof Error ? error.message : 'Failed to create relation';
          sendFailure(response, 'unknown', invalidRequestError(msg), msg.includes('not found') ? 404 : 400);
        }
        return;
      }
    }
    const canonicalEntityMatch = /^\/api\/entities\/([^/]+)$/.exec(path);
    if (canonicalEntityMatch !== null && (request.method === 'GET' || request.method === 'PATCH')) {
      const entityId = decodeURIComponent(canonicalEntityMatch[1]!);
      if (request.method === 'GET') {
        const bundle = structureStore.getEntityBundle(entityId);
        if (!bundle) {
          sendFailure(response, 'unknown', notFoundError(`Entity "${entityId}" not found`), 404);
          return;
        }
        sendJson(response, 200, bundle);
        return;
      }
      if (!projectPlatform.isTrustedBrowserRequest(request)) {
        await readJsonBody(request).catch(() => undefined);
        sendJson(response, 403, { error: 'Origin check failed' });
        return;
      }
      try {
        const body = await readJsonBody(request);
        if (typeof body !== 'object' || body === null || Array.isArray(body)) {
          throw new TypeError('Request body must be an object');
        }
        sendJson(response, 200, structureStore.updateEntity(entityId, body as Record<string, unknown>));
      } catch (error) {
        const msg = error instanceof Error ? error.message : 'Failed to update entity';
        const status = msg.startsWith('VERSION_CONFLICT') ? 409 : (msg.includes('not found') ? 404 : 400);
        sendFailure(response, 'unknown', invalidRequestError(msg), status);
      }
      return;
    }
    if (request.method === 'GET' && path === '/api/workspace/sites') {
      sendJson(response, 200, { sites: structureStore.getSites() });
      return;
    }
    if (request.method === 'GET' && path === '/api/workspace/registry') {
      const url = new URL(request.url ?? '/', 'http://127.0.0.1');
      const typeParam = url.searchParams.get('type');
      const statusParam = url.searchParams.get('status');
      const query = url.searchParams.get('q') ?? undefined;
      const filter: { type?: StructureEntityType; status?: EntityStatus; query?: string } = {};
      if (typeParam && ENTITY_TYPES.has(typeParam as StructureEntityType)) filter.type = typeParam as StructureEntityType;
      if (statusParam === 'active' || statusParam === 'hidden' || statusParam === 'archived') filter.status = statusParam;
      if (query !== undefined && query.trim().length > 0) filter.query = query.trim();
      sendJson(response, 200, structureStore.getRegistry(filter));
      return;
    }
    const registryRelationsMatch = request.method === 'GET'
      ? /^\/api\/workspace\/registry\/([^/]+)\/relations$/.exec(path)
      : null;
    if (registryRelationsMatch !== null) {
      const entityId = decodeURIComponent(registryRelationsMatch[1]!);
      const relations = structureStore.getEntityRelations(entityId);
      if (!relations) {
        sendFailure(response, 'unknown', notFoundError(`Entity "${entityId}" not found in registry`), 404);
        return;
      }
      sendJson(response, 200, { siteId: structureStore.siteId, relations });
      return;
    }
    const registryItemMatch = request.method === 'GET'
      ? /^\/api\/workspace\/registry\/([^/]+)$/.exec(path)
      : null;
    if (registryItemMatch !== null) {
      const entityId = decodeURIComponent(registryItemMatch[1]!);
      const entry = structureStore.getRegistryRecord(entityId);
      if (!entry) {
        sendFailure(response, 'unknown', notFoundError(`Entity "${entityId}" not found in registry`), 404);
        return;
      }
      sendJson(response, 200, { siteId: structureStore.siteId, ...entry });
      return;
    }
    if (request.method === 'POST' && path === '/api/workspace/entities/action') {
      if (!projectPlatform.isTrustedBrowserRequest(request)) {
        await readJsonBody(request).catch(() => undefined);
        sendJson(response, 403, { error: 'Origin check failed' });
        return;
      }
      try {
        const body = await readJsonBody(request);
        if (typeof body !== 'object' || body === null || Array.isArray(body)) {
          throw new TypeError('Request body must be an object');
        }
        const rec = body as Record<string, unknown>;
        const entityId = typeof rec.entityId === 'string' ? rec.entityId.trim() : '';
        const action = typeof rec.action === 'string' ? rec.action.trim() : '';
        if (!entityId || !action) {
          throw new TypeError('entityId and action are required');
        }
        const payload = typeof rec.payload === 'object' && rec.payload !== null && !Array.isArray(rec.payload)
          ? (rec.payload as Record<string, unknown>)
          : undefined;
        sendJson(response, 200, structureStore.dispatchEntityAction(entityId, action, payload));
      } catch (error) {
        const msg = error instanceof Error ? error.message : 'Entity action failed';
        sendFailure(response, 'unknown', invalidRequestError(msg), msg.includes('not found') ? 404 : 400);
      }
      return;
    }
    if (request.method === 'GET' && path === '/api/workspace/structure') {
      sendJson(response, 200, structureStore.get());
      return;
    }
    if (request.method === 'PUT' && path === '/api/workspace/structure') {
      if (!projectPlatform.isTrustedBrowserRequest(request)) {
        await readJsonBody(request).catch(() => undefined);
        sendJson(response, 403, { error: 'Origin check failed' });
        return;
      }
      try {
        const body = await readJsonBody(request);
        sendJson(response, 200, structureStore.saveSnapshot(body));
      } catch (error) {
        sendFailure(response, 'unknown', invalidRequestError(error instanceof Error ? error.message : 'Invalid structure snapshot'));
      }
      return;
    }
    if (request.method === 'POST' && path === '/api/workspace/structure/reset') {
      if (!projectPlatform.isTrustedBrowserRequest(request)) {
        await readJsonBody(request).catch(() => undefined);
        sendJson(response, 403, { error: 'Origin check failed' });
        return;
      }
      sendJson(response, 200, structureStore.reset());
      return;
    }
    if (request.method === 'POST' && path === '/api/workspace/structure/entities') {
      if (!projectPlatform.isTrustedBrowserRequest(request)) {
        await readJsonBody(request).catch(() => undefined);
        sendJson(response, 403, { error: 'Origin check failed' });
        return;
      }
      try {
        const body = await readJsonBody(request);
        if (typeof body !== 'object' || body === null || Array.isArray(body)) {
          throw new TypeError('Request body must be an object');
        }
        const rec = body as Record<string, unknown>;
        const result = structureStore.createEntity({
          ...(typeof rec.id === 'string' ? { id: rec.id } : {}),
          name: typeof rec.name === 'string' ? rec.name : 'Новый элемент',
          type: rec.type as StructureEntityType,
          parentId: typeof rec.parentId === 'string' || rec.parentId === null ? rec.parentId : null,
          ...(typeof rec.position === 'number' ? { position: rec.position } : {}),
          ...(typeof rec.visible === 'boolean' ? { visible: rec.visible } : {}),
          ...(typeof rec.targetId === 'string' ? { targetId: rec.targetId } : {}),
          ...(typeof rec.action === 'string' ? { action: rec.action } : {}),
          ...(typeof rec.icon === 'string' ? { icon: rec.icon } : {}),
          ...(typeof rec.layout === 'string' ? { layout: rec.layout as never } : {}),
          ...(typeof rec.blockKind === 'string' ? { blockKind: rec.blockKind } : {}),
          ...(typeof rec.displayMode === 'string' ? { displayMode: rec.displayMode as BlockDisplayMode } : {}),
          ...(typeof rec.updateMode === 'string' ? { updateMode: rec.updateMode as BlockUpdateMode } : {}),
          ...(typeof rec.blockRole === 'string' ? { blockRole: rec.blockRole as BlockRole } : {}),
          ...(typeof rec.content === 'string' ? { content: rec.content } : {}),
          ...(typeof rec.description === 'string' ? { description: rec.description } : {}),
          ...(typeof rec.url === 'string' ? { url: rec.url } : {}),
          ...(typeof rec.buttonLabel === 'string' ? { buttonLabel: rec.buttonLabel } : {}),
          ...(Array.isArray(rec.items) ? { items: rec.items as string[] } : {}),
          ...(typeof rec.autoCreatePage === 'boolean' ? { autoCreatePage: rec.autoCreatePage } : {}),
        });
        sendJson(response, 201, result);
      } catch (error) {
        sendFailure(response, 'unknown', invalidRequestError(error instanceof Error ? error.message : 'Failed to create entity'));
      }
      return;
    }
    const ensurePageMatch = request.method === 'POST'
      ? /^\/api\/workspace\/structure\/entities\/([^/]+)\/ensure-page$/.exec(path)
      : null;
    if (ensurePageMatch !== null) {
      if (!projectPlatform.isTrustedBrowserRequest(request)) {
        await readJsonBody(request).catch(() => undefined);
        sendJson(response, 403, { error: 'Origin check failed' });
        return;
      }
      try {
        const entityId = decodeURIComponent(ensurePageMatch[1]!);
        sendJson(response, 200, structureStore.ensurePageForNode(entityId));
      } catch (error) {
        sendFailure(response, 'unknown', notFoundError(error instanceof Error ? error.message : path), 404);
      }
      return;
    }
    const structEntityMatch = /^\/api\/workspace\/structure\/entities\/([^/]+)$/.exec(path);
    if (structEntityMatch !== null && (request.method === 'PATCH' || request.method === 'DELETE')) {
      if (!projectPlatform.isTrustedBrowserRequest(request)) {
        await readJsonBody(request).catch(() => undefined);
        sendJson(response, 403, { error: 'Origin check failed' });
        return;
      }
      const entityId = decodeURIComponent(structEntityMatch[1]!);
      if (request.method === 'PATCH') {
        try {
          const body = await readJsonBody(request);
          if (typeof body !== 'object' || body === null || Array.isArray(body)) {
            throw new TypeError('Request body must be an object');
          }
          sendJson(response, 200, structureStore.updateEntity(entityId, body as Record<string, unknown>));
        } catch (error) {
          const msg = error instanceof Error ? error.message : 'Failed to update entity';
          sendFailure(response, 'unknown', invalidRequestError(msg), msg.includes('not found') ? 404 : 400);
        }
        return;
      }
      try {
        const url = new URL(request.url ?? '/', 'http://127.0.0.1');
        const modeParam = url.searchParams.get('mode');
        const mode = modeParam === 'cascade' ? 'cascade' : 'reparent';
        sendJson(response, 200, structureStore.deleteEntity(entityId, mode));
      } catch (error) {
        sendFailure(response, 'unknown', notFoundError(error instanceof Error ? error.message : path), 404);
      }
      return;
    }
    if (request.method === 'POST' && path === '/api/workspace/chat') {
      if (!projectPlatform.isTrustedBrowserRequest(request)) {
        await readJsonBody(request).catch(() => undefined);
        sendJson(response, 403, { error: 'Origin check failed' });
        return;
      }
      if (options.hubPort === undefined) {
        sendFailure(response, 'unknown', createContractError('CAPABILITY_UNAVAILABLE', 'HUB service is not configured', {
          retryable: false, target: 'hub',
        }), 503);
        return;
      }
      let body: Record<string, unknown>;
      try {
        const parsed = await readJsonBody(request);
        if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
          throw new TypeError('Request body must be a JSON object');
        }
        body = parsed as Record<string, unknown>;
      } catch (error) {
        sendFailure(response, 'unknown', invalidRequestError(error instanceof Error ? error.message : 'Invalid JSON body'));
        return;
      }
      const sessionId = typeof body.sessionId === 'string' ? body.sessionId.trim() : '';
      const messageText = typeof body.message === 'string' ? body.message.trim() : '';
      if (!sessionId || !messageText) {
        sendFailure(response, 'unknown', invalidRequestError('sessionId and message are required'));
        return;
      }
      const currentConfig = workspaceStore.get();
      const agentId = typeof body.agentId === 'string' && body.agentId.trim().length > 0
        ? body.agentId.trim()
        : currentConfig.activeAgentId;
      const agent = currentConfig.agents.find(a => a.id === agentId);
      const requestedProvider: ProviderId = typeof body.provider === 'string' && body.provider.trim().length > 0
        ? body.provider.trim().toLowerCase().replace(/[^a-z0-9._:-]+/g, '-').slice(0, 64)
        : (agent?.provider ?? currentConfig.activeProvider);
      const requestedModel = typeof body.model === 'string' && body.model.trim().length > 0
        ? body.model.trim().slice(0, 120)
        : (agent?.model ?? currentConfig.activeModel);
      const requestedTemp = typeof body.temperature === 'number' && Number.isFinite(body.temperature)
        ? Math.max(0, Math.min(2, body.temperature))
        : (agent?.temperature ?? currentConfig.temperature);
      const requestedMaxTokens = typeof body.maxTokens === 'number' && Number.isFinite(body.maxTokens)
        ? Math.round(Math.max(64, Math.min(32768, body.maxTokens)))
        : (agent?.maxTokens ?? currentConfig.maxTokens);
      const requestedSystemPrompt = typeof body.systemPrompt === 'string'
        ? body.systemPrompt.slice(0, 8000)
        : (agent?.systemPrompt ?? currentConfig.systemPrompt);

      const sessionBaseUrl = `http://${hubHost}:${options.hubPort}/api/hub/sessions/${encodeURIComponent(sessionId)}`;
      const appendMessage = async (
        role: 'user' | 'assistant' | 'system',
        content: string,
        author: string,
        extraMetadata?: Record<string, unknown>,
      ) => {
        const res = await fetch(`${sessionBaseUrl}/messages`, {
          method: 'POST',
          headers: buildAuthHeaders(apiToken, { 'content-type': 'application/json' }),
          body: JSON.stringify({ role, content, metadata: { author, ...extraMetadata } }),
          signal: AbortSignal.timeout(syncTimeoutMs),
        });
        if (!res.ok) {
          const text = await res.text().catch(() => '');
          throw new Error(`HUB HTTP ${res.status}${text ? ': ' + text.slice(0, 200) : ''}`);
        }
        return await res.json().catch(() => null) as {
          session?: { conversationContext?: Array<{ role?: string; content?: string }> };
        } | null;
      };

      const chatMode = typeof body.mode === 'string' ? body.mode.toUpperCase() : currentConfig.chatUi.activeMode.toUpperCase();
      const chatProfile = typeof body.profile === 'string' ? body.profile.toUpperCase() : currentConfig.chatUi.activeProfile.toUpperCase();
      const steps: Array<{ label: string; target: string; status: 'ok' | 'warn' | 'error'; durationMs: number; detail: string }> = [];
      const turnStartedAt = performance.now();

      try {
        let t0 = performance.now();
        await appendMessage('user', messageText, 'user', { mode: chatMode, profile: chatProfile });
        steps.push({
          label: 'Оркестратор',
          target: 'hub-session-store',
          status: 'ok',
          durationMs: Math.round(performance.now() - t0),
          detail: `Режим: ${chatMode}/${chatProfile}; длина запроса: ${messageText.length} симв.`,
        });

        t0 = performance.now();
        const sessionRes = await fetch(sessionBaseUrl, {
          method: 'GET',
          headers: buildAuthHeaders(apiToken),
          signal: AbortSignal.timeout(syncTimeoutMs),
        });
        const sessionPayload = sessionRes.ok
          ? (await sessionRes.json().catch(() => null) as {
              session?: { conversationContext?: Array<{ role?: string; content?: string }> };
            } | null)
          : null;
        const rawMessages = sessionPayload?.session?.conversationContext ?? [{ role: 'user', content: messageText }];
        const history: ChatTurnMessage[] = rawMessages
          .filter((m): m is { role: 'system' | 'user' | 'assistant' | 'tool'; content: string } =>
            typeof m?.content === 'string' &&
            (m.role === 'system' || m.role === 'user' || m.role === 'assistant' || m.role === 'tool'))
          .map(m => ({ role: m.role, content: m.content }));
        // Unified Context Builder (falls back gracefully to raw history if module is disabled)
        let builtSystemPrompt = requestedSystemPrompt;
        let builtMessages: ChatTurnMessage[] = history;
        let contextHash: string | undefined;
        const ctxBuildRes = await capabilities.invoke<unknown, { systemPrompt: string; messages: ChatTurnMessage[]; contextHash: string; memoryCount: number; knowledgeCount: number; deduplicatedCount: number }>('context.build@1', {
          userMessage: messageText,
          sessionId,
          agentId,
          agentName: agent?.name ?? agentId,
          role: agent?.role ?? 'custom',
          systemPrompt: requestedSystemPrompt,
          mode: chatMode.toLowerCase(),
          history,
          tokenBudget: Math.min(12000, requestedMaxTokens * 2),
        }, { timeoutMs: 4000 }).catch(() => null);
        if (ctxBuildRes && ctxBuildRes.ok) {
          builtSystemPrompt = ctxBuildRes.value.systemPrompt;
          builtMessages = ctxBuildRes.value.messages;
          contextHash = ctxBuildRes.value.contextHash;
          steps.push({
            label: 'Контекст',
            target: 'context.build@1',
            status: 'ok',
            durationMs: Math.round(performance.now() - t0),
            detail: `hash=${contextHash}; memory=${ctxBuildRes.value.memoryCount}; knowledge=${ctxBuildRes.value.knowledgeCount}; dedup=${ctxBuildRes.value.deduplicatedCount}`,
          });
        } else {
          steps.push({
            label: 'Контекст',
            target: 'conversation-context',
            status: 'ok',
            durationMs: Math.round(performance.now() - t0),
            detail: `Загружено сообщений: ${history.length}; лимит maxTokens: ${requestedMaxTokens}`,
          });
        }

        t0 = performance.now();
        // Unified Model Router + Provider (falls back gracefully to runProviderChat if models module is disabled)
        const routedChatRes = await capabilities.invoke<unknown, {
          ok: boolean; configured: boolean; provider: ProviderId; model: string; role: 'assistant' | 'system'; reply: string; error?: string;
        }>('models.chat@1', {
          provider: requestedProvider,
          model: requestedModel,
          systemPrompt: builtSystemPrompt,
          temperature: requestedTemp,
          maxTokens: requestedMaxTokens,
          messages: builtMessages,
          agentId,
          role: agent?.role ?? 'custom',
          ...(contextHash !== undefined ? { contextHash } : {}),
        }, { timeoutMs: 45000 }).catch(() => null);
        const completion = routedChatRes && routedChatRes.ok
          ? routedChatRes.value
          : await runProviderChat({
              provider: requestedProvider,
              model: requestedModel,
              systemPrompt: builtSystemPrompt,
              temperature: requestedTemp,
              maxTokens: requestedMaxTokens,
              messages: builtMessages,
            });
        const providerMs = Math.round(performance.now() - t0);
        steps.push({
          label: agent?.name ?? 'Агент',
          target: `${completion.provider}/${completion.model}`,
          status: !completion.ok ? 'error' : completion.configured ? 'ok' : 'warn',
          durationMs: providerMs,
          detail: completion.configured
            ? (completion.ok ? `Ответ получен (${completion.reply.length} симв.)` : (completion.error ?? 'Ошибка провайдера'))
            : 'Ключ провайдера не задан на сервере',
        });

        const totalMs = Math.round(performance.now() - turnStartedAt);
        const replyAuthor = completion.role === 'assistant'
          ? `${agent?.name ?? requestedProvider} (${requestedModel})`
          : 'system';
        const appended = await appendMessage(completion.role, completion.reply, replyAuthor, {
          provider: requestedProvider,
          model: requestedModel,
          profile: chatProfile,
          mode: chatMode,
          durationMs: totalMs,
          ok: completion.ok,
          configured: completion.configured,
          steps,
        });
        const updatedSessionRes = appended?.session
          ? appended
          : await fetch(sessionBaseUrl, {
              method: 'GET',
              headers: buildAuthHeaders(apiToken),
              signal: AbortSignal.timeout(syncTimeoutMs),
            }).then(r => r.json()).catch(() => null);

        void capabilities.invoke('journal.record@1', {
          timestamp: new Date().toISOString(),
          moduleId: 'workspace.chat',
          action: completion.ok ? 'chat.turn' : 'chat.error',
          severity: completion.ok ? 'info' : 'error',
          payload: {
            sessionId,
            agentId,
            provider: requestedProvider,
            model: requestedModel,
            configured: completion.configured,
            promptLength: messageText.length,
            replyLength: completion.reply.length,
            durationMs: totalMs,
          },
        }, { timeoutMs: syncTimeoutMs }).catch(() => undefined);

        sendJson(response, 200, {
          session: (updatedSessionRes as { session?: unknown } | null)?.session ?? updatedSessionRes,
          completion: { ...completion, durationMs: totalMs, steps },
        });
      } catch (error) {
        const msg = error instanceof Error ? error.message : 'HUB request failed';
        sendFailure(response, 'unknown', createContractError('CAPABILITY_UNAVAILABLE', msg, {
          retryable: true, target: 'hub',
        }), 502);
      }
      return;
    }
    if (request.method === 'DELETE' && path === '/api/diagnostics/events') {
      if (!projectPlatform.isTrustedBrowserRequest(request)) {
        sendJson(response, 403, { error: 'Origin check failed' });
        return;
      }
      diagnostics.length = 0;
      sendJson(response, 200, { cleared: true });
      return;
    }
    if (path.startsWith('/api/hub/')) {
      if (options.hubPort === undefined) {
        sendFailure(response, 'unknown', createContractError('CAPABILITY_UNAVAILABLE', 'HUB service is not configured', {
          retryable: false, target: 'hub',
        }), 503);
        return;
      }
      const method = request.method ?? 'GET';
      let rawBody: string | undefined;
      if (method === 'POST' || method === 'PATCH' || method === 'PUT') {
        try {
          const parsed = await readJsonBody(request);
          rawBody = JSON.stringify(parsed);
        } catch (error) {
          sendFailure(response, 'unknown', invalidRequestError(error instanceof Error ? error.message : 'Invalid JSON body'));
          return;
        }
      }
      const hubStartedAt = new Date().toISOString();
      const targetUrl = `http://${hubHost}:${options.hubPort}${request.url ?? path}`;
      const proxyResult = await runWithBoundary<{ status: number; body: string }>(
        async (signal) => {
          const remote = await fetch(targetUrl, {
            method,
            headers: buildAuthHeaders(apiToken, rawBody !== undefined ? { 'content-type': 'application/json' } : {}),
            ...(rawBody !== undefined ? { body: rawBody } : {}),
            signal,
          });
          return { status: remote.status, body: await remote.text() };
        },
        { target: 'hub', timeoutMs: syncTimeoutMs, breaker: contourBreakers.hub },
      );
      mainTelemetry.recordOutgoing(proxyResult.ok && proxyResult.value.status < 500);
      healthAggregator.recordCall('hub', proxyResult.latencyMs, proxyResult.ok, path);
      recordCommunication({
        mechanism: 'hub_proxy',
        source: 'main',
        target: 'hub',
        process: 'hub',
        operation: `${method} ${path}`,
        status: proxyResult.ok && proxyResult.value.status < 500 ? 'ok' : !proxyResult.ok && proxyResult.error.code === 'TIMEOUT' ? 'timeout' : 'error',
        startedAt: hubStartedAt,
        durationMs: proxyResult.latencyMs,
        ...(!proxyResult.ok ? { error: `${proxyResult.error.code}: ${proxyResult.error.message}` } : proxyResult.value.status >= 500 ? { error: `HTTP ${proxyResult.value.status}` } : {}),
        details: { method, path, ...(proxyResult.ok ? { httpStatus: proxyResult.value.status } : {}) },
      });
      if (!proxyResult.ok) {
        recordError(proxyResult.error, 'hub-proxy', { path, method });
        sendFailure(response, 'unknown', proxyResult.error, 502);
        return;
      }
      response.statusCode = proxyResult.value.status;
      response.setHeader('content-type', 'application/json; charset=utf-8');
      response.end(proxyResult.value.body);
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
      const syncStartedMs = performance.now();
      const syncStartedAt = new Date().toISOString();
      let result: SyncApiResponse;
      if (target !== undefined) {
        if (target !== 'builder' && target !== 'runtime' && target !== 'hub') {
          const normalized = invalidRequestError('meta.targetService must be "hub", "builder", or "runtime"');
          recordError(normalized, 'sync-api', { requestId });
          sendFailure(response, requestId, normalized);
          return;
        }
        if (target === 'hub' && options.hubPort === undefined) {
          const normalized = createContractError('CAPABILITY_UNAVAILABLE', 'HUB service is not configured', {
            retryable: false, target: 'hub',
          });
          recordError(normalized, 'sync-api', { requestId });
          sendFailure(response, requestId, normalized, 503);
          return;
        }
        const port = target === 'builder' ? options.builderPort : target === 'runtime' ? options.runtimePort : options.hubPort!;
        const targetHost = target === 'hub' ? hubHost : '127.0.0.1';
        result = await dispatchRemoteSync(target, port, syncRequest, syncTimeoutMs, contourBreakers[target], healthAggregator, targetHost, apiToken);
        mainTelemetry.recordOutgoing(result.ok);
      } else {
        try { result = await syncApi.execute(syncRequest); }
        catch (error) {
          result = { requestId, ok: false, error: normalizeContractError(error, { target: 'sync-api', details: { requestId } }) };
        }
      }
      const syncDurationMs = performance.now() - syncStartedMs;
      const corrId = typeof syncRequest.trace?.correlationId === 'string' ? syncRequest.trace.correlationId : undefined;
      recordCommunication({
        mechanism: 'sync_api',
        source: syncRequest.callerId ?? 'main',
        target: target ?? 'main',
        process: target ?? 'main',
        operation: `${syncRequest.contractName}.${syncRequest.action}@${syncRequest.apiVersion}`,
        status: result.ok ? 'ok' : result.error.code === 'TIMEOUT' ? 'timeout' : 'error',
        startedAt: syncStartedAt,
        durationMs: syncDurationMs,
        ...(corrId !== undefined ? { correlationId: corrId } : {}),
        ...(!result.ok ? { error: `${result.error.code}: ${result.error.message}` } : {}),
        details: { requestId, contractName: syncRequest.contractName, action: syncRequest.action },
      });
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
        const relayed = isRelayedEvent(request);
        const result = await options.eventBus.publish(event, { skipTransport: relayed });
        recordDiagnostic('event', event.eventName, { event, delivery: result, relayed });
        recordCommunication({
          mechanism: relayed ? 'event_relay' : 'event_bus',
          source: event.sourceModuleId,
          target: 'main',
          process: 'main',
          operation: event.eventName,
          status: result.failed > 0 ? 'error' : 'ok',
          startedAt: event.timestamp,
          durationMs: null,
          ...(event.correlationId !== undefined ? { correlationId: event.correlationId } : {}),
          ...(result.failed > 0 ? { error: `${result.failed} delivery failure(s)` } : {}),
          details: { eventId: event.eventId, delivered: result.delivered, failed: result.failed, relayed },
        });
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
  } catch (error) {
    unsubscribeComms();
    sseHub.close();
    projectPlatform.close();
    throw error;
  }
  mainPort = server.port;
  return {
    port: server.port,
    close: async () => {
      unsubscribeComms();
      sseHub.close();
      try { await server.close(); }
      finally { projectPlatform.close(); }
    },
  };
}
