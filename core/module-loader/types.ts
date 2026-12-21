import type { DirectionRegistry } from '../direction-registry/direction-registry.js';
import type { TargetService } from '../direction-registry/types.js';
import type { LifecycleAdapter } from '../lifecycle/dependency-plan.js';
import type { ModuleAdapter, ModuleManifest, RegisteredModule } from '../types.js';

export const DEFAULT_HOST_API_VERSION = '1.0.0';

export type LoadedAdapter = ModuleAdapter | LifecycleAdapter;

export type PermissionCheckFn = (permission: string, manifest: ModuleManifest) => boolean;

export interface ModuleLoaderOptions {
  readonly hostApiVersion?: string;
  readonly directionRegistry?: DirectionRegistry;
  readonly permissionValidator?: PermissionCheckFn;
  readonly isolatedRequestTimeoutMs?: number;
  readonly onCrash?: (moduleId: string, error: string) => void;
}

export interface LoadedPluginModule {
  readonly moduleId: string;
  readonly directory: string;
  readonly entryPath: string;
  readonly manifest: ModuleManifest;
  readonly targetService: TargetService;
  readonly adapter: LoadedAdapter;
}

export interface ModuleScanFailure {
  readonly directory: string;
  readonly moduleId?: string;
  readonly error: string;
}

export interface ModuleScanSummary {
  readonly discovered: string[];
  readonly registered: RegisteredModule[];
  readonly skipped: string[];
  readonly removed: string[];
  readonly modified: string[];
  readonly failures: ModuleScanFailure[];
}
