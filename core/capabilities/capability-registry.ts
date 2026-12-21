import { OneCoreError } from '../errors.js';
import { CircuitBreaker, runWithBoundary } from '../isolation/error-boundary.js';
import type { BoundaryResult } from '../isolation/error-boundary.js';
import { ANONYMOUS_PRINCIPAL } from '../policy/contract.js';
import type { PolicyGate, PolicyPrincipal } from '../policy/contract.js';
import type { ModuleManifest } from '../types.js';

export type CapabilityStatus = 'active' | 'degraded' | 'unavailable';

export interface CapabilityEntry {
  readonly address: string;
  readonly contract: string;
  readonly providerModule: string;
  readonly priority: number;
  readonly status: CapabilityStatus;
  readonly updatedAt: string;
  readonly reason?: string;
}

export interface CapabilityRegistrationInput {
  address: string;
  contract: string;
  providerModule: string;
  priority?: number;
  status?: CapabilityStatus;
  reason?: string;
}

export interface CapabilityFilter {
  status?: CapabilityStatus;
  providerModule?: string;
  contract?: string;
  prefix?: string;
}

export interface CapabilityInvocationContext {
  readonly address: string;
  readonly providerModule: string;
  readonly correlationId?: string;
  readonly signal: AbortSignal;
}

export type CapabilityHandler<TPayload = unknown, TResult = unknown> = (
  payload: TPayload,
  context: CapabilityInvocationContext,
) => Promise<TResult> | TResult;

export interface CapabilityInvokeOptions {
  timeoutMs?: number;
  correlationId?: string;
  principal?: PolicyPrincipal;
  policyGate?: PolicyGate;
  onOutcome?: (
    moduleId: string,
    latencyMs: number,
    ok: boolean,
    address: string,
    correlationId?: string,
  ) => void;
}

const CAPABILITY_ADDRESS_PATTERN = /^[a-z][a-z0-9]*(?:[.-][a-z0-9]+)*@(?:0|[1-9]\d*)$/;

const STATUS_RANK: Record<CapabilityStatus, number> = {
  active: 0,
  degraded: 1,
  unavailable: 2,
};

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

