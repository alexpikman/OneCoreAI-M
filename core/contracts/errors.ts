import type { ContractError, ContractErrorCode, JsonValue } from './types.js';

export interface ContractErrorContext {
  target?: string;
  details?: JsonValue;
}

export interface CreateContractErrorOptions extends ContractErrorContext {
  retryable?: boolean;
  causeCode?: string;
}

export class ContractValidationError extends Error {
  readonly code = 'VALIDATION_ERROR';
  readonly issues: readonly string[];

  constructor(issues: readonly string[]) {
    super(`Contract validation failed: ${issues.join('; ')}`);
    this.name = 'ContractValidationError';
    this.issues = [...issues];
  }
}

const STANDARD_ERROR_CODES = new Set([
  'VALIDATION_ERROR',
  'UNSUPPORTED_VERSION',
  'TIMEOUT',
  'NOT_FOUND',
  'FORBIDDEN',
  'INTERNAL_ERROR',
]);

export function createContractError(
  code: ContractErrorCode,
  message: string,
  options: CreateContractErrorOptions = {},
): ContractError {
  if (code.trim().length === 0) throw new TypeError('Contract error code must not be blank');
  if (message.trim().length === 0) throw new TypeError('Contract error message must not be blank');
  if (options.causeCode !== undefined && options.causeCode.trim().length === 0) {
    throw new TypeError('Contract error causeCode must not be blank');
  }
  if (options.target !== undefined && options.target.trim().length === 0) {
    throw new TypeError('Contract error target must not be blank');
  }

  const result: ContractError = {
    code,
    message,
    retryable: options.retryable ?? false,
  };

  if (options.details !== undefined) result.details = options.details;
  if (options.causeCode !== undefined) result.causeCode = options.causeCode;
  if (options.target !== undefined) result.target = options.target;
  return result;
}

function readErrorCode(value: unknown, depth = 0): string | undefined {
  if (typeof value !== 'object' || value === null || depth > 8) return undefined;
  if ('code' in value) {
    const code = value.code;
    if (typeof code === 'string' && code.trim().length > 0) return code;
  }
  if ('cause' in value) return readErrorCode(value.cause, depth + 1);
  return undefined;
}

function readOwnErrorCode(value: unknown): string | undefined {
  if (typeof value !== 'object' || value === null || !('code' in value)) return undefined;
  const code = value.code;
  return typeof code === 'string' && code.trim().length > 0 ? code : undefined;
}

function readErrorMessage(value: unknown): string | undefined {
  if (value instanceof Error && value.message.trim().length > 0) return value.message;
  if (typeof value === 'string' && value.trim().length > 0) return value;
  if (typeof value === 'object' && value !== null && 'message' in value) {
    const message = value.message;
    if (typeof message === 'string' && message.trim().length > 0) return message;
  }
  return undefined;
}

function describeCause(value: unknown, depth = 0): JsonValue | undefined {
  if (!(value instanceof Error) || depth >= 5) return undefined;
  const cause: { [key: string]: JsonValue } = {
    name: value.name,
    message: value.message,
  };
  const code = readOwnErrorCode(value);
  if (code !== undefined) cause.code = code;
  const nested = describeCause(value.cause, depth + 1);
  if (nested !== undefined) cause.cause = nested;
  return cause;
}

export function normalizeContractError(
  error: unknown,
  context: ContractErrorContext = {},
): ContractError {
  if (isContractError(error)) {
    const normalized: ContractError = {
      code: error.code,
      message: error.message,
      retryable: error.retryable,
    };
    if (error.details !== undefined || context.details !== undefined) {
      normalized.details = mergeDetails(error.details, context.details);
    }
    const causeCode = error.causeCode;
    if (causeCode !== undefined) normalized.causeCode = causeCode;
    const target = context.target ?? error.target;
    if (target !== undefined) normalized.target = target;
    return normalized;
  }

  const causeCode = readErrorCode(error);
  const knownCode = causeCode !== undefined && STANDARD_ERROR_CODES.has(causeCode)
    ? causeCode as ContractErrorCode
    : 'INTERNAL_ERROR';
  const details: { [key: string]: JsonValue } = isJsonObject(context.details)
    ? { ...context.details }
    : context.details === undefined
      ? {}
      : { context: context.details };

  if (error instanceof Error) {
    details.sourceErrorName = error.name;
    const cause = describeCause(error.cause);
    if (cause !== undefined) details.sourceCause = cause;
    if (error instanceof ContractValidationError) {
      details.validationIssues = [...error.issues];
    }
  } else {
    details.sourceValue = describeUnknown(error);
  }

  return createContractError(
    knownCode,
    readErrorMessage(error) ?? 'An unknown error occurred',
    {
      retryable: false,
      details,
      ...(causeCode !== undefined && knownCode === 'INTERNAL_ERROR' ? { causeCode } : {}),
      ...(context.target !== undefined ? { target: context.target } : {}),
    },
  );
}

function isContractError(value: unknown): value is ContractError {
  if (typeof value !== 'object' || value === null) return false;
  const candidate = value as Record<string, unknown>;
  return typeof candidate.code === 'string'
    && candidate.code.trim().length > 0
    && typeof candidate.message === 'string'
    && candidate.message.trim().length > 0
    && typeof candidate.retryable === 'boolean';
}

function isJsonObject(value: JsonValue | undefined): value is { [key: string]: JsonValue } {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function mergeDetails(
  original: JsonValue | undefined,
  additional: JsonValue | undefined,
): JsonValue {
  if (original === undefined) return additional as JsonValue;
  if (additional === undefined) return original;
  if (isJsonObject(original) && isJsonObject(additional)) {
    return { ...original, ...additional };
  }
  return { original, context: additional };
}

function describeUnknown(value: unknown): JsonValue {
  if (typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean' || value === null) {
    return value;
  }
  if (typeof value === 'undefined') return 'undefined';
  if (typeof value === 'object') {
    const record = value as Record<string, unknown>;
    const description: { [key: string]: JsonValue } = {};
    for (const key of ['name', 'message', 'code']) {
      if (typeof record[key] === 'string') description[key] = record[key];
    }
    if (Object.keys(description).length > 0) return description;
  }
  return Object.prototype.toString.call(value);
}
