import { randomUUID } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import type {
  DiscoveredGgufModel,
  GgufFolderEntry,
  LoadedRuntimeInstance,
  LocalRuntimeStateSnapshot,
  ResourceEstimateRequest,
  RuntimeLoadRequest,
  RuntimeLoadResponse,
  RuntimeProfileId,
} from '../../contracts/local-runtime@1.js';
import type { HealthStatus, LifecycleAdapter, LifecycleContext, LifecycleResult } from '../../core/lifecycle/dependency-plan.js';
import {
  buildRuntimeProfiles,
  estimateModelResources,
  probeHardware,
  scanGgufFolder,
  validateFolderPath,
} from './engine.js';

interface PersistedRuntimeState {
  version: 1;
  activeRuntimeProfile: RuntimeProfileId;
  ramReserveMb: number;
  vramReserveMb: number;
  autoBlockUnsafeModels: boolean;
  embeddedEndpoint: string;
  clusterEndpoint: string;
  embeddedConcurrency: number;
  clusterConcurrency: number;
  gpuDeviceIndex: number;
  folders: Array<{ path: string; label: string; addedAt: string }>;
  lastScanAt: string | null;
  updatedAt: string;
}

const VALID_PROFILES = new Set<RuntimeProfileId>(['embedded-local', 'isolated-cluster']);

function parseEnvDirs(): string[] {
  const raw = process.env.LOCAL_GGUF_DIRS?.trim();
  if (!raw) return [];
  return raw.split(/[;,]/).map(s => s.trim()).filter(Boolean);
}

export class LocalRuntimeModule implements LifecycleAdapter {
  private ctx: LifecycleContext | undefined;
  private storagePath: string | undefined;
  private started = false;
  private folders: GgufFolderEntry[] = [];
  private discoveredModels: DiscoveredGgufModel[] = [];
  private instances = new Map<string, LoadedRuntimeInstance>();
  private state: PersistedRuntimeState = {
    version: 1,
    activeRuntimeProfile: process.env.RUNTIME_PROFILE === 'isolated-cluster' ? 'isolated-cluster' : 'embedded-local',
    ramReserveMb: 1024,
    vramReserveMb: 512,
    autoBlockUnsafeModels: true,
    embeddedEndpoint: process.env.LOCAL_LLM_BASE_URL?.trim() || 'http://127.0.0.1:8080/v1',
    clusterEndpoint: process.env.RUNTIME_CLUSTER_URL?.trim() || `http://127.0.0.1:${process.env.RUNTIME_PORT?.trim() || '3103'}`,
    embeddedConcurrency: 1,
    clusterConcurrency: 4,
    gpuDeviceIndex: 0,
    folders: [],
    lastScanAt: null,
    updatedAt: new Date().toISOString(),
  };

  constructor(private readonly overrideStoragePath?: string) {}

  init(ctx: LifecycleContext): LifecycleResult {
    this.ctx = ctx;
    this.storagePath = this.overrideStoragePath ?? (typeof ctx.config?.storagePath === 'string' ? ctx.config.storagePath : undefined);
    this.load();
    this.seedEnvFolders();

    const caps = ctx.capabilities;
    if (caps !== undefined) {
      caps.registerHandler('local-runtime.status@1', ctx.moduleId, async () => this.getSnapshot());
      caps.registerHandler('local-runtime.hardware@1', ctx.moduleId, async () => probeHardware(this.state.ramReserveMb));
      caps.registerHandler('local-runtime.folders.list@1', ctx.moduleId, () => ({ folders: this.folders, models: this.discoveredModels, lastScanAt: this.state.lastScanAt }));
      caps.registerHandler('local-runtime.folders.set@1', ctx.moduleId, async (payload) => this.setFolders(payload));
      caps.registerHandler('local-runtime.models.scan@1', ctx.moduleId, async () => this.scanAllFolders());
      caps.registerHandler('local-runtime.models.estimate@1', ctx.moduleId, async (payload) => this.estimate(payload));
      caps.registerHandler('local-runtime.models.load@1', ctx.moduleId, async (payload) => this.loadModel(payload));
      caps.registerHandler('local-runtime.models.unload@1', ctx.moduleId, (payload) => this.unloadModel(payload));
      caps.registerHandler('local-runtime.runtimes.list@1', ctx.moduleId, async () => {
        const hardware = await probeHardware(this.state.ramReserveMb);
        return {
          activeRuntimeProfile: this.state.activeRuntimeProfile,
          runtimes: buildRuntimeProfiles({
            activeProfile: this.state.activeRuntimeProfile,
            embeddedEndpoint: this.state.embeddedEndpoint,
            clusterEndpoint: this.state.clusterEndpoint,
            embeddedConcurrency: this.state.embeddedConcurrency,
            clusterConcurrency: this.state.clusterConcurrency,
            gpuDeviceIndex: this.state.gpuDeviceIndex,
            hardware,
          }),
        };
      });
      caps.registerHandler('local-runtime.runtimes.select@1', ctx.moduleId, async (payload) => this.selectRuntime(payload));
      caps.registerHandler('local-runtime.runtimes.configure@1', ctx.moduleId, async (payload) => this.configure(payload));
    }
    return { ok: true };
  }

