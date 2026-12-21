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

export interface ModuleManifest {
  id: string;
  name: string;
  version: string;
  apiVersion: string;
  description?: string;
  dependencies?: Array<{ id: string; version: string; optional?: boolean }>;
  provides?: Array<{ name: string; version: string }>;
  publishes?: string[];
  requiresPersistence?: boolean;
}

export interface RegisteredModule {
  manifest: ModuleManifest;
  status: 'registered' | 'starting' | 'running' | 'degraded' | 'stopped' | 'failed';
  error?: string;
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
}

export interface ModuleHealthStatus {
  state: 'healthy' | 'degraded' | 'unhealthy';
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
