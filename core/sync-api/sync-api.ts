import {
  createContractError,
  normalizeContractError,
} from '../contracts/errors.js';
import {
  checkContractCompatibility,
  parseSemVer,
} from '../contracts/semver.js';
import {
  assertSyncApiRequest,
  assertSyncApiResponse,
} from '../contracts/validate.js';
import type {
  ContractError,
  SyncApiFailure,
  SyncApiRequest,
  SyncApiResponse,
} from '../contracts/types.js';
import { CircuitBreaker, runWithBoundary } from '../isolation/error-boundary.js';
import type { CircuitBreakerOptions } from '../isolation/error-boundary.js';
import type { HealthAggregator } from '../observability/health-aggregator.js';
import { ANONYMOUS_PRINCIPAL } from '../policy/contract.js';
import type { PolicyGate } from '../policy/contract.js';
import type {
  SyncApiContext,
  SyncApiHandler,
  SyncApiRegistration,
} from './types.js';

export class SyncApiRegistrationError extends Error {
  readonly code = 'ALREADY_EXISTS';

  constructor(message: string) {
    super(message);
    this.name = 'SyncApiRegistrationError';
  }
}

export interface SyncApiOptions {
  policyGate?: PolicyGate;
  healthAggregator?: HealthAggregator;
  breakerOptions?: CircuitBreakerOptions;
}

export class SyncApi {
  private readonly handlers = new Map<string, Map<string, SyncApiRegistration>>();
  private readonly breakers = new Map<string, CircuitBreaker>();
  private readonly policyGate: PolicyGate | undefined;
  private readonly healthAggregator: HealthAggregator | undefined;
  private readonly breakerOptions: CircuitBreakerOptions | undefined;

  constructor(options: SyncApiOptions = {}) {
    this.policyGate = options.policyGate;
    this.healthAggregator = options.healthAggregator;
    this.breakerOptions = options.breakerOptions;
  }

  register<TPayload, TResult>(
    handler: SyncApiHandler<TPayload, TResult>,
  ): void {
    if (handler.contractName.trim().length === 0) {
      throw new TypeError('contractName must not be blank');
    }
    if (handler.action.trim().length === 0) {
      throw new TypeError('action must not be blank');
    }
    parseSemVer(handler.apiVersion);

    let actions = this.handlers.get(handler.contractName);
    if (actions === undefined) {
      actions = new Map<string, SyncApiRegistration>();
      this.handlers.set(handler.contractName, actions);
    }
    if (actions.has(handler.action)) {
      throw new SyncApiRegistrationError(
        `Sync API handler already registered: ${handler.contractName}#${handler.action}`,
      );
    }

    const registration: SyncApiRegistration = {
      contractName: handler.contractName,
      action: handler.action,
      apiVersion: handler.apiVersion,
      handle: handler.handle as (
        payload: unknown,
        context: SyncApiContext,
      ) => unknown | Promise<unknown>,
    };
    actions.set(handler.action, registration);
    if (this.breakerOptions !== undefined) {
      this.breakers.set(
        `${handler.contractName}#${handler.action}`,
        new CircuitBreaker(this.breakerOptions),
      );
    }
  }

