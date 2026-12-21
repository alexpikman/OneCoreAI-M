import type { ModuleManifest, ModuleStatus, ProvidedCapabilityRef, RegisteredModule } from '../types.js';
import { OneCoreError } from '../errors.js';

function matchesProvidedName(entry: ProvidedCapabilityRef, name: string): boolean {
  if (entry.name === name) return true;
  if (entry.address !== undefined) {
    const base = entry.address.split('@')[0];
    if (base === name) return true;
  }
  return false;
}

export class ModuleRegistry {
  private readonly modules = new Map<string, RegisteredModule>();

  register(manifest: ModuleManifest): RegisteredModule {
    if (this.modules.has(manifest.id)) {
      throw new OneCoreError(`Module already registered: ${manifest.id}`, 'MODULE_ALREADY_REGISTERED');
    }
    const now = new Date().toISOString();
    const record: RegisteredModule = { manifest, status: 'registered', registeredAt: now, updatedAt: now };
    this.modules.set(manifest.id, record);
    return record;
  }

  unregister(id: string): boolean {
    return this.modules.delete(id);
  }

  get(id: string): RegisteredModule | undefined {
    return this.modules.get(id);
  }

  list(): RegisteredModule[] {
    return [...this.modules.values()];
  }

  updateStatus(id: string, status: ModuleStatus): RegisteredModule {
    const current = this.modules.get(id);
    if (!current) throw new OneCoreError(`Unknown module: ${id}`, 'MODULE_NOT_FOUND');
    const updated = { ...current, status, updatedAt: new Date().toISOString() };
    this.modules.set(id, updated);
    return updated;
  }

  findProviders(name: string): RegisteredModule[] {
    return this.list().filter((m) => m.manifest.provides.some((contract) => matchesProvidedName(contract, name)));
  }

  findConsumers(name: string): RegisteredModule[] {
    return this.list().filter((m) => (m.manifest.consumes ?? []).some((contract) => contract.name === name));
  }
}
