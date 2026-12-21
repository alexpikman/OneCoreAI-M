import { apiRequest } from './client';

export interface ServiceError {
  code: string;
  message: string;
  retryable?: boolean;
  target?: string;
}

export interface ContourStatus {
  service: 'hub' | 'builder' | 'runtime';
  port: number;
  status: 'online' | 'offline';
  latencyMs: number;
  httpStatus?: number;
  error?: ServiceError;
}

export type DirectionId =
  | 'agents'
  | 'models'
  | 'tools'
  | 'orchestration'
  | 'knowledge'
  | 'memory'
  | 'journal';

export interface ModuleManifest {
  id: string;
  name: string;
  version: string;
  apiVersion: string;
  direction?: DirectionId;
  description?: string;
  lifecycle?: string[];
  dependencies?: Array<{ id: string; version: string; optional?: boolean }>;
  provides?: Array<{ name?: string; version?: string; address?: string; contract?: string }>;
  consumes?: Array<{ name: string; version: string }>;
  requires?: Array<{ address: string; optional?: boolean }>;
  publishes?: Array<{ name: string }>;
  subscribes?: Array<{ name: string }>;
  permissions?: string[];
  requiresPersistence?: boolean;
  resources?: { memoryMb: number; worker?: boolean; isolation: 'shared' | 'worker' | 'process' };
}

export interface RegisteredModule {
  manifest: ModuleManifest;
  status: 'registered' | 'starting' | 'running' | 'degraded' | 'stopped' | 'failed';
  registeredAt?: string;
  updatedAt?: string;
  error?: string;
  direction?: DirectionId;
  targetService?: 'main' | 'hub' | 'builder' | 'runtime';
  watcherTracked?: boolean;
  pendingReload?: boolean;
  sourceType?: 'built-in' | 'plugin' | 'manifest';
  launchPlanStatus?: string;
  launchPlanReasons?: string[];
  config?: Record<string, unknown>;
}

export interface ProcessTelemetrySnapshot {
  service: 'main' | 'hub' | 'builder' | 'runtime' | 'preview-proxy';
  pid: number;
  port: number | null;
  host: string | null;
  targetPort?: number | null;
  startedAt: string;
  uptimeMs: number;
  incomingRequests: number;
  outgoingRequests: number;
  errors: number;
  outgoingErrors: number;
  memoryRssBytes: number;
  heapUsedBytes: number;
}

export interface PlatformStatus {
  service: 'main';
  status: 'online';
  main: {
    service: 'main';
    port: number;
    status: 'online';
  };
  modules: RegisteredModule[];
  contours: {
    hub?: ContourStatus;
    builder: ContourStatus;
    runtime: ContourStatus;
  };
  previewProxy?: ProcessTelemetrySnapshot & { status: 'online' };
}

export interface ModuleHealthStatus {
  state: 'healthy' | 'degraded' | 'unhealthy' | 'unavailable';
  checkedAt: string;
  detail?: string;
}

export interface ModuleMetrics {
  moduleId: string;
  invocations: number;
  errors: number;
  lastLatencyMs: number | null;
  avgLatencyMs: number | null;
  errorRate: number;
  availability: number;
  saturation: number;
}

export interface ModuleHealthEntry {
  moduleId: string;
  health: ModuleHealthStatus;
  metrics: ModuleMetrics;
}

export interface HealthSnapshot {
  generatedAt: string;
  modules: ModuleHealthEntry[];
  capabilities: {
    active: unknown[];
    degraded: unknown[];
    unavailable: unknown[];
  };
}

export interface DiagnosticFeedEntry {
  id: number;
  type: 'event' | 'error';
  timestamp: string;
  name: string;
  data: unknown;
}

export interface DiagnosticFeedResponse {
  entries: DiagnosticFeedEntry[];
  count: number;
  limit: number;
}

export type MonitoredServiceId = 'main' | 'hub' | 'builder' | 'runtime' | 'preview-proxy';
export type CircuitBreakerState = 'closed' | 'open' | 'half-open';

export interface ProcessEntry {
  service: MonitoredServiceId;
  configured: boolean;
  status: 'online' | 'offline' | 'unavailable';
  port: number | null;
  targetPort?: number | null;
  latencyMs: number | null;
  pid: number | null;
  startedAt: string | null;
  uptimeMs: number | null;
  incomingRequests: number | null;
  outgoingRequests: number | null;
  errors: number | null;
  outgoingErrors: number | null;
  memoryRssBytes: number | null;
  heapUsedBytes: number | null;
  circuitBreaker: CircuitBreakerState | 'not-applicable';
  error: ServiceError | null;
}

