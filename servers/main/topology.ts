import type { DirectionRegistry } from '../../core/direction-registry/direction-registry.js';
import type { ModuleRegistry } from '../../core/registry/module-registry.js';
import type { RegisteredModule } from '../../core/types.js';

export type ModuleService = 'main' | 'hub' | 'builder' | 'runtime';

export interface ModuleAvailability {
  reachable: boolean;
  targetService: ModuleService;
  latencyMs: number;
  lastCheckedAt: string;
  errorCode: string | null;
}

export interface DiagnosticsTopologyModule {
  id: string;
  name: string;
  version: string;
  apiVersion: string;
  direction?: string;
  lifecycleStatus: RegisteredModule['status'];
  availability: ModuleAvailability;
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

export type ServiceAvailabilityDetail = Omit<ModuleAvailability, 'targetService'>;

export interface ModuleAvailabilityByService {
  readonly main: ServiceAvailabilityDetail;
  readonly hub?: ServiceAvailabilityDetail;
  readonly builder: ServiceAvailabilityDetail;
  readonly runtime: ServiceAvailabilityDetail;
}

function buildLinks(modules: readonly RegisteredModule[]): DiagnosticsTopologyLink[] {
  const links: DiagnosticsTopologyLink[] = [];
  const seen = new Set<string>();
  const pushUnique = (link: DiagnosticsTopologyLink): void => {
    const key = `${link.kind}:${link.fromModuleId}->${link.toModuleId}:${link.contractName ?? link.eventName ?? ''}`;
    if (seen.has(key)) return;
    seen.add(key);
    links.push(link);
  };

  for (const consumer of modules) {
    for (const contract of consumer.manifest.consumes ?? []) {
      for (const provider of modules) {
        if (provider.manifest.provides.some(reference => reference.name === contract.name || reference.address?.split('@')[0] === contract.name)) {
          pushUnique({
            kind: 'sync',
            fromModuleId: consumer.manifest.id,
            toModuleId: provider.manifest.id,
            contractName: contract.name,
          });
        }
      }
    }

    for (const req of consumer.manifest.requires ?? []) {
      for (const provider of modules) {
        const matches = provider.manifest.provides.some((reference) => {
          const addr = reference.address ?? (reference.name && reference.version ? `${reference.name}@${reference.version.split('.')[0]}` : undefined);
          return addr === req.address;
        });
        if (matches) {
          pushUnique({
            kind: 'sync',
            fromModuleId: consumer.manifest.id,
            toModuleId: provider.manifest.id,
            contractName: req.address,
          });
        }
      }
    }

    for (const dep of consumer.manifest.dependencies ?? []) {
      if (modules.some(m => m.manifest.id === dep.id)) {
        pushUnique({
          kind: 'dependency',
          fromModuleId: consumer.manifest.id,
          toModuleId: dep.id,
          contractName: `${dep.id}@${dep.version}`,
        });
      }
    }
  }

  for (const publisher of modules) {
    for (const event of publisher.manifest.publishes ?? []) {
      for (const subscriber of modules) {
        if ((subscriber.manifest.subscribes ?? []).some(reference => reference.name === event.name)) {
          pushUnique({
            kind: 'event',
            fromModuleId: publisher.manifest.id,
            toModuleId: subscriber.manifest.id,
            eventName: event.name,
          });
        }
      }
    }
  }

  return links;
}

export function buildDiagnosticsTopology(
  registry: ModuleRegistry,
  availabilityByService: ModuleAvailabilityByService,
  moduleServiceMap: Readonly<Record<string, ModuleService>> = {},
  generatedAt = new Date().toISOString(),
  directionRegistry?: DirectionRegistry,
): DiagnosticsTopology {
  const registeredModules = registry.list();
  const modules = registeredModules.map(({ manifest, status }): DiagnosticsTopologyModule => {
    const configuredService = moduleServiceMap[manifest.id];
    const mappedByDirection = manifest.direction && directionRegistry
      ? directionRegistry.getTargetService(manifest.direction)
      : undefined;
    const candidate = configuredService ?? mappedByDirection ?? 'main';
    const targetService: ModuleService =
      candidate === 'builder' || candidate === 'runtime' || candidate === 'main' || candidate === 'hub'
        ? candidate
        : 'main';
    const avail = availabilityByService[targetService] ?? availabilityByService.main;

    return {
      id: manifest.id,
      name: manifest.name,
      version: manifest.version,
      apiVersion: manifest.apiVersion,
      ...(manifest.direction !== undefined ? { direction: manifest.direction } : {}),
      lifecycleStatus: status,
      availability: {
        ...avail,
        targetService,
      },
      inputs: {
        dependencies: (manifest.dependencies ?? []).map(dependency => dependency.id),
        consumes: (manifest.consumes ?? []).map(contract => contract.name),
        subscribes: (manifest.subscribes ?? []).map(event => event.name),
      },
      outputs: {
        provides: manifest.provides.map(contract => contract.name ?? contract.address ?? 'unknown'),
        publishes: (manifest.publishes ?? []).map(event => event.name),
      },
    };
  });

  return { generatedAt, modules, links: buildLinks(registeredModules) };
}
