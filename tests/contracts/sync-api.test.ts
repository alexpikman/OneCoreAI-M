import test from 'node:test';
import assert from 'node:assert/strict';
import { assertSyncApiRequest, assertSyncApiResponse } from '../../core/contracts/validate.js';
import { ContractValidationError } from '../../core/contracts/errors.js';

const request: unknown = {
  requestId: 'req-1',
  contractName: 'storage.files',
  apiVersion: '1.2.3',
  action: 'read',
  payload: { path: '/tmp/file.txt' },
  timeoutMs: 5000,
  callerId: 'module-a',
  meta: { source: 'test' },
  trace: { traceId: 'trace-1' },
};

test('accepts a valid Sync API request', () => {
  assert.doesNotThrow(() => assertSyncApiRequest(request));
});

test('rejects blank identifiers and invalid optional fields', () => {
  const invalid = { ...(request as Record<string, unknown>), requestId: '   ', callerId: ' ', timeoutMs: 0 };
  assert.throws(() => assertSyncApiRequest(invalid), ContractValidationError);
});

test('accepts successful and failed Sync API responses', () => {
  assert.doesNotThrow(() => assertSyncApiResponse({ requestId: 'req-1', ok: true, data: null }));
  assert.doesNotThrow(() => assertSyncApiResponse({
    requestId: 'req-1',
    ok: false,
    error: { code: 'NOT_FOUND', message: 'File not found', retryable: false, target: 'file-1' },
  }));
});

test('rejects malformed Sync API response branches', () => {
  assert.throws(() => assertSyncApiResponse({ requestId: 'req-1', ok: true }), ContractValidationError);
  assert.throws(() => assertSyncApiResponse({ requestId: 'req-1', ok: false, error: { code: ' ', message: '', retryable: 'no' } }), ContractValidationError);
  assert.throws(() => assertSyncApiResponse({ requestId: 'req-1', ok: 'true', data: {} }), ContractValidationError);
});