export interface ProcessesSnapshot {
  generatedAt: string;
  sseClients: number;
  processes: ProcessEntry[];
}

export interface HealthLogEntry {
  timestamp: string;
  level: 'info' | 'warn' | 'error';
  moduleId: string;
  action: string;
  correlationId?: string;
  message: string;
}

export interface LaunchPlanSnapshot {
  order: string[];
  statuses: Record<string, string>;
  reasons: Record<string, string[]>;
}

export interface LogsSnapshot {
  generatedAt: string;
  logs: HealthLogEntry[];
  breakers: {
    hub: CircuitBreakerState;
    builder: CircuitBreakerState;
    runtime: CircuitBreakerState;
  };
  launchPlan: LaunchPlanSnapshot | null;
}

export type CommunicationMechanism =
  | 'sync_api'
  | 'event_bus'
  | 'event_relay'
  | 'capability_invoke'
  | 'hub_proxy';

export interface CommunicationTraceEntry {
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

export interface CommunicationsSnapshot {
  generatedAt: string;
  sseClients: number;
  entries: CommunicationTraceEntry[];
  total: number;
}

export interface DiagnosticsTopologyModule {
  id: string;
  name: string;
  version: string;
  apiVersion: string;
  direction?: string;
  lifecycleStatus: RegisteredModule['status'];
  availability: {
    reachable: boolean;
    targetService: 'main' | 'hub' | 'builder' | 'runtime';
    latencyMs: number;
    lastCheckedAt: string;
    errorCode: string | null;
  };
  inputs: {
    dependencies: string[];
    consumes: string[];
    subscribes: string[];
  };
  outputs: {
    provides: string[];
    publishes: string[];
  };
}

export interface DiagnosticsTopologyLink {
  kind: 'sync' | 'event' | 'dependency';
  fromModuleId: string;
  toModuleId: string;
  contractName?: string;
  eventName?: string;
}

export interface DiagnosticsTopology {
  generatedAt: string;
  modules: DiagnosticsTopologyModule[];
  links: DiagnosticsTopologyLink[];
}

export async function fetchMainHealth(): Promise<{ latencyMs: number; ok: boolean }> {
  const started = performance.now();
  const response = await fetch('/health', { cache: 'no-store' });
  const latencyMs = performance.now() - started;
  if (!response.ok) {
    throw new Error(`Main /health вернул HTTP ${response.status}`);
  }
  return { latencyMs, ok: true };
}

export function fetchPlatformStatus(): Promise<PlatformStatus> {
  return apiRequest<PlatformStatus>('/status');
}

export function fetchDiagnosticsHealth(): Promise<HealthSnapshot> {
  return apiRequest<HealthSnapshot>('/api/diagnostics/health');
}

export function fetchDiagnosticEvents(
  type: 'all' | 'event' | 'error' = 'all',
  limit = 100,
): Promise<DiagnosticFeedResponse> {
  return apiRequest<DiagnosticFeedResponse>(`/api/diagnostics/events?type=${type}&limit=${limit}`);
}

export function fetchProcesses(): Promise<ProcessesSnapshot> {
  return apiRequest<ProcessesSnapshot>('/api/diagnostics/processes');
}

export function fetchLogs(params?: {
  moduleId?: string;
  correlationId?: string;
  limit?: number;
}): Promise<LogsSnapshot> {
  const query = new URLSearchParams();
  if (params?.moduleId) query.set('moduleId', params.moduleId);
  if (params?.correlationId) query.set('correlationId', params.correlationId);
  if (params?.limit !== undefined) query.set('limit', String(params.limit));
  const qs = query.toString();
  return apiRequest<LogsSnapshot>(`/api/diagnostics/logs${qs ? `?${qs}` : ''}`);
}

export function fetchCommunications(
  mechanism: 'all' | CommunicationMechanism = 'all',
  limit = 150,
): Promise<CommunicationsSnapshot> {
  return apiRequest<CommunicationsSnapshot>(
    `/api/diagnostics/communications?mechanism=${encodeURIComponent(mechanism)}&limit=${limit}`,
  );
}

export function fetchTopology(): Promise<DiagnosticsTopology> {
  return apiRequest<DiagnosticsTopology>('/api/diagnostics/topology');
}
