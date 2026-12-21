import { existsSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { formatCapabilityAddress, resolveProvidedAddress } from '../capabilities/capability-registry.js';
import type { CapabilityHandler } from '../capabilities/capability-registry.js';
import { checkContractCompatibility } from '../contracts/semver.js';
import { DirectionRegistry } from '../direction-registry/direction-registry.js';
import { OneCoreError } from '../errors.js';
import { ProcessIsolatedAdapter } from '../isolation/process-runner.js';
import { WorkerIsolatedAdapter } from '../isolation/worker-runner.js';
import type { LifecycleAdapter, LifecycleContext, LifecycleResult } from '../lifecycle/dependency-plan.js';
import { validateManifest } from '../manifest/validate.js';
import type { LifecycleHookName, ModuleManifest } from '../types.js';
export { resolveProvidedAddress };
import {
  DEFAULT_HOST_API_VERSION,
  type LoadedPluginModule,
  type ModuleLoaderOptions,
  type PermissionCheckFn,
} from './types.js';

const ENTRY_CANDIDATES = ['src/index.js', 'src/index.mjs', 'index.js', 'index.mjs'] as const;

const SAFE_PERMISSION_EXACT = new Set([
  'events.publish',
  'events.subscribe',
  'events.*',
  'capabilities.invoke',
  'capabilities.*',
  'state.read',
  'state.write',
]);

function hasTraversalSegment(rawPath: string): boolean {
  if (rawPath.length === 0 || rawPath.includes('\0') || rawPath.includes('\\')) return true;
  if (rawPath.startsWith('/') || rawPath.startsWith('~')) return true;
  return rawPath.split('/').some((seg) => seg === '..');
}

export function isDefaultAllowedPermission(permission: string): boolean {
  if (SAFE_PERMISSION_EXACT.has(permission)) return true;
  if (permission.startsWith('fs.read:')) {
    return !hasTraversalSegment(permission.slice('fs.read:'.length));
  }
  if (permission.startsWith('fs.write:')) {
    return !hasTraversalSegment(permission.slice('fs.write:'.length));
  }
  if (permission.startsWith('events.publish:') || permission.startsWith('events.subscribe:')) {
    const scope = permission.slice(permission.indexOf(':') + 1);
    return scope.length > 0 && scope !== '*';
  }
  if (permission.startsWith('capabilities.invoke:')) {
    const scope = permission.slice('capabilities.invoke:'.length);
    return scope.length > 0 && scope !== '*';
  }
  if (permission.startsWith('net.fetch:')) {
    const target = permission.slice('net.fetch:'.length);
    return target.length > 0 && target !== '*';
  }
  return false;
}

export function validateModuleCompatibility(
  manifest: ModuleManifest,
  hostApiVersion: string = DEFAULT_HOST_API_VERSION,
): void {
  const result = checkContractCompatibility(manifest.apiVersion, hostApiVersion);
  if (!result.compatible) {
    throw new OneCoreError(
      `Module "${manifest.id}" requires incompatible apiVersion ${manifest.apiVersion} (host: ${hostApiVersion}): ${result.message}`,
      'MODULE_API_INCOMPATIBLE',
    );
  }
}

export function validateModulePermissions(
  manifest: ModuleManifest,
  validator: PermissionCheckFn = isDefaultAllowedPermission,
): void {
  const denied = manifest.permissions.filter((permission) => !validator(permission, manifest));
  if (denied.length > 0) {
    throw new OneCoreError(
      `Module "${manifest.id}" requested disallowed permissions: ${denied.join(', ')}`,
      'MODULE_PERMISSION_DENIED',
    );
  }
}

export function resolvePluginEntryFile(moduleDirectory: string): string | undefined {
  for (const rel of ENTRY_CANDIDATES) {
    const candidate = resolve(moduleDirectory, rel);
    if (existsSync(candidate)) return candidate;
  }
  return undefined;
}

function assertLifecycleAdapterShape(adapter: unknown, manifest: ModuleManifest): asserts adapter is LifecycleAdapter {
  if (typeof adapter !== 'object' || adapter === null) {
    throw new OneCoreError(
      `Module "${manifest.id}" entry did not export an adapter object`,
      'MODULE_LIFECYCLE_INVALID',
    );
  }
  const requiredHooks: LifecycleHookName[] =
    manifest.lifecycle !== undefined && manifest.lifecycle.length > 0
      ? manifest.lifecycle
      : ['init', 'start', 'stop', 'health'];

  const record = adapter as Record<string, unknown>;
  for (const hook of requiredHooks) {
    if (typeof record[hook] !== 'function') {
      throw new OneCoreError(
        `Module "${manifest.id}" adapter is missing required lifecycle method "${hook}()"`,
        'MODULE_LIFECYCLE_INVALID',
      );
    }
  }
}

function extractAdapterInstance(
  exportedModule: Record<string, unknown>,
  manifest: ModuleManifest,
  config?: Record<string, unknown>,
): LifecycleAdapter {
  let candidate: unknown;
  if (typeof exportedModule.createAdapter === 'function') {
    candidate = (exportedModule.createAdapter as (cfg?: Record<string, unknown>) => unknown)(config);
  } else if (exportedModule.default !== undefined) {
    const def = exportedModule.default;
    if (typeof def === 'function') {
      const ctorOrFactory = def as { prototype?: Record<string, unknown>; new (cfg?: Record<string, unknown>): unknown };
      const looksLikeClass =
        typeof ctorOrFactory.prototype === 'object' &&
        ctorOrFactory.prototype !== null &&
        typeof ctorOrFactory.prototype.start === 'function';
      candidate = looksLikeClass
        ? new ctorOrFactory(config)
        : (def as (cfg?: Record<string, unknown>) => unknown)(config);
    } else {
      candidate = def;
    }
  } else {
    candidate = exportedModule;
  }

  assertLifecycleAdapterShape(candidate, manifest);
  return candidate;
}

function wrapSharedAdapterWithContractCheck(
  rawAdapter: LifecycleAdapter,
  manifest: ModuleManifest,
): LifecycleAdapter {
  const expectedAddresses = manifest.provides.map((ref) => resolveProvidedAddress(ref));
  const optionalHandlers = (rawAdapter as { handlers?: Record<string, CapabilityHandler> }).handlers;

  return {
    async init(ctx: LifecycleContext): Promise<LifecycleResult> {
      const initResult = await rawAdapter.init(ctx);
      if (!initResult.ok) return initResult;

      if (optionalHandlers !== undefined && ctx.capabilities !== undefined) {
        for (const [address, fn] of Object.entries(optionalHandlers)) {
          if (typeof fn === 'function' && !ctx.capabilities.hasHandler(address, manifest.id)) {
            ctx.capabilities.registerHandler(address, manifest.id, fn);
          }
        }
      }

      if (ctx.capabilities !== undefined) {
        for (const address of expectedAddresses) {
          if (!ctx.capabilities.hasHandler(address, manifest.id)) {
            await Promise.resolve(rawAdapter.stop()).catch(() => undefined);
            return {
              ok: false,
              error: `Module "${manifest.id}" did not register handler for declared capability "${address}"`,
            };
          }
        }
      }
      return initResult;
    },
    start: () => rawAdapter.start(),
    stop: () => rawAdapter.stop(),
    health: () => rawAdapter.health(),
    ...(typeof rawAdapter.recover === 'function'
      ? { recover: (state: unknown) => rawAdapter.recover!(state) }
      : {}),
  };
}

export class ModuleLoader {
  private readonly hostApiVersion: string;
  private readonly directionRegistry: DirectionRegistry;
  private readonly permissionValidator: PermissionCheckFn;
  private readonly isolatedRequestTimeoutMs: number;
  private readonly onCrash: ((moduleId: string, error: string) => void) | undefined;
  private importNonce = 0;

  constructor(options: ModuleLoaderOptions = {}) {
    this.hostApiVersion = options.hostApiVersion ?? DEFAULT_HOST_API_VERSION;
    this.directionRegistry = options.directionRegistry ?? new DirectionRegistry();
    this.permissionValidator = options.permissionValidator ?? isDefaultAllowedPermission;
    this.isolatedRequestTimeoutMs = options.isolatedRequestTimeoutMs ?? 5_000;
    this.onCrash = options.onCrash;
  }

  async readAndValidateManifest(moduleDirectory: string, expectedId?: string): Promise<ModuleManifest> {
    const manifestPath = join(moduleDirectory, 'manifest.json');
    let raw: unknown;
    try {
      raw = JSON.parse(await readFile(manifestPath, 'utf8'));
    } catch (error) {
      throw new OneCoreError(
        `Cannot read manifest.json in ${moduleDirectory}`,
        'MODULE_MANIFEST_READ_FAILED',
        { cause: error },
      );
    }

    validateManifest(raw);

    if (expectedId !== undefined && raw.id !== expectedId) {
      throw new OneCoreError(
        `Module directory "${expectedId}" must match manifest.id "${raw.id}"`,
        'MODULE_ID_MISMATCH',
      );
    }

    validateModuleCompatibility(raw, this.hostApiVersion);
    validateModulePermissions(raw, this.permissionValidator);
    return raw;
  }

  async loadFromDirectory(
    moduleDirectory: string,
    options: { config?: Record<string, unknown>; expectedId?: string } = {},
  ): Promise<LoadedPluginModule> {
    const absDir = resolve(moduleDirectory);
    const manifest = await this.readAndValidateManifest(absDir, options.expectedId);
    const entryPath = resolvePluginEntryFile(absDir);
    if (entryPath === undefined) {
      throw new OneCoreError(
        `Module "${manifest.id}" entry file not found (expected src/index.js, src/index.mjs, index.js, or index.mjs)`,
        'MODULE_ENTRY_MISSING',
      );
    }

    const isolation = manifest.resources.isolation;
    const targetService = this.directionRegistry.resolveTargetService(manifest.direction, 'main');
    let adapter: LifecycleAdapter;

    if (isolation === 'worker') {
      adapter = new WorkerIsolatedAdapter({
        entryPath,
        memoryMb: manifest.resources.memoryMb,
        requestTimeoutMs: this.isolatedRequestTimeoutMs,
        ...(this.onCrash !== undefined ? { onCrash: this.onCrash } : {}),
      });
    } else if (isolation === 'process') {
      adapter = new ProcessIsolatedAdapter({
        entryPath,
        requestTimeoutMs: this.isolatedRequestTimeoutMs,
        ...(this.onCrash !== undefined ? { onCrash: this.onCrash } : {}),
      });
    } else {
      this.importNonce += 1;
      const moduleUrl = `${pathToFileURL(entryPath).href}?v=${Date.now()}-${this.importNonce}`;
      const imported = (await import(moduleUrl)) as Record<string, unknown>;
      const instance = extractAdapterInstance(imported, manifest, options.config);
      adapter = wrapSharedAdapterWithContractCheck(instance, manifest);
    }

    return {
      moduleId: manifest.id,
      directory: absDir,
      entryPath,
      manifest,
      targetService,
      adapter,
    };
  }
}