  start(): LifecycleResult {
    this.started = true;
    this.ctx?.capabilities?.markModuleActive(this.ctx.moduleId);
    this.scanAllFoldersSync();
    return { ok: true };
  }

  stop(): LifecycleResult {
    this.started = false;
    this.instances.clear();
    this.ctx?.capabilities?.markModuleUnavailable(this.ctx.moduleId, 'local-runtime stopped');
    return { ok: true };
  }

  health(): HealthStatus {
    return {
      state: this.started ? 'healthy' : 'unavailable',
      checkedAt: new Date().toISOString(),
      detail: `profile=${this.state.activeRuntimeProfile}, folders=${this.folders.length}, models=${this.discoveredModels.length}, running=${this.instances.size}`,
    };
  }

  private ensureRunning(): void {
    if (!this.started) throw new Error('local-runtime module is stopped');
  }

  private seedEnvFolders(): void {
    const envDirs = parseEnvDirs();
    for (const dir of envDirs) {
      try {
        const resolved = validateFolderPath(dir);
        if (!this.state.folders.some(f => f.path === resolved)) {
          this.state.folders.push({ path: resolved, label: resolved.split('/').pop() || resolved, addedAt: new Date().toISOString() });
        }
      } catch {
        // Ignore invalid env directory.
      }
    }
    this.folders = this.state.folders.map(f => ({
      path: f.path,
      label: f.label,
      exists: existsSync(f.path),
      readable: existsSync(f.path),
      modelCount: 0,
      addedAt: f.addedAt,
    }));
  }

  private load(): void {
    if (!this.storagePath || !existsSync(this.storagePath)) return;
    try {
      const parsed = JSON.parse(readFileSync(this.storagePath, 'utf8')) as Partial<PersistedRuntimeState>;
      if (parsed.version === 1) {
        this.state = {
          ...this.state,
          ...parsed,
          activeRuntimeProfile: parsed.activeRuntimeProfile && VALID_PROFILES.has(parsed.activeRuntimeProfile)
            ? parsed.activeRuntimeProfile
            : this.state.activeRuntimeProfile,
          ramReserveMb: typeof parsed.ramReserveMb === 'number' && parsed.ramReserveMb >= 256
            ? Math.round(parsed.ramReserveMb)
            : this.state.ramReserveMb,
          vramReserveMb: typeof parsed.vramReserveMb === 'number' && parsed.vramReserveMb >= 128
            ? Math.round(parsed.vramReserveMb)
            : this.state.vramReserveMb,
          autoBlockUnsafeModels: typeof parsed.autoBlockUnsafeModels === 'boolean'
            ? parsed.autoBlockUnsafeModels
            : this.state.autoBlockUnsafeModels,
          folders: Array.isArray(parsed.folders) ? parsed.folders.filter(f => typeof f?.path === 'string') : [],
        };
      }
    } catch {
      // Keep default state.
    }
  }

  private persist(): void {
    if (!this.storagePath) return;
    mkdirSync(dirname(this.storagePath), { recursive: true });
    const tmp = `${this.storagePath}.${process.pid}.${randomUUID()}.tmp`;
    writeFileSync(tmp, JSON.stringify(this.state, null, 2) + '\n', 'utf8');
    renameSync(tmp, this.storagePath);
  }

