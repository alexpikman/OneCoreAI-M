import test from 'node:test';
import assert from 'node:assert/strict';
import { createContractError, normalizeContractError, ContractValidationError } from '../../core/contracts/errors.js';
import { assertContractError } from '../../core/contracts/validate.js';

test('creates and validates a Contract Error with optional context', () => {
  const error = createContractError('TIMEOUT', 'Request timed out', {
    retryable: true,
    target: 'storage.files',
    details: { timeoutMs: 1000 },
  });
  assert.equal(error.retryable, true);
  assert.equal(error.target, 'storage.files');
  assert.doesNotThrow(() => assertContractError(error));
});

test('rejects blank codes and messages when creating errors', () => {
  assert.throws(() => createContractError(' ', 'message'), TypeError);
  assert.throws(() => createContractError('INTERNAL_ERROR', '  '), TypeError);
});

test('normalizes Error without losing cause code or supplied context', () => {
  const source = Object.assign(new Error('database unavailable'), { code: 'DB_OFFLINE' });
  const normalized = normalizeContractError(source, { target: 'storage', details: { requestId: 'req-1' } });
  assert.equal(normalized.code, 'INTERNAL_ERROR');
  assert.equal(normalized.message, 'database unavailable');
  assert.equal(normalized.causeCode, 'DB_OFFLINE');
  assert.equal(normalized.target, 'storage');
  assert.deepEqual(normalized.details, { requestId: 'req-1', sourceErrorName: 'Error' });
});

test('preserves recognized contract codes and nested cause context', () => {
  const cause = Object.assign(new Error('invalid input'), { code: 'VALIDATION_ERROR' });
  const source = new Error('request rejected', { cause });
  const normalized = normalizeContractError(source, { details: ['caller-context'] });
  assert.equal(normalized.code, 'VALIDATION_ERROR');
  assert.deepEqual(normalized.details, {
    context: ['caller-context'],
    sourceErrorName: 'Error',
    sourceCause: { name: 'Error', message: 'invalid input', code: 'VALIDATION_ERROR' },
  });
});

test('normalizes validation exceptions with their issue list', () => {
  const normalized = normalizeContractError(new ContractValidationError(['requestId is required']));
  assert.equal(normalized.code, 'VALIDATION_ERROR');
  assert.deepEqual(normalized.details, {
    sourceErrorName: 'ContractValidationError',
    validationIssues: ['requestId is required'],
  });
});

test('normalizes unknown thrown values instead of swallowing them', () => {
  const normalized = normalizeContractError('unexpected failure');
  assert.equal(normalized.message, 'unexpected failure');
  assert.deepEqual(normalized.details, { sourceValue: 'unexpected failure' });
});

test('preserves message and code from a plain thrown object', () => {
  const normalized = normalizeContractError({ name: 'StorageFault', message: 'disk unavailable', code: 'DISK_OFFLINE' });
  assert.equal(normalized.message, 'disk unavailable');
  assert.equal(normalized.causeCode, 'DISK_OFFLINE');
  assert.deepEqual(normalized.details, { sourceValue: { name: 'StorageFault', message: 'disk unavailable', code: 'DISK_OFFLINE' } });
});

test('preserves an existing Contract Error', () => {
  const source = createContractError('FORBIDDEN', 'Access denied', { target: 'module-x' });
  const normalized = normalizeContractError(source);
  assert.deepEqual(normalized, source);
});
