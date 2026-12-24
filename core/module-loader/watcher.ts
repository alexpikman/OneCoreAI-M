import { existsSync, watch } from 'node:fs';
import type { FSWatcher } from 'node:fs';
import { readdir, readFile, stat } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import type { DirectionRegistry } from '../direction-registry/direction-registry.js';
import type { ModuleManifest, RegisteredModule } from '../types.js';
import { ModuleLoader } from './loader.js';
import type { LoadedAdapter, ModuleLoaderOptions, ModuleScanFailure, ModuleScanSummary } from './types.js';

export interface WatcherHost {
  readonly directionRegistry: DirectionRegistry;
  readonly registry: {
    get(id: string): RegisteredModule | undefined;
  };
  registerDynamicModule(
    manifest: ModuleManifest,
    adapter: LoadedAdapter,
    options?: { autoStart?: boolean },
  ): Promise<RegisteredModule>;
  unregisterModule(moduleId: string): Promise<boolean>;
  handleExternalCrash(moduleId: string, error: string): void;
}

export interface ModuleWatcherOptions extends ModuleLoaderOptions {
  readonly modulesDirectory: string;
  readonly host: WatcherHost;
  readonly autoStart?: boolean;
  readonly debounceMs?: number;
  readonly onError?: (error: unknown) => void;
}

export class ModuleWatcher {
  readonly modulesDirectory: string;
  readonly loader: ModuleLoader;
  private readonly host: WatcherHost;
  private readonly autoStart: boolean;
  private readonly debounceMs: number;
  private readonly onError: ((error: unknown) => void) | undefined;

  private readonly trackedDirectories = new Map<string, string>();
  private readonly lastManifestContent = new Map<string, string>();
  private readonly pendingReload = new Set<string>();
  private watcher: FSWatcher | undefined;
  private debounceTimer: ReturnType<typeof setTimeout> | undefined;
  private scanning = false;

  constructor(options: ModuleWatcherOptions) {
    this.modulesDirectory = resolve(options.modulesDirectory);
    this.host = options.host;
    this.autoStart = options.autoStart ?? true;
    this.debounceMs = options.debounceMs ?? 80;
    this.onError = options.onError;
    this.loader = new ModuleLoader({
      directionRegistry: options.directionRegistry ?? options.host.directionRegistry,
      ...(options.hostApiVersion !== undefined ? { hostApiVersion: options.hostApiVersion } : {}),
      ...(options.permissionValidator !== undefined ? { permissionValidator: options.permissionValidator } : {}),
      ...(options.isolatedRequestTimeoutMs !== undefined ? { isolatedRequestTimeoutMs: options.isolatedRequestTimeoutMs } : {}),
      onCrash: (moduleId, error) => {
        this.host.handleExternalCrash(moduleId, error);
        options.onCrash?.(moduleId, error);
      },
    });
  }

  getTrackedModuleIds(): string[] {
    return [...this.trackedDirectories.keys()];
  }

  hasPendingReload(moduleId: string): boolean {
    return this.pendingReload.has(moduleId);
  }

  async scan(): Promise<ModuleScanSummary> {
    if (this.scanning) {
      return { discovered: [], registered: [], skipped: [], removed: [], modified: [], failures: [] };
    }
    this.scanning = true;
    try {
      const discovered: string[] = [];
      const registered: RegisteredModule[] = [];
      const skipped: string[] = [];
      const removed: string[] = [];
      const modified: string[] = [];
      const failures: ModuleScanFailure[] = [];

      const presentDirs = new Map<string, string>();
      if (existsSync(this.modulesDirectory)) {
        const entries = (await readdir(this.modulesDirectory)).sort();
        for (const entry of entries) {
          const fullDir = join(this.modulesDirectory, entry);
          const info = await stat(fullDir).catch(() => null);
          if (info === null || !info.isDirectory()) continue;
          const manifestFile = join(fullDir, 'manifest.json');
          if (!existsSync(manifestFile)) continue;
          presentDirs.set(entry, fullDir);
          discovered.push(entry);
        }
      }

      // Remove tracked modules whose directory was deleted from disk.
      for (const [trackedId] of [...this.trackedDirectories.entries()]) {
        if (!presentDirs.has(trackedId)) {
          try {
            await this.host.unregisterModule(trackedId);
            this.trackedDirectories.delete(trackedId);
            this.lastManifestContent.delete(trackedId);
            this.pendingReload.delete(trackedId);
            removed.push(trackedId);
          } catch (error) {
            failures.push({
              directory: join(this.modulesDirectory, trackedId),
              moduleId: trackedId,
              error: error instanceof Error ? error.message : 'failed to remove deleted module',
            });
          }
        }
      }

      // Discover and register new modules; mark changed tracked modules without silent hot-reload.
      for (const [dirName, fullDir] of presentDirs.entries()) {
        const manifestRaw = await readFile(join(fullDir, 'manifest.json'), 'utf8').catch(() => '');
        if (this.trackedDirectories.has(dirName)) {
          const prev = this.lastManifestContent.get(dirName);
          if (prev !== undefined && prev !== manifestRaw) {
            this.pendingReload.add(dirName);
            this.lastManifestContent.set(dirName, manifestRaw);
            modified.push(dirName);
          }
          continue;
        }

        // Skip modules already registered statically (for example built-in journal).
        if (this.host.registry.get(dirName) !== undefined) {
          skipped.push(dirName);
          continue;
        }

        try {
          const record = await this.loadAndRegisterDirectory(fullDir, dirName, manifestRaw);
          registered.push(record);
        } catch (error) {
          failures.push({
            directory: fullDir,
            moduleId: dirName,
            error: error instanceof Error ? error.message : 'failed to load module',
          });
        }
      }

      return { discovered, registered, skipped, removed, modified, failures };
    } finally {
      this.scanning = false;
    }
  }

