import type { CapabilityEntry, CapabilityRegistry, CapabilityStatus } from '../capabilities/capability-registry.js';
import type { HealthState, HealthStatus } from '../lifecycle/dependency-plan.js';

export type LogLevel = 'debug' | 'info' | 'warn' | 'error';

export interface StructuredLogEntry {
  timestamp: string;
  level: LogLevel;
  moduleId: string;
  capabilityAddress?: string;
  correlationId?: string;
  message: string;
  data?: unknown;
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

export interface HealthSnapshot {
  generatedAt: string;
  modules: Array<{
    moduleId: string;
    health: HealthStatus;
    metrics: ModuleMetrics;
  }>;
  capabilities: {
    active: CapabilityEntry[];
    degraded: CapabilityEntry[];
    unavailable: CapabilityEntry[];
  };
}

interface InternalMetrics {
  invocations: number;
  errors: number;
  totalLatencyMs: number;
  lastLatencyMs: number | null;
  activeInFlight: number;
  maxConcurrency: number;
  checks: number;
  healthyChecks: number;
}

const DEFAULT_LOG_LIMIT = 500;

function mapHealthToCapabilityStatus(state: HealthState): CapabilityStatus {
  if (state === 'healthy') return 'active';
  if (state === 'degraded') return 'degraded';
  return 'unavailable';
}

export class HealthAggregator {
  private readonly registry: CapabilityRegistry;
  private readonly statuses = new Map<string, HealthStatus>();
  private readonly metrics = new Map<string, InternalMetrics>();
  private readonly logs: StructuredLogEntry[] = [];
  private readonly logLimit: number;

  constructor(registry: CapabilityRegistry, options: { logLimit?: number } = {}) {
    this.registry = registry;
    this.logLimit = options.logLimit ?? DEFAULT_LOG_LIMIT;
  }

  recordHealth(moduleId: string, status: HealthStatus): void {
    this.statuses.set(moduleId, status);
    const metric = this.ensureMetrics(moduleId);
    metric.checks += 1;
    if (status.state === 'healthy' || status.state === 'degraded') {
      metric.healthyChecks += 1;
    }
    const capabilityStatus = mapHealthToCapabilityStatus(status.state);
    this.registry.markModuleStatus(moduleId, capabilityStatus, status.detail);
  }

  recordCall(moduleId: string, latencyMs: number, ok: boolean, capabilityAddress?: string, correlationId?: string): void {
    const metric = this.ensureMetrics(moduleId);
    metric.invocations += 1;
    metric.totalLatencyMs += latencyMs;
    metric.lastLatencyMs = latencyMs;
    if (!ok) metric.errors += 1;

    this.log({
      level: ok ? 'info' : 'error',
      moduleId,
      ...(capabilityAddress !== undefined ? { capabilityAddress } : {}),
      ...(correlationId !== undefined ? { correlationId } : {}),
      message: ok ? 'capability.call.ok' : 'capability.call.error',
      data: { latencyMs },
    });
  }

  setSaturation(moduleId: string, activeInFlight: number, maxConcurrency: number): void {
    const metric = this.ensureMetrics(moduleId);
    metric.activeInFlight = Math.max(0, activeInFlight);
    metric.maxConcurrency = Math.max(1, maxConcurrency);
  }

  log(entry: Omit<StructuredLogEntry, 'timestamp'>): StructuredLogEntry {
    const record: StructuredLogEntry = {
      timestamp: new Date().toISOString(),
      ...entry,
    };
    this.logs.push(record);
    if (this.logs.length > this.logLimit) {
      this.logs.splice(0, this.logs.length - this.logLimit);
    }
    return record;
  }

  getLogs(filter: { moduleId?: string; correlationId?: string; limit?: number } = {}): StructuredLogEntry[] {
    const limit = filter.limit ?? 100;
    return this.logs
      .filter(entry => {
        if (filter.moduleId !== undefined && entry.moduleId !== filter.moduleId) return false;
        if (filter.correlationId !== undefined && entry.correlationId !== filter.correlationId) return false;
        return true;
      })
      .slice(-limit);
  }

  getMetrics(moduleId: string): ModuleMetrics {
    const metric = this.ensureMetrics(moduleId);
    return {
      moduleId,
      invocations: metric.invocations,
      errors: metric.errors,
      lastLatencyMs: metric.lastLatencyMs,
      avgLatencyMs: metric.invocations > 0 ? metric.totalLatencyMs / metric.invocations : null,
      errorRate: metric.invocations > 0 ? metric.errors / metric.invocations : 0,
      availability: metric.checks > 0 ? metric.healthyChecks / metric.checks : 1,
      saturation: metric.maxConcurrency > 0 ? Math.min(1, metric.activeInFlight / metric.maxConcurrency) : 0,
    };
  }

  snapshot(): HealthSnapshot {
    const moduleIds = new Set<string>([...this.statuses.keys(), ...this.metrics.keys()]);
    const modules = [...moduleIds].sort().map(moduleId => ({
      moduleId,
      health: this.statuses.get(moduleId) ?? { state: 'healthy', checkedAt: new Date().toISOString() },
      metrics: this.getMetrics(moduleId),
    }));

    const allCapabilities = this.registry.list();
    return {
      generatedAt: new Date().toISOString(),
      modules,
      capabilities: {
        active: allCapabilities.filter(entry => entry.status === 'active'),
        degraded: allCapabilities.filter(entry => entry.status === 'degraded'),
        unavailable: allCapabilities.filter(entry => entry.status === 'unavailable'),
      },
    };
  }

  private ensureMetrics(moduleId: string): InternalMetrics {
    let metric = this.metrics.get(moduleId);
    if (metric === undefined) {
      metric = {
        invocations: 0,
        errors: 0,
        totalLatencyMs: 0,
        lastLatencyMs: null,
        activeInFlight: 0,
        maxConcurrency: 1,
        checks: 0,
        healthyChecks: 0,
      };
      this.metrics.set(moduleId, metric);
    }
    return metric;
  }
}
