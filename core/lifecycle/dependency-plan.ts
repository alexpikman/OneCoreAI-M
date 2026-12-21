import type { CapabilityRegistry } from '../capabilities/capability-registry.js';
import { DependencyError } from '../errors.js';
import type { EventBus } from '../event-bus/event-bus.js';
import type { PolicyGate } from '../policy/contract.js';
import type { ScopedStateStore } from '../storage/isolated-stores.js';
import type { ModuleManifest } from '../types.js';
import { satisfiesVersion } from './dependency-order.js';

export type LifecycleState = 'ready' | 'degraded' | 'failed';

export type HealthState = 'healthy' | 'degraded' | 'unhealthy' | 'unavailable';

export interface HealthStatus {
  state: HealthState;
  checkedAt: string;
  latencyMs?: number;
  detail?: string;
}

export interface LifecycleResult {
  ok: boolean;
  error?: string;
}

export interface LifecycleContext {
  moduleId: string;
  correlationId?: string;
  config?: Readonly<Record<string, unknown>>;
  state?: ScopedStateStore;
  capabilities?: CapabilityRegistry;
  events?: EventBus;
  policy?: PolicyGate;
}

export interface LifecycleAdapter {
  init(ctx: LifecycleContext): Promise<LifecycleResult> | LifecycleResult;
  start(): Promise<LifecycleResult> | LifecycleResult;
  /** Must safely release resources initialized by init() even if start() failed. */
  stop(): Promise<LifecycleResult> | LifecycleResult;
  health(): Promise<HealthStatus> | HealthStatus;
  recover?(state: unknown): Promise<LifecycleResult> | LifecycleResult;
}

export interface DependencyPlan {
  order: ModuleManifest[];
  statuses: ReadonlyMap<string, LifecycleState>;
  reasons: ReadonlyMap<string, readonly string[]>;
}

export function planModuleLaunch(manifests: readonly ModuleManifest[]): DependencyPlan {
  const byId = new Map<string, ModuleManifest>();
  for (const manifest of manifests) {
    if (byId.has(manifest.id)) {
      throw new DependencyError(`Duplicate module id: ${manifest.id}`);
    }
    byId.set(manifest.id, manifest);
  }

  const statuses = new Map<string, LifecycleState>();
  const reasons = new Map<string, string[]>();
  const indegree = new Map<string, number>();
  const dependents = new Map<string, string[]>();

  const addReason = (id: string, message: string): void => {
    const list = reasons.get(id) ?? [];
    list.push(message);
    reasons.set(id, list);
  };

  for (const manifest of manifests) {
    statuses.set(manifest.id, 'ready');
    reasons.set(manifest.id, []);
    indegree.set(manifest.id, 0);
    dependents.set(manifest.id, []);
  }

  for (const manifest of manifests) {
    for (const dependency of manifest.dependencies ?? []) {
      const target = byId.get(dependency.id);
      const isOptional = dependency.optional === true;
      if (target === undefined) {
        addReason(manifest.id, `Missing ${isOptional ? 'optional' : 'required'} dependency ${dependency.id}`);
        if (isOptional) {
          if (statuses.get(manifest.id) === 'ready') statuses.set(manifest.id, 'degraded');
        } else {
          statuses.set(manifest.id, 'failed');
        }
        continue;
      }
      if (!satisfiesVersion(target.version, dependency.version)) {
        addReason(
          manifest.id,
          `Incompatible ${isOptional ? 'optional' : 'required'} dependency ${dependency.id}@${dependency.version}, found ${target.version}`,
        );
        if (isOptional) {
          if (statuses.get(manifest.id) === 'ready') statuses.set(manifest.id, 'degraded');
        } else {
          statuses.set(manifest.id, 'failed');
        }
        continue;
      }
      indegree.set(manifest.id, (indegree.get(manifest.id) ?? 0) + 1);
      dependents.get(dependency.id)?.push(manifest.id);
    }
  }

  const ready = manifests.filter(m => indegree.get(m.id) === 0).map(m => m.id);
  const visited: ModuleManifest[] = [];

  while (ready.length > 0) {
    const id = ready.shift()!;
    const current = byId.get(id)!;
    visited.push(current);
    for (const dependentId of dependents.get(id) ?? []) {
      const next = (indegree.get(dependentId) ?? 1) - 1;
      indegree.set(dependentId, next);
      if (next === 0) ready.push(dependentId);
    }
  }

  if (visited.length !== manifests.length) {
    throw new DependencyError('Module dependency cycle detected');
  }

  // Propagate failed dependency status along topological order.
  for (const manifest of visited) {
    for (const dependency of manifest.dependencies ?? []) {
      if (statuses.get(dependency.id) === 'failed') {
        const isOptional = dependency.optional === true;
        addReason(manifest.id, `Dependency ${dependency.id} failed`);
        if (isOptional) {
          if (statuses.get(manifest.id) === 'ready') statuses.set(manifest.id, 'degraded');
        } else {
          statuses.set(manifest.id, 'failed');
        }
      }
    }
  }

  return {
    order: visited.filter(manifest => statuses.get(manifest.id) !== 'failed'),
    statuses,
    reasons,
  };
}
