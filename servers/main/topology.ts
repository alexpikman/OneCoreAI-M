import type { ModuleRegistry } from '../../core/registry/module-registry.js';
import type { RegisteredModule } from '../../core/types.js';

export type ModuleService = 'main' | 'builder' | 'runtime';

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
  kind: 'sync' | 'event';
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

export type ModuleAvailabilityByService = Readonly<Record<ModuleService, Omit<ModuleAvailability, 'targetService'>>>;

function buildLinks(modules: readonly RegisteredModule[]): DiagnosticsTopologyLink[] {
  const links: DiagnosticsTopologyLink[] = [];

  for (const consumer of modules) {
    for (const contract of consumer.manifest.consumes ?? []) {
      for (const provider of modules) {
        if (provider.manifest.provides.some(reference => reference.name === contract.name || reference.address?.split('@')[0] === contract.name)) {
          links.push({
            kind: 'sync',
            fromModuleId: consumer.manifest.id,
            toModuleId: provider.manifest.id,
            contractName: contract.name,
          });
        }
      }
    }
  }

  for (const publisher of modules) {
    for (const event of publisher.manifest.publishes ?? []) {
      for (const subscriber of modules) {
        if ((subscriber.manifest.subscribes ?? []).some(reference => reference.name === event.name)) {
          links.push({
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
): DiagnosticsTopology {
  const registeredModules = registry.list();
  const modules = registeredModules.map(({ manifest, status }): DiagnosticsTopologyModule => {
    const configuredService = moduleServiceMap[manifest.id];
    const targetService: ModuleService =
      configuredService === 'builder' || configuredService === 'runtime' || configuredService === 'main'
        ? configuredService
        : 'main';
    return {
      id: manifest.id,
      name: manifest.name,
      version: manifest.version,
      apiVersion: manifest.apiVersion,
      lifecycleStatus: status,
      availability: {
        ...availabilityByService[targetService],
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