  private scanAllFoldersSync(): { folders: GgufFolderEntry[]; models: DiscoveredGgufModel[]; lastScanAt: string } {
    const now = new Date().toISOString();
    const allModels: DiscoveredGgufModel[] = [];
    const seenPaths = new Set<string>();
    const nextFolders: GgufFolderEntry[] = [];

    for (const folder of this.state.folders) {
      try {
        const res = scanGgufFolder(folder.path);
        let count = 0;
        for (const m of res.models) {
          if (!seenPaths.has(m.filePath)) {
            seenPaths.add(m.filePath);
            allModels.push(m);
            count++;
          }
        }
        nextFolders.push({
          path: folder.path,
          label: folder.label,
          exists: res.exists,
          readable: res.readable,
          modelCount: count,
          addedAt: folder.addedAt,
          lastScannedAt: now,
          ...(res.error ? { error: res.error } : {}),
        });
      } catch (err) {
        nextFolders.push({
          path: folder.path,
          label: folder.label,
          exists: false,
          readable: false,
          modelCount: 0,
          addedAt: folder.addedAt,
          lastScannedAt: now,
          error: err instanceof Error ? err.message : String(err),
        });
      }
    }

    this.folders = nextFolders;
    this.discoveredModels = allModels;
    this.state.lastScanAt = now;
    return { folders: nextFolders, models: allModels, lastScanAt: now };
  }

  private async scanAllFolders() {
    this.ensureRunning();
    const result = this.scanAllFoldersSync();
    this.state.updatedAt = new Date().toISOString();
    this.persist();
    void this.ctx?.events?.publish({
      eventId: randomUUID(),
      eventName: 'local-runtime.scanned',
      contractVersion: '1.0.0',
      timestamp: this.state.updatedAt,
      sourceModuleId: this.ctx.moduleId,
      payload: { folderCount: result.folders.length, modelCount: result.models.length },
    }).catch(() => undefined);
    return result;
  }

  private async setFolders(raw: unknown) {
    this.ensureRunning();
    const rec = (typeof raw === 'object' && raw !== null ? raw : {}) as Record<string, unknown>;
    const action = typeof rec.action === 'string' ? rec.action : 'replace';

    if (action === 'add') {
      const pathStr = typeof rec.path === 'string' ? validateFolderPath(rec.path) : '';
      if (!pathStr) throw new Error('Укажите путь к папке с GGUF-моделями');
      const label = typeof rec.label === 'string' && rec.label.trim() ? rec.label.trim().slice(0, 80) : pathStr.split('/').pop() || pathStr;
      if (!this.state.folders.some(f => f.path === pathStr)) {
        this.state.folders.push({ path: pathStr, label, addedAt: new Date().toISOString() });
      }
    } else if (action === 'remove') {
      const pathStr = typeof rec.path === 'string' ? validateFolderPath(rec.path) : '';
      this.state.folders = this.state.folders.filter(f => f.path !== pathStr);
    } else if (Array.isArray(rec.folders)) {
      const next: Array<{ path: string; label: string; addedAt: string }> = [];
      for (const item of rec.folders.slice(0, 32)) {
        const rawPath = typeof item === 'string' ? item : (typeof item === 'object' && item !== null && typeof (item as { path?: unknown }).path === 'string' ? (item as { path: string }).path : '');
        if (!rawPath.trim()) continue;
        const resolved = validateFolderPath(rawPath);
        if (next.some(f => f.path === resolved)) continue;
        const label = typeof item === 'object' && item !== null && typeof (item as { label?: unknown }).label === 'string' && (item as { label: string }).label.trim()
          ? (item as { label: string }).label.trim().slice(0, 80)
          : resolved.split('/').pop() || resolved;
        next.push({ path: resolved, label, addedAt: new Date().toISOString() });
      }
      this.state.folders = next;
    } else {
      throw new Error('Expected folders array or action=add|remove');
    }

    this.state.updatedAt = new Date().toISOString();
    this.persist();
    return this.scanAllFoldersSync();
  }

  private async estimate(raw: unknown) {
    this.ensureRunning();
    const req = (typeof raw === 'object' && raw !== null ? raw : {}) as ResourceEstimateRequest;
    const hardware = await probeHardware(req.ramReserveMb ?? this.state.ramReserveMb);
    return estimateModelResources(
      {
        ...req,
        ramReserveMb: req.ramReserveMb ?? this.state.ramReserveMb,
        vramReserveMb: req.vramReserveMb ?? this.state.vramReserveMb,
      },
      hardware,
      this.state.activeRuntimeProfile,
    );
  }

