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

class SyncApiTimeoutError extends Error {
  readonly code = 'TIMEOUT';

  constructor(timeoutMs: number) {
    super(`Sync API handler timed out after ${timeoutMs}ms`);
    this.name = 'SyncApiTimeoutError';
  }
}

export class SyncApi {
  private readonly handlers = new Map<string, Map<string, SyncApiRegistration>>();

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
          `Unknown Sync API action: ${validRequest.contractName}#${validRequest.action}`,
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

    try {
      const invocation = Promise.resolve().then(() =>
        registration.handle(validRequest.payload, context),
      );
      const data = validRequest.timeoutMs === undefined
        ? await invocation
        : await this.runWithTimeout(invocation, validRequest.timeoutMs);

      const response: SyncApiResponse = {
        requestId: validRequest.requestId,
        ok: true,
        data,
      };
      assertSyncApiResponse(response);
      return response;
    } catch (error) {
      const normalized = normalizeContractError(error, {
        target: `${validRequest.contractName}#${validRequest.action}`,
        details: {
          requestId: validRequest.requestId,
          contractName: validRequest.contractName,
          action: validRequest.action,
        },
      });
      return this.failure(validRequest.requestId, normalized);
    }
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

  private async runWithTimeout<T>(operation: Promise<T>, timeoutMs: number): Promise<T> {
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      return await Promise.race([
        operation,
        new Promise<T>((_resolve, reject) => {
          timer = setTimeout(() => reject(new SyncApiTimeoutError(timeoutMs)), timeoutMs);
        }),
      ]);
    } finally {
      if (timer !== undefined) clearTimeout(timer);
    }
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