  async execute(request: unknown): Promise<SyncApiResponse> {
    const requestId = extractRequestId(request);

    try {
      assertSyncApiRequest(request);
    } catch (error) {
      return this.failure(
        requestId,
        normalizeContractError(error, {
          target: 'sync-api',
          details: { requestId },
        }),
      );
    }

    const validRequest: SyncApiRequest = request;
    const target = `${validRequest.contractName}#${validRequest.action}`;

    if (this.policyGate !== undefined) {
      const correlationId = typeof validRequest.trace?.correlationId === 'string'
        ? validRequest.trace.correlationId
        : undefined;
      const principal = typeof validRequest.callerId === 'string' && validRequest.callerId.trim().length > 0
        ? { id: validRequest.callerId.trim(), kind: 'caller', authenticated: false }
        : ANONYMOUS_PRINCIPAL;
      const decision = await this.policyGate.check({
        principal,
        action: validRequest.action,
        resource: validRequest.contractName,
        ...(correlationId !== undefined ? { correlationId } : {}),
      });
      if (!decision.allowed) {
        return this.failure(
          validRequest.requestId,
          createContractError('FORBIDDEN', decision.reason, {
            retryable: false,
            target,
            details: { requestId: validRequest.requestId },
          }),
        );
      }
    }

    const actions = this.handlers.get(validRequest.contractName);
    if (actions === undefined) {
      return this.failure(
        validRequest.requestId,
        createContractError(
          'NOT_FOUND',
          `Unknown Sync API contract: ${validRequest.contractName}`,
          {
            target: validRequest.contractName,
            details: { requestId: validRequest.requestId },
          },
        ),
      );
    }

    const registration = actions.get(validRequest.action);
    if (registration === undefined) {
      return this.failure(
        validRequest.requestId,
        createContractError(
          'NOT_FOUND',
          `Unknown Sync API action: ${target}`,
          {
            target: validRequest.contractName,
            details: {
              requestId: validRequest.requestId,
              contractName: validRequest.contractName,
              action: validRequest.action,
            },
          },
        ),
      );
    }

    const compatibility = checkContractCompatibility(
      validRequest.apiVersion,
      registration.apiVersion,
    );
    if (!compatibility.compatible) {
      return this.failure(
        validRequest.requestId,
        createContractError(compatibility.code, compatibility.message, {
          target: validRequest.contractName,
          details: {
            requestId: validRequest.requestId,
            requiredVersion: compatibility.requiredVersion,
            providedVersion: compatibility.providedVersion,
            action: validRequest.action,
          },
        }),
      );
    }

    const context: SyncApiContext = {
      requestId: validRequest.requestId,
      contractName: validRequest.contractName,
      action: validRequest.action,
      apiVersion: validRequest.apiVersion,
      ...(validRequest.callerId !== undefined ? { callerId: validRequest.callerId } : {}),
      ...(validRequest.meta !== undefined ? { meta: validRequest.meta } : {}),
      ...(validRequest.trace !== undefined ? { trace: validRequest.trace } : {}),
    };

    const breaker = this.breakers.get(target);
    const result = await runWithBoundary(
      () => registration.handle(validRequest.payload, context),
      {
        target,
        ...(validRequest.timeoutMs !== undefined ? { timeoutMs: validRequest.timeoutMs } : {}),
        ...(breaker !== undefined ? { breaker } : {}),
      },
    );

    const correlationId = typeof validRequest.trace?.correlationId === 'string'
      ? validRequest.trace.correlationId
      : undefined;
    this.healthAggregator?.recordCall(
      validRequest.contractName,
      result.latencyMs,
      result.ok,
      target,
      correlationId,
    );

    if (result.ok) {
      const response: SyncApiResponse = {
        requestId: validRequest.requestId,
        ok: true,
        data: result.value,
      };
      assertSyncApiResponse(response);
      return response;
    }

    const normalized = normalizeContractError(result.error, {
      target,
      details: {
        requestId: validRequest.requestId,
        contractName: validRequest.contractName,
        action: validRequest.action,
        ...(result.error.code === 'TIMEOUT' ? { sourceErrorName: 'SyncApiTimeoutError' } : {}),
      },
    });
    return this.failure(validRequest.requestId, normalized);
  }

  private failure(requestId: string, error: ContractError): SyncApiFailure {
    const response: SyncApiFailure = {
      requestId,
      ok: false,
      error,
    };
    assertSyncApiResponse(response);
    return response;
  }
}

function extractRequestId(value: unknown): string {
  if (typeof value !== 'object' || value === null || !('requestId' in value)) {
    return 'unknown';
  }
  const requestId = value.requestId;
  return typeof requestId === 'string' && requestId.trim().length > 0
    ? requestId
    : 'unknown';
}