export function resolveProvidedAddress(contract: { name?: string; version?: string; address?: string }): string {
  if (contract.address !== undefined) {
    if (!isValidCapabilityAddress(contract.address)) {
      throw new OneCoreError(`Invalid capability address: ${contract.address}`, 'CAPABILITY_ADDRESS_INVALID');
    }
    return contract.address;
  }
  return formatCapabilityAddress(contract.name ?? '', contract.version ?? '');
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
  private readonly entries = new Map<string, Map<string, CapabilityEntry>>();
  private readonly handlers = new Map<string, Map<string, CapabilityHandler>>();
  private readonly breakers = new Map<string, CircuitBreaker>();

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
      priority: input.priority ?? 0,
      status: input.status ?? 'active',
      updatedAt: new Date().toISOString(),
      ...(input.reason !== undefined ? { reason: input.reason } : {}),
    };

    let providers = this.entries.get(entry.address);
    if (providers === undefined) {
      providers = new Map<string, CapabilityEntry>();
      this.entries.set(entry.address, providers);
    }
    providers.set(entry.providerModule, entry);
    return entry;
  }

  registerFromManifest(
    manifest: ModuleManifest,
    status: CapabilityStatus = 'active',
    priority = 0,
    reason?: string,
  ): CapabilityEntry[] {
    const registered: CapabilityEntry[] = [];
    for (const contract of manifest.provides) {
      const address = contract.address !== undefined
        ? contract.address
        : formatCapabilityAddress(contract.name ?? '', contract.version ?? '');
      const contractRef = contract.contract !== undefined
        ? contract.contract
        : `contracts/${contract.name}@${contract.version}`;
      registered.push(this.register({
        address,
        contract: contractRef,
        providerModule: manifest.id,
        priority,
        status,
        ...(reason !== undefined ? { reason } : {}),
      }));
    }
    return registered;
  }

  registerHandler<TPayload = unknown, TResult = unknown>(
    address: string,
    providerModule: string,
    handler: CapabilityHandler<TPayload, TResult>,
    options: { failureThreshold?: number; resetTimeoutMs?: number } = {},
  ): void {
    if (!isValidCapabilityAddress(address)) {
      throw new OneCoreError(`Invalid capability address: ${address}`, 'CAPABILITY_ADDRESS_INVALID');
    }
    let addressHandlers = this.handlers.get(address);
    if (addressHandlers === undefined) {
      addressHandlers = new Map<string, CapabilityHandler>();
      this.handlers.set(address, addressHandlers);
    }
    addressHandlers.set(providerModule, handler as CapabilityHandler);
    const breakerKey = `${address}::${providerModule}`;
    if (!this.breakers.has(breakerKey)) {
      this.breakers.set(breakerKey, new CircuitBreaker(options));
    }
  }

  hasHandler(address: string, providerModule: string): boolean {
    return this.handlers.get(address)?.has(providerModule) ?? false;
  }

  listProviders(address: string): CapabilityEntry[] {
    const providers = this.entries.get(address);
    if (providers === undefined) return [];
    return [...providers.values()].sort((a, b) => {
      const statusDiff = STATUS_RANK[a.status] - STATUS_RANK[b.status];
      if (statusDiff !== 0) return statusDiff;
      return b.priority - a.priority;
    });
  }

  get(address: string, providerModule?: string): CapabilityEntry | undefined {
    if (providerModule !== undefined) {
      return this.entries.get(address)?.get(providerModule);
    }
    return this.listProviders(address)[0];
  }

  resolve(address: string): CapabilityEntry {
    const providers = this.listProviders(address);
    if (providers.length === 0) {
      throw new CapabilityUnavailableError(address, 'missing', 'no provider registered');
    }
    const selectable = providers.find(entry => entry.status === 'active' || entry.status === 'degraded');
    if (selectable === undefined) {
      const primary = providers[0]!;
      throw new CapabilityUnavailableError(address, 'unavailable', primary.reason);
    }
    return selectable;
  }

  async invoke<TPayload = unknown, TResult = unknown>(
    address: string,
    payload: TPayload,
    options: CapabilityInvokeOptions = {},
  ): Promise<BoundaryResult<TResult>> {
    if (options.policyGate !== undefined) {
      const decision = await options.policyGate.check({
        principal: options.principal ?? ANONYMOUS_PRINCIPAL,
        action: 'capability.invoke',
        resource: address,
        ...(options.correlationId !== undefined ? { correlationId: options.correlationId } : {}),
      });
      if (!decision.allowed) {
        return {
          ok: false,
          latencyMs: 0,
          error: {
            code: 'FORBIDDEN',
            message: decision.reason,
            retryable: false,
            target: address,
          },
        };
      }
    }

    const candidates = this.listProviders(address).filter(
      entry => entry.status === 'active' || entry.status === 'degraded',
    );
    if (candidates.length === 0) {
      const primary = this.listProviders(address)[0];
      return {
        ok: false,
        latencyMs: 0,
        error: {
          code: 'CAPABILITY_UNAVAILABLE',
          message: primary?.reason ?? `No available provider for ${address}`,
          retryable: true,
          target: address,
        },
      };
    }

    let lastFailure: BoundaryResult<TResult> | undefined;
    for (const candidate of candidates) {
      const handler = this.handlers.get(address)?.get(candidate.providerModule);
      if (handler === undefined) {
        lastFailure = {
          ok: false,
          latencyMs: 0,
          error: {
            code: 'CAPABILITY_UNAVAILABLE',
            message: `No executable handler for ${address} on ${candidate.providerModule}`,
            retryable: true,
            target: address,
          },
        };
        continue;
      }

      const breakerKey = `${address}::${candidate.providerModule}`;
      let breaker = this.breakers.get(breakerKey);
      if (breaker === undefined) {
        breaker = new CircuitBreaker();
        this.breakers.set(breakerKey, breaker);
      }

      const result = await runWithBoundary<TResult>(
        signal => Promise.resolve(handler(payload, {
          address,
          providerModule: candidate.providerModule,
          ...(options.correlationId !== undefined ? { correlationId: options.correlationId } : {}),
          signal,
        }) as Promise<TResult> | TResult),
        {
          target: `${address}::${candidate.providerModule}`,
          ...(options.timeoutMs !== undefined ? { timeoutMs: options.timeoutMs } : {}),
          breaker,
        },
      );

      options.onOutcome?.(candidate.providerModule, result.latencyMs, result.ok, address, options.correlationId);

      if (result.ok) return result;
      lastFailure = result;
      if (result.error.code !== 'CAPABILITY_UNAVAILABLE' && result.error.code !== 'TIMEOUT') {
        return result;
      }
    }

    return lastFailure ?? {
      ok: false,
      latencyMs: 0,
      error: {
        code: 'CAPABILITY_UNAVAILABLE',
        message: `All providers failed for ${address}`,
        retryable: true,
        target: address,
      },
    };
  }

  list(filter: CapabilityFilter = {}): CapabilityEntry[] {
    const all: CapabilityEntry[] = [];
    for (const providers of this.entries.values()) {
      for (const entry of providers.values()) {
        if (filter.status !== undefined && entry.status !== filter.status) continue;
        if (filter.providerModule !== undefined && entry.providerModule !== filter.providerModule) continue;
        if (filter.contract !== undefined && entry.contract !== filter.contract) continue;
        if (filter.prefix !== undefined && !entry.address.startsWith(filter.prefix)) continue;
        all.push(entry);
      }
    }
    return all;
  }

  markStatus(address: string, status: CapabilityStatus, reason?: string, providerModule?: string): CapabilityEntry {
    const providers = this.entries.get(address);
    if (providers === undefined || providers.size === 0) {
      throw new CapabilityUnavailableError(address, 'missing', 'cannot update unregistered capability');
    }
    const target = providerModule !== undefined
      ? providers.get(providerModule)
      : this.listProviders(address)[0];
    if (target === undefined) {
      throw new CapabilityUnavailableError(address, 'missing', 'provider not registered for capability');
    }
    const updated: CapabilityEntry = {
      address: target.address,
      contract: target.contract,
      providerModule: target.providerModule,
      priority: target.priority,
      status,
      updatedAt: new Date().toISOString(),
      ...(reason !== undefined ? { reason } : {}),
    };
    providers.set(target.providerModule, updated);
    return updated;
  }

  markUnavailable(address: string, reason?: string, providerModule?: string): CapabilityEntry {
    return this.markStatus(address, 'unavailable', reason, providerModule);
  }

  markDegraded(address: string, reason?: string, providerModule?: string): CapabilityEntry {
    return this.markStatus(address, 'degraded', reason, providerModule);
  }

  markActive(address: string, providerModule?: string): CapabilityEntry {
    return this.markStatus(address, 'active', undefined, providerModule);
  }

  markModuleStatus(moduleId: string, status: CapabilityStatus, reason?: string): CapabilityEntry[] {
    const updated: CapabilityEntry[] = [];
    for (const providers of this.entries.values()) {
      const entry = providers.get(moduleId);
      if (entry !== undefined) {
        updated.push(this.markStatus(entry.address, status, reason, moduleId));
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

  unregisterModule(providerModule: string): string[] {
    const removedAddresses: string[] = [];
    for (const [address, providers] of this.entries.entries()) {
      if (providers.delete(providerModule)) {
        removedAddresses.push(address);
        if (providers.size === 0) {
          this.entries.delete(address);
        }
      }
      const addressHandlers = this.handlers.get(address);
      if (addressHandlers !== undefined) {
        addressHandlers.delete(providerModule);
        if (addressHandlers.size === 0) {
          this.handlers.delete(address);
        }
      }
      this.breakers.delete(`${address}::${providerModule}`);
    }
    return removedAddresses;
  }
}