  private async loadModel(raw: unknown): Promise<RuntimeLoadResponse> {
    this.ensureRunning();
    const req = (typeof raw === 'object' && raw !== null ? raw : {}) as RuntimeLoadRequest;
    const found = req.modelId
      ? this.discoveredModels.find(m => m.id === req.modelId || m.filePath === req.modelId)
      : req.modelPath
        ? this.discoveredModels.find(m => m.filePath === req.modelPath)
        : undefined;

    const modelPath = found?.filePath ?? req.modelPath?.trim() ?? '';
    const modelName = found?.name ?? req.modelName?.trim() ?? (modelPath ? modelPath.split('/').pop() ?? 'local-model' : 'local-model');
    const modelId = found?.id ?? req.modelId ?? `gguf:${modelName.toLowerCase().replace(/[^a-z0-9._-]+/g, '-')}`;
    const runtimeProfile: RuntimeProfileId = req.runtimeProfile && VALID_PROFILES.has(req.runtimeProfile)
      ? req.runtimeProfile
      : this.state.activeRuntimeProfile;

    const hardware = await probeHardware(this.state.ramReserveMb);
    const estimate = estimateModelResources(
      {
        ...(modelPath ? { modelPath } : {}),
        ...(found ? { modelSizeMb: found.sizeMb, quantization: found.quantization, layerCount: found.layerCount } : {}),
        ...(req.contextLength !== undefined ? { contextLength: req.contextLength } : {}),
        ...(req.gpuLayers !== undefined ? { gpuLayers: req.gpuLayers } : {}),
        ramReserveMb: this.state.ramReserveMb,
        vramReserveMb: this.state.vramReserveMb,
        runtimeProfile,
      },
      hardware,
      runtimeProfile,
    );

    if (!estimate.canLaunch && (this.state.autoBlockUnsafeModels && !req.forceUnsafe)) {
      return {
        ok: false,
        blocked: true,
        reason: estimate.reasons.join(' '),
        estimate,
      };
    }

    const endpointUrl = runtimeProfile === 'isolated-cluster' ? this.state.clusterEndpoint : this.state.embeddedEndpoint;
    const backend: LoadedRuntimeInstance['backend'] = hardware.llamaServerAvailable
      ? 'llama-server'
      : hardware.ollamaAvailable
        ? 'ollama'
        : 'openai-compat';

    const note = hardware.llamaServerAvailable || hardware.ollamaAvailable
      ? `Инстанс зарегистрирован на профиле ${runtimeProfile} (${backend}).`
      : 'Локальный бинарник llama-server/ollama не найден на хосте: слот зарегистрирован с защитой ресурсов, подключите endpoint URL в настройках раннера.';

    const instance: LoadedRuntimeInstance = {
      id: `inst-${randomUUID().slice(0, 8)}`,
      modelId,
      modelName,
      modelPath,
      runtimeProfile,
      endpointUrl,
      backend,
      status: 'running',
      contextLength: estimate.contextLength,
      gpuLayers: estimate.gpuLayers,
      pid: null,
      startedAt: new Date().toISOString(),
      estimate,
      note,
    };

    // Embedded runtime enforces single active slot to protect host RAM.
    if (runtimeProfile === 'embedded-local') {
      for (const [k, existing] of this.instances.entries()) {
        if (existing.runtimeProfile === 'embedded-local') this.instances.delete(k);
      }
    }
    this.instances.set(instance.id, instance);

    void this.ctx?.events?.publish({
      eventId: randomUUID(),
      eventName: 'local-runtime.loaded',
      contractVersion: '1.0.0',
      timestamp: instance.startedAt,
      sourceModuleId: this.ctx.moduleId,
      payload: { instanceId: instance.id, modelId: instance.modelId, runtimeProfile, verdict: estimate.verdict },
    }).catch(() => undefined);

    return { ok: true, blocked: false, estimate, instance };
  }

  private unloadModel(raw: unknown): { ok: boolean; removed: number; instances: LoadedRuntimeInstance[] } {
    this.ensureRunning();
    const rec = (typeof raw === 'object' && raw !== null ? raw : {}) as Record<string, unknown>;
    const instanceId = typeof rec.instanceId === 'string' ? rec.instanceId : undefined;
    const modelId = typeof rec.modelId === 'string' ? rec.modelId : undefined;
    let removed = 0;

    if (instanceId && this.instances.delete(instanceId)) {
      removed = 1;
    } else if (modelId) {
      for (const [k, inst] of this.instances.entries()) {
        if (inst.modelId === modelId || inst.id === modelId) {
          this.instances.delete(k);
          removed++;
        }
      }
    } else if (rec.all === true) {
      removed = this.instances.size;
      this.instances.clear();
    }

    return { ok: true, removed, instances: Array.from(this.instances.values()) };
  }

