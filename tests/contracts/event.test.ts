import test from 'node:test';
import assert from 'node:assert/strict';
import { assertEventEnvelope, isValidIsoTimestamp } from '../../core/contracts/validate.js';
import { ContractValidationError } from '../../core/contracts/errors.js';

const event: unknown = {
  eventId: 'evt-1',
  eventName: 'storage.file.created',
  contractVersion: '1.0.0',
  timestamp: '2026-12-13T14:30:00.123Z',
  sourceModuleId: 'storage',
  payload: { fileId: 'file-1' },
  correlationId: 'corr-1',
};

test('accepts a valid event envelope', () => {
  assert.doesNotThrow(() => assertEventEnvelope(event));
});

test('rejects blank event identifiers and malformed timestamps', () => {
  const invalid = { ...(event as Record<string, unknown>), sourceModuleId: '   ', timestamp: '2026-02-30T14:30:00Z' };
  assert.throws(() => assertEventEnvelope(invalid), ContractValidationError);
});

test('validates ISO timestamps strictly, including calendar dates and timezone', () => {
  assert.equal(isValidIsoTimestamp('2024-02-29T23:59:59.123456789+02:30'), true);
  assert.equal(isValidIsoTimestamp('2023-02-29T23:59:59Z'), false);
  assert.equal(isValidIsoTimestamp('2026-12-13 14:30:00Z'), false);
  assert.equal(isValidIsoTimestamp('2026-12-13T14:30:00'), false);
  assert.equal(isValidIsoTimestamp('2026-12-13T25:30:00Z'), false);
});
