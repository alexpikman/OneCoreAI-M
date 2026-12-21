import { randomUUID } from 'node:crypto';
import { readdir, readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { CapabilityRegistry, resolveProvidedAddress } from '../capabilities/capability-registry.js';
import type { CapabilityInvokeOptions } from '../capabilities/capability-registry.js';
import { DirectionRegistry } from '../direction-registry/direction-registry.js';
import type { TargetService } from '../direction-registry/types.js';
import { EventBus } from '../event-bus/event-bus.js';
import type { BoundaryResult } from '../isolation/error-boundary.js';
import { ProcessIsolatedAdapter } from '../isolation/process-runner.js';
import { WorkerIsolatedAdapter } from '../isolation/worker-runner.js';
import { planModuleLaunch } from '../lifecycle/dependency-plan.js';
import type { DependencyPlan, HealthStatus, LifecycleAdapter, LifecycleContext } from '../lifecycle/dependency-plan.js';
import { validateManifest } from '../manifest/validate.js';
import { HealthAggregator } from '../observability/health-aggregator.js';
import { PolicyGate } from '../policy/contract.js';
import { ModuleRegistry } from '../registry/module-registry.js';
import { ConfigProvider, StateStore } from '../storage/isolated-stores.js';
import type { BootstrapConfig, ModuleAdapter, ModuleManifest, RegisteredModule } from '../types.js';
import { BootstrapError } from '../errors.js';

export type AnyModuleAdapter = ModuleAdapter | LifecycleAdapter;

export interface IsolatedModuleEntry {
  readonly entryPath: string;
  readonly evalSource?: boolean;
  readonly requestTimeoutMs?: number;
}

export interface BootstrapHostOptions {
  configProvider?: ConfigProvider;
  stateStore?: StateStore;
  events?: EventBus;
  policyGate?: PolicyGate;
  capabilities?: CapabilityRegistry;
  directionRegistry?: DirectionRegistry;
  healthAggregator?: HealthAggregator;
  enforcePolicyOnInvoke?: boolean;
  isolatedEntries?: Readonly<Record<string, IsolatedModuleEntry>>;
}

function isLifecycleAdapter(adapter: AnyModuleAdapter): adapter is LifecycleAdapter {
  return typeof (adapter as Partial<LifecycleAdapter>).init === 'function'
    && typeof (adapter as Partial<LifecycleAdapter>).health === 'function';
}

export class BootstrapHost {
  readonly registry = new ModuleRegistry();
  readonly capabilities: CapabilityRegistry;
  readonly directionRegistry: DirectionRegistry;
  readonly healthAggregator: HealthAggregator;
  readonly configProvider: ConfigProvider;
  readonly stateStore: StateStore;
  readonly events: EventBus;
  readonly policyGate: PolicyGate;

  private plan: DependencyPlan | undefined;
  private allManifests: ModuleManifest[] = [];
  private readonly adapters = new Map<string, AnyModuleAdapter>();
  private readonly isolatedEntries: Readonly<Record<string, IsolatedModuleEntry>>;
  private readonly config: BootstrapConfig;
  private readonly enforcePolicyOnInvoke: boolean;
  private healthTimer: ReturnType<typeof setInterval> | undefined;
  private healthCheckInFlight = false;

  constructor(
    config: BootstrapConfig,
    adapters: Record<string, AnyModuleAdapter> = {},
    options: BootstrapHostOptions = {},
  ) {
    this.config = config;
    this.capabilities = options.capabilities ?? new CapabilityRegistry();
    this.directionRegistry = options.directionRegistry ?? new DirectionRegistry();
    this.healthAggregator = options.healthAggregator ?? new HealthAggregator(this.capabilities);
    this.configProvider = options.configProvider ?? new ConfigProvider();
    this.stateStore = options.stateStore ?? new StateStore();
    this.events = options.events ?? new EventBus();
    this.policyGate = options.policyGate ?? new PolicyGate();
    this.enforcePolicyOnInvoke = options.enforcePolicyOnInvoke ?? false;
    this.isolatedEntries = options.isolatedEntries ?? {};
    if (config.moduleConfigs !== undefined) {
      for (const [moduleId, moduleCfg] of Object.entries(config.moduleConfigs)) {
        this.configProvider.set(moduleId, moduleCfg);
      }
    }
    for (const [id, adapter] of Object.entries(adapters)) {
      this.adapters.set(id, adapter);
    }
  }

  getAdapter(moduleId: string): AnyModuleAdapter | undefined {
    return this.adapters.get(moduleId);
  }

  setAdapter(moduleId: string, adapter: AnyModuleAdapter): void {
    this.adapters.set(moduleId, adapter);
  }

  getTargetServiceForModule(manifest: ModuleManifest): TargetService {
    return this.directionRegistry.resolveTargetService(manifest.direction, 'main');
  }

  getLaunchPlan(): DependencyPlan | undefined {
    return this.plan;
  }

  async load(): Promise<ModuleManifest[]> {
    const directories = [
      this.config.manifestsDirectory,
      ...(this.config.additionalManifestDirectories ?? []),
    ];
    const manifests: ModuleManifest[] = [];
    for (const directory of directories) {
      let files: string[];
      try {
        files = (await readdir(directory)).filter(file => file.endsWith('.json')).sort();
      } catch (error) {
        throw new BootstrapError(`Cannot read manifests directory: ${directory}`, { cause: error });
      }
      for (const file of files) {
        try {
          const value: unknown = JSON.parse(await readFile(join(directory, file), 'utf8'));
          validateManifest(value);
          manifests.push(value);
        } catch (error) {
          throw new BootstrapError(`Failed to load manifest ${file}`, { cause: error });
        }
      }
    }

    if (this.registry.list().length > 0) {
      throw new BootstrapError('Host has already loaded its manifests');
    }

    const plan = planModuleLaunch(manifests);
    this.plan = plan;
    this.allManifests = manifests;

    const scheduledIds = new Set(plan.order.map(manifest => manifest.id));
    for (const manifest of manifests) {
      this.registry.register(manifest);
      this.emitPlatformEvent('module.registered', manifest.id, {
        moduleId: manifest.id,
        name: manifest.name,
        version: manifest.version,
        ...(manifest.direction !== undefined ? { direction: manifest.direction } : {}),
        targetService: this.getTargetServiceForModule(manifest),
        status: 'registered',
      });
      this.attachIsolatedAdapterIfConfigured(manifest);
      const state = plan.statuses.get(manifest.id) ?? 'ready';
      const reasons = plan.reasons.get(manifest.id) ?? [];
      if (state === 'failed') {
        this.registry.updateStatus(manifest.id, 'failed');
        const registeredCaps = this.capabilities.registerFromManifest(manifest, 'unavailable', 0, reasons.join('; ') || 'dependency failed');
        this.healthAggregator.recordHealth(manifest.id, {
          state: 'unavailable',
          checkedAt: new Date().toISOString(),
          detail: reasons.join('; ') || 'dependency failed',
        });
        this.emitPlatformEvent('module.failed', manifest.id, {
          moduleId: manifest.id,
          reason: reasons.join('; ') || 'dependency failed',
        });
        if (registeredCaps.length > 0) {
          this.emitPlatformEvent('capability.unavailable', manifest.id, {
            moduleId: manifest.id,
            addresses: registeredCaps.map(c => c.address),
            reason: reasons.join('; ') || 'dependency failed',
          });
        }
      } else {
        const registeredCaps = this.capabilities.registerFromManifest(
          manifest,
          'unavailable',
          0,
          scheduledIds.has(manifest.id) ? 'not started' : 'unscheduled',
        );
        for (const cap of registeredCaps) {
          this.emitPlatformEvent('capability.registered', manifest.id, {
            moduleId: manifest.id,
            address: cap.address,
            contract: cap.contract,
            status: cap.status,
          });
        }
      }
    }

    return [...plan.order];
  }

  async registerDynamicModule(
    manifest: ModuleManifest,
    adapter: AnyModuleAdapter,
    options: { autoStart?: boolean } = {},
  ): Promise<RegisteredModule> {
    if (this.plan === undefined) {
      this.plan = {
        order: [],
        statuses: new Map(),
        reasons: new Map(),
      };
    }

    const record = this.registry.register(manifest);
    this.allManifests = [...this.allManifests.filter(m => m.id !== manifest.id), manifest];
    this.adapters.set(manifest.id, adapter);

    if (adapter instanceof WorkerIsolatedAdapter || adapter instanceof ProcessIsolatedAdapter) {
      this.bridgeIsolatedCapabilities(manifest, adapter);
    }

    this.emitPlatformEvent('module.registered', manifest.id, {
      moduleId: manifest.id,
      name: manifest.name,
      version: manifest.version,
      ...(manifest.direction !== undefined ? { direction: manifest.direction } : {}),
      targetService: this.getTargetServiceForModule(manifest),
      status: 'registered',
    });

    const registeredCaps = this.capabilities.registerFromManifest(
      manifest,
      'unavailable',
      0,
      'not started',
    );
    for (const cap of registeredCaps) {
      this.emitPlatformEvent('capability.registered', manifest.id, {
        moduleId: manifest.id,
        address: cap.address,
        contract: cap.contract,
        status: cap.status,
      });
    }

    if (options.autoStart !== false) {
      await this.startModule(manifest.id);
    }
    return this.registry.get(manifest.id) ?? record;
  }

  async startModule(moduleId: string): Promise<void> {
    const record = this.registry.get(moduleId);
    if (record === undefined) {
      throw new BootstrapError(`Unknown module: ${moduleId}`);
    }
    const manifest = record.manifest;
    const adapter = this.adapters.get(moduleId);
    if (adapter === undefined) {
      const detail = 'no executable adapter registered';
      this.healthAggregator.recordHealth(moduleId, {
        state: 'unavailable',
        checkedAt: new Date().toISOString(),
        detail,
      });
      throw new BootstrapError(`Cannot start module ${moduleId}: ${detail}`);
    }

    const plannedState = this.plan?.statuses.get(moduleId) ?? 'ready';
    const plannedReasons = this.plan?.reasons.get(moduleId) ?? [];

    this.registry.updateStatus(moduleId, 'starting');
    try {
      await this.activateAdapter(manifest, adapter, plannedState, plannedReasons);
    } catch (error) {
      const message = error instanceof Error ? error.message : 'start failed';
      this.registry.updateStatus(moduleId, 'failed');
      this.healthAggregator.recordHealth(moduleId, {
        state: 'unavailable',
        checkedAt: new Date().toISOString(),
        detail: message,
      });
      this.emitPlatformEvent('module.failed', moduleId, { moduleId, error: message });
      this.emitPlatformEvent('capability.unavailable', moduleId, { moduleId, reason: message });
      throw new BootstrapError(`Failed to start module ${moduleId}`, { cause: error });
    }
  }

  async stopModule(moduleId: string): Promise<void> {
    const current = this.registry.get(moduleId);
    if (current === undefined) {
      throw new BootstrapError(`Unknown module: ${moduleId}`);
    }
    const adapter = this.adapters.get(moduleId);
    if (adapter !== undefined && current.status !== 'stopped' && current.status !== 'registered') {
      if (isLifecycleAdapter(adapter)) {
        const stopResult = await adapter.stop();
        if (!stopResult.ok) throw new BootstrapError(stopResult.error ?? 'lifecycle stop failed');
      } else {
        await adapter.stop();
      }
    }
    this.registry.updateStatus(moduleId, 'stopped');
    this.healthAggregator.recordHealth(moduleId, {
      state: 'unavailable',
      checkedAt: new Date().toISOString(),
      detail: 'module stopped',
    });
    this.emitPlatformEvent('module.stopped', moduleId, { moduleId });
    this.emitPlatformEvent('capability.unavailable', moduleId, { moduleId, reason: 'module stopped' });
  }

  async unregisterModule(moduleId: string): Promise<boolean> {
    const current = this.registry.get(moduleId);
    if (current === undefined) return false;
    await this.stopModule(moduleId).catch(() => undefined);
    this.adapters.delete(moduleId);
    this.allManifests = this.allManifests.filter(m => m.id !== moduleId);
    const removedCaps = this.capabilities.unregisterModule(moduleId);
    const removed = this.registry.unregister(moduleId);
    if (removedCaps.length > 0) {
      this.emitPlatformEvent('capability.unavailable', moduleId, {
        moduleId,
        addresses: removedCaps,
        reason: 'module removed',
      });
    }
    this.emitPlatformEvent('module.stopped', moduleId, { moduleId, removed: true });
    return removed;
  }

  handleExternalCrash(moduleId: string, error: string): void {
    if (this.registry.get(moduleId) === undefined) return;
    this.registry.updateStatus(moduleId, 'failed');
    this.healthAggregator.recordHealth(moduleId, {
      state: 'unhealthy',
      checkedAt: new Date().toISOString(),
      detail: error,
    });
    this.emitPlatformEvent('module.failed', moduleId, { moduleId, error });
    this.emitPlatformEvent('capability.unavailable', moduleId, { moduleId, reason: error });
  }

  private emitPlatformEvent(eventName: string, sourceModuleId: string, payload: unknown): void {
    void this.events.publish({
      eventId: randomUUID(),
      eventName,
      contractVersion: '1.0.0',
      timestamp: new Date().toISOString(),
      sourceModuleId,
      payload,
    }).catch(() => undefined);
  }

  private bridgeIsolatedCapabilities(
    manifest: ModuleManifest,
    isolated: WorkerIsolatedAdapter | ProcessIsolatedAdapter,
  ): void {
    for (const contract of manifest.provides) {
      const address = resolveProvidedAddress(contract);
      if (this.capabilities.hasHandler(address, manifest.id)) continue;
      this.capabilities.registerHandler(address, manifest.id, async (payload) => {
        const res = await isolated.invoke(address, payload);
        if (!res.ok) {
          throw new Error(res.error ?? `Isolated capability call failed: ${address}`);
        }
        return res.value;
      });
    }
  }

  private attachIsolatedAdapterIfConfigured(manifest: ModuleManifest): void {
    if (this.adapters.has(manifest.id)) return;
    const entry = this.isolatedEntries[manifest.id];
    if (entry === undefined) return;
    const isolation = manifest.resources.isolation;
    if (isolation !== 'worker' && isolation !== 'process') return;

    const onCrash = (moduleId: string, error: string): void => {
      this.handleExternalCrash(moduleId, error);
    };

    const isolated = isolation === 'worker'
      ? new WorkerIsolatedAdapter({
          entryPath: entry.entryPath,
          memoryMb: manifest.resources.memoryMb,
          ...(entry.evalSource !== undefined ? { evalSource: entry.evalSource } : {}),
          ...(entry.requestTimeoutMs !== undefined ? { requestTimeoutMs: entry.requestTimeoutMs } : {}),
          onCrash,
        })
      : new ProcessIsolatedAdapter({
          entryPath: entry.entryPath,
          ...(entry.requestTimeoutMs !== undefined ? { requestTimeoutMs: entry.requestTimeoutMs } : {}),
          onCrash,
        });

    this.adapters.set(manifest.id, isolated);
    this.bridgeIsolatedCapabilities(manifest, isolated);
  }

  private async activateAdapter(
    manifest: ModuleManifest,
    adapter: AnyModuleAdapter,
    plannedState: 'ready' | 'degraded' | 'failed',
    plannedReasons: readonly string[],
    startedNow?: ModuleManifest[],
  ): Promise<void> {
    if (isLifecycleAdapter(adapter)) {
      const moduleConfig = this.configProvider.get(manifest.id);
      const ctx: LifecycleContext = {
        moduleId: manifest.id,
        ...(moduleConfig !== undefined ? { config: moduleConfig } : {}),
        state: this.stateStore.forModule(manifest.id),
        capabilities: this.capabilities,
        events: this.events,
        policy: this.policyGate,
      };
      const initResult = await adapter.init(ctx);
      if (!initResult.ok) {
        throw new Error(initResult.error ?? 'lifecycle init failed');
      }
      startedNow?.push(manifest);
      const startResult = await adapter.start();
      if (!startResult.ok) {
        throw new Error(startResult.error ?? 'lifecycle start failed');
      }

      const health = await adapter.health();
      const effectiveHealth: HealthStatus = plannedState === 'degraded' && health.state === 'healthy'
        ? {
            state: 'degraded',
            checkedAt: health.checkedAt,
            ...(health.latencyMs !== undefined ? { latencyMs: health.latencyMs } : {}),
            detail: plannedReasons.join('; ') || 'optional dependency degraded',
          }
        : health;

      const effectiveStatus = effectiveHealth.state === 'healthy'
        ? 'running'
        : effectiveHealth.state === 'degraded'
          ? 'degraded'
          : 'failed';
      this.registry.updateStatus(manifest.id, effectiveStatus);
      this.healthAggregator.recordHealth(manifest.id, effectiveHealth);
      if (effectiveStatus === 'failed') {
        this.emitPlatformEvent('module.failed', manifest.id, { moduleId: manifest.id, health: effectiveHealth });
        this.emitPlatformEvent('capability.unavailable', manifest.id, { moduleId: manifest.id, reason: effectiveHealth.detail });
      } else {
        this.emitPlatformEvent('module.started', manifest.id, { moduleId: manifest.id, status: effectiveStatus });
      }
    } else {
      await adapter.start();
      startedNow?.push(manifest);
      const isDegraded = plannedState === 'degraded';
      const effectiveStatus = isDegraded ? 'degraded' : 'running';
      this.registry.updateStatus(manifest.id, effectiveStatus);
      this.healthAggregator.recordHealth(manifest.id, {
        state: isDegraded ? 'degraded' : 'healthy',
        checkedAt: new Date().toISOString(),
        ...(isDegraded && plannedReasons.length > 0 ? { detail: plannedReasons.join('; ') } : {}),
      });
      this.emitPlatformEvent('module.started', manifest.id, { moduleId: manifest.id, status: effectiveStatus });
    }
  }

  async start(): Promise<void> {
    if (this.plan === undefined) await this.load();
    const order = this.plan?.order ?? [];
    const startedNow: ModuleManifest[] = [];

    for (const manifest of order) {
      const adapter = this.adapters.get(manifest.id);
      const plannedState = this.plan?.statuses.get(manifest.id) ?? 'ready';
      const plannedReasons = this.plan?.reasons.get(manifest.id) ?? [];

      // Do not mark capabilities active when no executable adapter exists.
      if (adapter === undefined) {
        const detail = 'no executable adapter registered';
        this.healthAggregator.recordHealth(manifest.id, {
          state: 'unavailable',
          checkedAt: new Date().toISOString(),
          detail,
        });
        this.healthAggregator.log({
          level: 'warn',
          moduleId: manifest.id,
          message: 'lifecycle.adapter.missing',
          data: { detail },
        });
        continue;
      }

      this.registry.updateStatus(manifest.id, 'starting');
      try {
        await this.activateAdapter(manifest, adapter, plannedState, plannedReasons, startedNow);
      } catch (error) {
        const message = error instanceof Error ? error.message : 'start failed';
        this.registry.updateStatus(manifest.id, 'failed');
        this.healthAggregator.recordHealth(manifest.id, {
          state: 'unavailable',
          checkedAt: new Date().toISOString(),
          detail: message,
        });
        this.emitPlatformEvent('module.failed', manifest.id, { moduleId: manifest.id, error: message });
        this.emitPlatformEvent('capability.unavailable', manifest.id, { moduleId: manifest.id, reason: message });
        await this.rollbackStarted(startedNow, manifest.id);
        throw new BootstrapError(`Failed to start module ${manifest.id}`, { cause: error });
      }
    }
  }

  async stop(): Promise<void> {
    this.stopHealthMonitor();
    const order = this.allManifests.length > 0 ? this.allManifests : (this.plan?.order ?? []);
    const errors: Array<{ moduleId: string; error: unknown }> = [];
    for (const manifest of [...order].reverse()) {
      const current = this.registry.get(manifest.id);
      if (!current || current.status === 'stopped' || current.status === 'registered') continue;
      const adapter = this.adapters.get(manifest.id);
      try {
        if (adapter !== undefined) {
          if (isLifecycleAdapter(adapter)) {
            const stopResult = await adapter.stop();
            if (!stopResult.ok) throw new Error(stopResult.error ?? 'lifecycle stop failed');
          } else {
            await adapter.stop();
          }
        }
        this.registry.updateStatus(manifest.id, 'stopped');
        this.healthAggregator.recordHealth(manifest.id, {
          state: 'unavailable',
          checkedAt: new Date().toISOString(),
          detail: 'module stopped',
        });
        this.emitPlatformEvent('module.stopped', manifest.id, { moduleId: manifest.id });
        this.emitPlatformEvent('capability.unavailable', manifest.id, { moduleId: manifest.id, reason: 'module stopped' });
      } catch (error) {
        const message = error instanceof Error ? error.message : 'stop failed';
        this.registry.updateStatus(manifest.id, 'failed');
        this.healthAggregator.recordHealth(manifest.id, {
          state: 'unhealthy',
          checkedAt: new Date().toISOString(),
          detail: message,
        });
        this.emitPlatformEvent('module.failed', manifest.id, { moduleId: manifest.id, error: message });
        errors.push({ moduleId: manifest.id, error });
      }
    }
    if (errors.length > 0) {
      const summary = errors.map(entry => entry.moduleId).join(', ');
      throw new BootstrapError(`Failed to stop module(s): ${summary}`, { cause: errors[0]!.error });
    }
  }

  async checkHealth(): Promise<Map<string, HealthStatus>> {
    // Recovery boundary: automatic recovery runs only for modules currently in
    // `running` or `degraded` that report `unhealthy` during a health check.
    // Modules already in `failed` (for example after an isolated worker/process
    // crash) are NOT polled automatically and require an explicit recover() call.
    const results = new Map<string, HealthStatus>();
    for (const manifest of this.allManifests) {
      const adapter = this.adapters.get(manifest.id);
      const current = this.registry.get(manifest.id);
      if (adapter === undefined || !isLifecycleAdapter(adapter)) continue;
      if (current?.status !== 'running' && current?.status !== 'degraded') continue;

      let status: HealthStatus;
      try {
        status = await adapter.health();
      } catch (error) {
        status = {
          state: 'unhealthy',
          checkedAt: new Date().toISOString(),
          detail: error instanceof Error ? error.message : 'health check threw',
        };
      }
      results.set(manifest.id, status);
      if (status.state === 'unhealthy' && typeof adapter.recover === 'function') {
        const recovered = await this.recover(manifest.id);
        if (recovered) {
          const refreshed = await Promise.resolve(adapter.health()).catch(() => status);
          results.set(manifest.id, refreshed);
          continue;
        }
      }
      this.healthAggregator.recordHealth(manifest.id, status);
      const nextStatus = status.state === 'healthy' ? 'running' : status.state === 'degraded' ? 'degraded' : 'failed';
      this.registry.updateStatus(manifest.id, nextStatus);
      if (nextStatus === 'failed') {
        this.emitPlatformEvent('module.failed', manifest.id, { moduleId: manifest.id, health: status });
        this.emitPlatformEvent('capability.unavailable', manifest.id, { moduleId: manifest.id, reason: status.detail });
      }
    }
    return results;
  }

  startHealthMonitor(intervalMs: number): void {
    if (!Number.isInteger(intervalMs) || intervalMs <= 0) {
      throw new RangeError('intervalMs must be a positive integer');
    }
    this.stopHealthMonitor();
    const timer = setInterval(() => {
      if (this.healthCheckInFlight) return;
      this.healthCheckInFlight = true;
      void this.checkHealth()
        .catch(error => {
          this.healthAggregator.log({
            level: 'error',
            moduleId: 'core.bootstrap',
            message: 'health.monitor.failed',
            data: { detail: error instanceof Error ? error.message : 'unknown error' },
          });
        })
        .finally(() => {
          this.healthCheckInFlight = false;
        });
    }, intervalMs);
    if (typeof timer === 'object' && timer !== null && 'unref' in timer && typeof (timer as { unref?: () => void }).unref === 'function') {
      (timer as { unref: () => void }).unref();
    }
    this.healthTimer = timer;
  }

  stopHealthMonitor(): void {
    if (this.healthTimer !== undefined) {
      clearInterval(this.healthTimer);
      this.healthTimer = undefined;
    }
  }

  async recover(moduleId: string, state?: unknown): Promise<boolean> {
    const adapter = this.adapters.get(moduleId);
    if (adapter === undefined || !isLifecycleAdapter(adapter) || typeof adapter.recover !== 'function') {
      return false;
    }
    const recoveryPayload = state !== undefined ? state : this.stateStore.snapshot(moduleId);
    const result = await adapter.recover(recoveryPayload);
    if (!result.ok) {
      this.registry.updateStatus(moduleId, 'failed');
      this.healthAggregator.recordHealth(moduleId, {
        state: 'unhealthy',
        checkedAt: new Date().toISOString(),
        detail: result.error ?? 'recover failed',
      });
      return false;
    }
    const health = await adapter.health();
    this.registry.updateStatus(moduleId, health.state === 'healthy' ? 'running' : health.state === 'degraded' ? 'degraded' : 'failed');
    this.healthAggregator.recordHealth(moduleId, health);
    return true;
  }

  async invokeCapability<TPayload = unknown, TResult = unknown>(
    address: string,
    payload: TPayload,
    options: Omit<CapabilityInvokeOptions, 'onOutcome' | 'policyGate'> = {},
  ): Promise<BoundaryResult<TResult>> {
    return this.capabilities.invoke<TPayload, TResult>(address, payload, {
      ...options,
      ...(this.enforcePolicyOnInvoke ? { policyGate: this.policyGate } : {}),
      onOutcome: (moduleId, latencyMs, ok, capAddress, correlationId) => {
        this.healthAggregator.recordCall(moduleId, latencyMs, ok, capAddress, correlationId);
      },
    });
  }

  async run(): Promise<void> {
    if (this.plan === undefined) await this.load();
    if (this.config.autoStart) await this.start();
  }

  private async rollbackStarted(startedNow: ModuleManifest[], failedModuleId?: string): Promise<void> {
    for (const manifest of [...startedNow].reverse()) {
      const adapter = this.adapters.get(manifest.id);
      const isFailedModule = manifest.id === failedModuleId;
      try {
        if (adapter !== undefined) await adapter.stop();
        if (!isFailedModule) {
          this.registry.updateStatus(manifest.id, 'stopped');
          this.healthAggregator.recordHealth(manifest.id, {
            state: 'unavailable',
            checkedAt: new Date().toISOString(),
            detail: 'rolled back after startup failure',
          });
        }
      } catch {
        this.registry.updateStatus(manifest.id, 'failed');
      }
    }
  }
}