  private async selectRuntime(raw: unknown) {
    this.ensureRunning();
    const rec = (typeof raw === 'object' && raw !== null ? raw : {}) as Record<string, unknown>;
    const profileId = rec.profileId;
    if (typeof profileId !== 'string' || !VALID_PROFILES.has(profileId as RuntimeProfileId)) {
      throw new Error('Invalid runtime profileId; expected embedded-local or isolated-cluster');
    }
    this.state.activeRuntimeProfile = profileId as RuntimeProfileId;
    this.state.updatedAt = new Date().toISOString();
    this.persist();
    return this.getSnapshot();
  }

  private async configure(raw: unknown) {
    this.ensureRunning();
    const rec = (typeof raw === 'object' && raw !== null ? raw : {}) as Record<string, unknown>;
    if (typeof rec.activeRuntimeProfile === 'string' && VALID_PROFILES.has(rec.activeRuntimeProfile as RuntimeProfileId)) {
      this.state.activeRuntimeProfile = rec.activeRuntimeProfile as RuntimeProfileId;
    }
    if (typeof rec.ramReserveMb === 'number' && Number.isFinite(rec.ramReserveMb)) {
      this.state.ramReserveMb = Math.max(256, Math.min(65536, Math.round(rec.ramReserveMb)));
    }
    if (typeof rec.vramReserveMb === 'number' && Number.isFinite(rec.vramReserveMb)) {
      this.state.vramReserveMb = Math.max(128, Math.min(32768, Math.round(rec.vramReserveMb)));
    }
    if (typeof rec.autoBlockUnsafeModels === 'boolean') {
      this.state.autoBlockUnsafeModels = rec.autoBlockUnsafeModels;
    }
    if (typeof rec.embeddedEndpoint === 'string' && rec.embeddedEndpoint.trim()) {
      const u = new URL(rec.embeddedEndpoint.trim());
      if (u.protocol !== 'http:' && u.protocol !== 'https:') throw new Error('Endpoint must use http:// or https://');
      this.state.embeddedEndpoint = u.toString().replace(/\/+$/, '');
    }
    if (typeof rec.clusterEndpoint === 'string' && rec.clusterEndpoint.trim()) {
      const u = new URL(rec.clusterEndpoint.trim());
      if (u.protocol !== 'http:' && u.protocol !== 'https:') throw new Error('Endpoint must use http:// or https://');
      this.state.clusterEndpoint = u.toString().replace(/\/+$/, '');
    }
    if (typeof rec.embeddedConcurrency === 'number' && Number.isFinite(rec.embeddedConcurrency)) {
      this.state.embeddedConcurrency = Math.max(1, Math.min(4, Math.round(rec.embeddedConcurrency)));
    }
    if (typeof rec.clusterConcurrency === 'number' && Number.isFinite(rec.clusterConcurrency)) {
      this.state.clusterConcurrency = Math.max(1, Math.min(16, Math.round(rec.clusterConcurrency)));
    }
    if (typeof rec.gpuDeviceIndex === 'number' && Number.isFinite(rec.gpuDeviceIndex)) {
      this.state.gpuDeviceIndex = Math.max(0, Math.min(16, Math.round(rec.gpuDeviceIndex)));
    }
    this.state.updatedAt = new Date().toISOString();
    this.persist();
    return this.getSnapshot();
  }

  async getSnapshot(): Promise<LocalRuntimeStateSnapshot> {
    const hardware = await probeHardware(this.state.ramReserveMb);
    return {
      activeRuntimeProfile: this.state.activeRuntimeProfile,
      ramReserveMb: this.state.ramReserveMb,
      vramReserveMb: this.state.vramReserveMb,
      autoBlockUnsafeModels: this.state.autoBlockUnsafeModels,
      hardware,
      runtimes: buildRuntimeProfiles({
        activeProfile: this.state.activeRuntimeProfile,
        embeddedEndpoint: this.state.embeddedEndpoint,
        clusterEndpoint: this.state.clusterEndpoint,
        embeddedConcurrency: this.state.embeddedConcurrency,
        clusterConcurrency: this.state.clusterConcurrency,
        gpuDeviceIndex: this.state.gpuDeviceIndex,
        hardware,
      }),
      folders: this.folders,
      models: this.discoveredModels,
      instances: Array.from(this.instances.values()),
      lastScanAt: this.state.lastScanAt,
      updatedAt: this.state.updatedAt,
    };
  }
}

export function createLocalRuntimeAdapter(storagePath?: string): LocalRuntimeModule {
  return new LocalRuntimeModule(storagePath);
}
