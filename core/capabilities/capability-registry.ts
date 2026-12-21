import { OneCoreError } from '../errors.js';
import type { ModuleManifest } from '../types.js';

export type CapabilityStatus = 'active' | 'degraded' | 'unavailable';

export interface CapabilityEntry {
  readonly address: string;
  readonly contract: string;
  readonly providerModule: string;
  readonly status: CapabilityStatus;
  readonly updatedAt: string;
  readonly reason?: string;
}

export interface CapabilityRegistrationInput {
  address: string;
  contract: string;
  providerModule: string;
  status?: CapabilityStatus;
  reason?: string;
}

export interface CapabilityFilter {
  status?: CapabilityStatus;
  providerModule?: string;
  contract?: string;
  prefix?: string;
}

const CAPABILITY_ADDRESS_PATTERN = /^[a-z][a-z0-9]*(?:[.-][a-z0-9]+)*@(?:0|[1-9]\d*)$/;

export function isValidCapabilityAddress(address: string): boolean {
  return CAPABILITY_ADDRESS_PATTERN.test(address);
}

export function formatCapabilityAddress(name: string, version: string | number): string {
  const major = typeof version === 'number'
    ? String(version)
    : (/^(0|[1-9]\d*)/.exec(version)?.[1] ?? '');
  const address = `${name}@${major}`;
  if (!isValidCapabilityAddress(address)) {
    throw new OneCoreError(`Invalid capability address: ${address}`, 'CAPABILITY_ADDRESS_INVALID');
  }
  return address;
}

export class CapabilityUnavailableError extends OneCoreError {
  readonly address: string;
  readonly status: CapabilityStatus | 'missing';

  constructor(address: string, status: CapabilityStatus | 'missing', reason?: string) {
    const suffix = reason !== undefined && reason.length > 0 ? `: ${reason}` : '';
    super(`Capability unavailable (${status}): ${address}${suffix}`, 'CAPABILITY_UNAVAILABLE');
    this.address = address;
    this.status = status;
  }
}

export class CapabilityRegistry {
  private readonly entries = new Map<string, CapabilityEntry>();

  register(input: CapabilityRegistrationInput): CapabilityEntry {
    if (!isValidCapabilityAddress(input.address)) {
      throw new OneCoreError(`Invalid capability address: ${input.address}`, 'CAPABILITY_ADDRESS_INVALID');
    }
    if (input.contract.trim().length === 0) {
      throw new OneCoreError('Capability contract must be a non-empty string', 'CAPABILITY_CONTRACT_INVALID');
    }
    if (input.providerModule.trim().length === 0) {
      throw new OneCoreError('Capability providerModule must be a non-empty string', 'CAPABILITY_PROVIDER_INVALID');
    }

    const entry: CapabilityEntry = {
      address: input.address,
      contract: input.contract,
      providerModule: input.providerModule,
      status: input.status ?? 'active',
      updatedAt: new Date().toISOString(),
      ...(input.reason !== undefined ? { reason: input.reason } : {}),
    };
    this.entries.set(entry.address, entry);
    return entry;
  }

  registerFromManifest(manifest: ModuleManifest, status: CapabilityStatus = 'active'): CapabilityEntry[] {
    const registered: CapabilityEntry[] = [];
    for (const contract of manifest.provides) {
      const address = formatCapabilityAddress(contract.name, contract.version);
      registered.push(this.register({
        address,
        contract: `contracts/${contract.name}@${contract.version}`,
        providerModule: manifest.id,
        status,
      }));
    }
    return registered;
  }

  get(address: string): CapabilityEntry | undefined {
    return this.entries.get(address);
  }

  resolve(address: string): CapabilityEntry {
    const entry = this.entries.get(address);
    if (entry === undefined) {
      throw new CapabilityUnavailableError(address, 'missing', 'no provider registered');
    }
    if (entry.status === 'unavailable') {
      throw new CapabilityUnavailableError(address, 'unavailable', entry.reason);
    }
    return entry;
  }

  list(filter: CapabilityFilter = {}): CapabilityEntry[] {
    return [...this.entries.values()].filter(entry => {
      if (filter.status !== undefined && entry.status !== filter.status) return false;
      if (filter.providerModule !== undefined && entry.providerModule !== filter.providerModule) return false;
      if (filter.contract !== undefined && entry.contract !== filter.contract) return false;
      if (filter.prefix !== undefined && !entry.address.startsWith(filter.prefix)) return false;
      return true;
    });
  }

  markStatus(address: string, status: CapabilityStatus, reason?: string): CapabilityEntry {
    const current = this.entries.get(address);
    if (current === undefined) {
      throw new CapabilityUnavailableError(address, 'missing', 'cannot update unregistered capability');
    }
    const updated: CapabilityEntry = {
      address: current.address,
      contract: current.contract,
      providerModule: current.providerModule,
      status,
      updatedAt: new Date().toISOString(),
      ...(reason !== undefined ? { reason } : {}),
    };
    this.entries.set(address, updated);
    return updated;
  }

  markUnavailable(address: string, reason?: string): CapabilityEntry {
    return this.markStatus(address, 'unavailable', reason);
  }

  markDegraded(address: string, reason?: string): CapabilityEntry {
    return this.markStatus(address, 'degraded', reason);
  }

  markActive(address: string): CapabilityEntry {
    return this.markStatus(address, 'active');
  }

  markModuleStatus(moduleId: string, status: CapabilityStatus, reason?: string): CapabilityEntry[] {
    const updated: CapabilityEntry[] = [];
    for (const entry of this.entries.values()) {
      if (entry.providerModule === moduleId) {
        updated.push(this.markStatus(entry.address, status, reason));
      }
    }
    return updated;
  }

  markModuleUnavailable(moduleId: string, reason?: string): CapabilityEntry[] {
    return this.markModuleStatus(moduleId, 'unavailable', reason);
  }

  markModuleDegraded(moduleId: string, reason?: string): CapabilityEntry[] {
    return this.markModuleStatus(moduleId, 'degraded', reason);
  }

  markModuleActive(moduleId: string): CapabilityEntry[] {
    return this.markModuleStatus(moduleId, 'active');
  }
}