  async loadAndRegisterDirectory(
    moduleDirectory: string,
    expectedId?: string,
    rawManifestText?: string,
  ): Promise<RegisteredModule> {
    const absDir = resolve(moduleDirectory);
    const loaded = await this.loader.loadFromDirectory(absDir, {
      ...(expectedId !== undefined ? { expectedId } : {}),
    });
    const manifestText = rawManifestText ?? await readFile(join(absDir, 'manifest.json'), 'utf8');
    const record = await this.host.registerDynamicModule(loaded.manifest, loaded.adapter, {
      autoStart: this.autoStart,
    });
    this.trackedDirectories.set(loaded.moduleId, absDir);
    this.lastManifestContent.set(loaded.moduleId, manifestText);
    this.pendingReload.delete(loaded.moduleId);
    return record;
  }

  async reloadModule(moduleId: string): Promise<RegisteredModule> {
    const dir = resolve(this.trackedDirectories.get(moduleId) ?? join(this.modulesDirectory, moduleId));
    if (!existsSync(join(dir, 'manifest.json'))) {
      throw new Error(`Plugin directory not found for module reload: ${moduleId}`);
    }
    // Load and validate the updated plugin BEFORE unregistering the live module,
    // so a missing entry file, syntax error, or bad manifest leaves the current module intact.
    const loaded = await this.loader.loadFromDirectory(dir, { expectedId: moduleId });
    const manifestText = await readFile(join(dir, 'manifest.json'), 'utf8');
    if (this.host.registry.get(moduleId) !== undefined) {
      await this.host.unregisterModule(moduleId);
    }
    const record = await this.host.registerDynamicModule(loaded.manifest, loaded.adapter, {
      autoStart: this.autoStart,
    });
    this.trackedDirectories.set(loaded.moduleId, dir);
    this.lastManifestContent.set(loaded.moduleId, manifestText);
    this.pendingReload.delete(loaded.moduleId);
    return record;
  }

  async removeModule(moduleId: string): Promise<void> {
    if (this.host.registry.get(moduleId) !== undefined) {
      await this.host.unregisterModule(moduleId);
    }
    this.trackedDirectories.delete(moduleId);
    this.lastManifestContent.delete(moduleId);
    this.pendingReload.delete(moduleId);
  }

  startWatching(): void {
    if (this.watcher !== undefined || !existsSync(this.modulesDirectory)) return;
    try {
      this.watcher = watch(this.modulesDirectory, { recursive: false }, () => {
        if (this.debounceTimer !== undefined) {
          clearTimeout(this.debounceTimer);
        }
        this.debounceTimer = setTimeout(() => {
          void this.scan().catch((error) => {
            this.onError?.(error);
          });
        }, this.debounceMs);
        if (
          typeof this.debounceTimer === 'object' &&
          this.debounceTimer !== null &&
          'unref' in this.debounceTimer &&
          typeof (this.debounceTimer as { unref?: () => void }).unref === 'function'
        ) {
          (this.debounceTimer as { unref: () => void }).unref();
        }
      });
    } catch (error) {
      this.onError?.(error);
    }
  }

  stop(): void {
    if (this.debounceTimer !== undefined) {
      clearTimeout(this.debounceTimer);
      this.debounceTimer = undefined;
    }
    if (this.watcher !== undefined) {
      this.watcher.close();
      this.watcher = undefined;
    }
  }
}
