import { ContractValidationError } from './errors.js';
import { parseSemVer } from './semver.js';
import type {
  ContractError,
  EventEnvelope,
  JsonObject,
  JsonValue,
  SyncApiRequest,
  SyncApiResponse,
} from './types.js';

type UnknownRecord = Record<string, unknown>;

function isRecord(value: unknown): value is UnknownRecord {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isNonBlankString(value: unknown): value is string {
  return typeof value === 'string' && value.trim().length > 0;
}

function hasOnlyKeys(
  value: UnknownRecord,
  allowed: readonly string[],
  path: string,
  issues: string[],
): void {
  for (const key of Object.keys(value)) {
    if (!allowed.includes(key)) issues.push(`${path}.${key} is not allowed`);
  }
}

function requireString(
  value: UnknownRecord,
  key: string,
  path: string,
  issues: string[],
): void {
  if (!isNonBlankString(value[key])) issues.push(`${path}.${key} must be a non-empty, non-whitespace string`);
}

function isJsonValue(value: unknown, seen = new Set<object>()): value is JsonValue {
  if (value === null || typeof value === 'string' || typeof value === 'boolean') return true;
  if (typeof value === 'number') return Number.isFinite(value);
  if (typeof value !== 'object') return false;
  if (seen.has(value)) return false;
  seen.add(value);
  if (Array.isArray(value)) {
    const valid = value.every((item) => isJsonValue(item, seen));
    seen.delete(value);
    return valid;
  }
  const prototype = Object.getPrototypeOf(value);
  if (prototype !== Object.prototype && prototype !== null) {
    seen.delete(value);
    return false;
  }
  const valid = Object.values(value).every((item) => isJsonValue(item, seen));
  seen.delete(value);
  return valid;
}

function isJsonObject(value: unknown): value is JsonObject {
  return isRecord(value) && isJsonValue(value);
}

function validateVersion(
  value: unknown,
  path: string,
  issues: string[],
): void {
  if (!isNonBlankString(value)) {
    issues.push(`${path} must be a non-empty SemVer string`);
    return;
  }
  try {
    parseSemVer(value);
  } catch (error) {
    issues.push(`${path} is invalid: ${error instanceof Error ? error.message : 'invalid SemVer'}`);
  }
}

function validateOptionalJsonObject(
  record: UnknownRecord,
  key: string,
  path: string,
  issues: string[],
): void {
  if (key in record && !isJsonObject(record[key])) {
    issues.push(`${path}.${key} must be a JSON object`);
  }
}

function validateContractErrorValue(value: unknown, path: string, issues: string[]): void {
  if (!isRecord(value)) {
    issues.push(`${path} must be an object`);
    return;
  }
  hasOnlyKeys(value, ['code', 'message', 'retryable', 'details', 'causeCode', 'target'], path, issues);
  requireString(value, 'code', path, issues);
  requireString(value, 'message', path, issues);
  if (typeof value.retryable !== 'boolean') issues.push(`${path}.retryable must be a boolean`);
  if ('details' in value && !isJsonValue(value.details)) issues.push(`${path}.details must be a JSON value`);
  for (const key of ['causeCode', 'target']) {
    if (key in value && !isNonBlankString(value[key])) {
      issues.push(`${path}.${key} must be a non-empty, non-whitespace string`);
    }
  }
}

export function isValidIsoTimestamp(value: string): boolean {
  const match = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2}):(\d{2})(?:\.(\d{1,9}))?(Z|([+-])(\d{2}):(\d{2}))$/.exec(value);
  if (match === null) return false;

  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const hour = Number(match[4]);
  const minute = Number(match[5]);
  const second = Number(match[6]);
  const offsetHour = match[10] === undefined ? 0 : Number(match[10]);
  const offsetMinute = match[11] === undefined ? 0 : Number(match[11]);
  const leapYear = year % 4 === 0 && (year % 100 !== 0 || year % 400 === 0);
  const daysInMonth = [31, leapYear ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31][month - 1];

  return month >= 1 && month <= 12
    && daysInMonth !== undefined
    && day >= 1 && day <= daysInMonth
    && hour <= 23
    && minute <= 59
    && second <= 59
    && offsetHour <= 23
    && offsetMinute <= 59;
}

export function assertSyncApiRequest(value: unknown): asserts value is SyncApiRequest {
  const issues: string[] = [];
  if (!isRecord(value)) throw new ContractValidationError(['request must be an object']);
  hasOnlyKeys(value, ['requestId', 'contractName', 'apiVersion', 'action', 'payload', 'timeoutMs', 'callerId', 'meta', 'trace'], 'request', issues);
  for (const key of ['requestId', 'contractName', 'action']) requireString(value, key, 'request', issues);
  validateVersion(value.apiVersion, 'request.apiVersion', issues);
  if (!('payload' in value)) issues.push('request.payload is required');
  if ('timeoutMs' in value && (!Number.isInteger(value.timeoutMs) || (value.timeoutMs as number) <= 0)) {
    issues.push('request.timeoutMs must be a positive integer');
  }
  if ('callerId' in value && !isNonBlankString(value.callerId)) {
    issues.push('request.callerId must be a non-empty, non-whitespace string');
  }
  validateOptionalJsonObject(value, 'meta', 'request', issues);
  validateOptionalJsonObject(value, 'trace', 'request', issues);
  if (issues.length > 0) throw new ContractValidationError(issues);
}

export function assertSyncApiResponse(value: unknown): asserts value is SyncApiResponse {
  const issues: string[] = [];
  if (!isRecord(value)) throw new ContractValidationError(['response must be an object']);
  requireString(value, 'requestId', 'response', issues);
  if (value.ok === true) {
    hasOnlyKeys(value, ['requestId', 'ok', 'data', 'meta'], 'response', issues);
    if (!('data' in value)) issues.push('response.data is required when ok is true');
    validateOptionalJsonObject(value, 'meta', 'response', issues);
  } else if (value.ok === false) {
    hasOnlyKeys(value, ['requestId', 'ok', 'error'], 'response', issues);
    validateContractErrorValue(value.error, 'response.error', issues);
  } else {
    issues.push('response.ok must be true or false');
  }
  if (issues.length > 0) throw new ContractValidationError(issues);
}

export function assertEventEnvelope(value: unknown): asserts value is EventEnvelope {
  const issues: string[] = [];
  if (!isRecord(value)) throw new ContractValidationError(['event must be an object']);
  hasOnlyKeys(value, ['eventId', 'eventName', 'contractVersion', 'timestamp', 'sourceModuleId', 'payload', 'correlationId', 'causationId'], 'event', issues);
  for (const key of ['eventId', 'eventName', 'sourceModuleId']) requireString(value, key, 'event', issues);
  validateVersion(value.contractVersion, 'event.contractVersion', issues);
  if (!isNonBlankString(value.timestamp) || !isValidIsoTimestamp(value.timestamp)) {
    issues.push('event.timestamp must be a valid ISO-8601 timestamp with timezone');
  }
  if (!('payload' in value)) issues.push('event.payload is required');
  for (const key of ['correlationId', 'causationId']) {
    if (key in value && !isNonBlankString(value[key])) {
      issues.push(`event.${key} must be a non-empty, non-whitespace string`);
    }
  }
  if (issues.length > 0) throw new ContractValidationError(issues);
}

export function assertContractError(value: unknown): asserts value is ContractError {
  const issues: string[] = [];
  validateContractErrorValue(value, 'error', issues);
  if (issues.length > 0) throw new ContractValidationError(issues);
}
