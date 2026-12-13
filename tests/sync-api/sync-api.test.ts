import test from 'node:test';
import assert from 'node:assert/strict';
import { SyncApi, SyncApiRegistrationError } from '../../core/sync-api/index.js';
import type { SyncApiRequest } from '../../core/contracts/types.js';

function createRequest(overrides: Partial<SyncApiRequest> = {}): SyncApiRequest {
  return {
    requestId: 'request-1',
    contractName: 'storage.files',
    apiVersion: '1.2.0',
    action: 'read',
    payload: { path: '/tmp/file.txt' },
    ...overrides,
  };
}

function registerRead(api: SyncApi): void {
  api.register({
    contractName: 'storage.files',
    action: 'read',
    apiVersion: '1.2.0',
    handle: (payload) => ({ received: payload }),
  });
}

test('registers and executes a Sync API handler', async () => {
  const api = new SyncApi();
  registerRead(api);

  const response = await api.execute(createRequest());

  assert.deepEqual(response, {
    requestId: 'request-1',
    ok: true,
    data: { received: { path: '/tmp/file.txt' } },
  });
});

test('rejects duplicate contractName and action registrations', () => {
  const api = new SyncApi();
  registerRead(api);

  assert.throws(
    () => registerRead(api),
    SyncApiRegistrationError,
  );
});

test('returns a compatibility failure for an incompatible API version', async () => {
  const api = new SyncApi();
  registerRead(api);

  const response = await api.execute(createRequest({ apiVersion: '2.0.0' }));

  assert.equal(response.ok, false);
  if (!response.ok) {
    assert.equal(response.error.code, 'MAJOR_MISMATCH');
    assert.equal(response.error.target, 'storage.files');
  }
});

test('returns NOT_FOUND for an unknown contract or action', async () => {
  const api = new SyncApi();
  registerRead(api);

  const unknownContract = await api.execute(createRequest({ contractName: 'missing.contract' }));
  const unknownAction = await api.execute(createRequest({ action: 'delete' }));

  assert.equal(unknownContract.ok, false);
  if (!unknownContract.ok) assert.equal(unknownContract.error.code, 'NOT_FOUND');
  assert.equal(unknownAction.ok, false);
  if (!unknownAction.ok) assert.equal(unknownAction.error.code, 'NOT_FOUND');
});

test('returns TIMEOUT when a handler exceeds request timeoutMs', async () => {
  const api = new SyncApi();
  api.register({
    contractName: 'storage.files',
    action: 'read',
    apiVersion: '1.2.0',
    handle: () => new Promise<never>(() => undefined),
  });

  const response = await api.execute(createRequest({ timeoutMs: 15 }));

  assert.equal(response.ok, false);
  if (!response.ok) {
    assert.equal(response.error.code, 'TIMEOUT');
    assert.equal(response.error.target, 'storage.files#read');
    assert.deepEqual(response.error.details, {
      requestId: 'request-1',
      contractName: 'storage.files',
      action: 'read',
      sourceErrorName: 'SyncApiTimeoutError',
    });
  }
});

test('normalizes handler exceptions and preserves request context', async () => {
  const api = new SyncApi();
  api.register({
    contractName: 'storage.files',
    action: 'read',
    apiVersion: '1.2.0',
    handle: () => {
      throw new Error('disk unavailable');
    },
  });

  const response = await api.execute(createRequest());

  assert.equal(response.ok, false);
  if (!response.ok) {
    assert.equal(response.error.code, 'INTERNAL_ERROR');
    assert.equal(response.error.message, 'disk unavailable');
    assert.equal(response.error.target, 'storage.files#read');
    assert.deepEqual(response.error.details, {
      requestId: 'request-1',
      contractName: 'storage.files',
      action: 'read',
      sourceErrorName: 'Error',
    });
  }
});

test('returns VALIDATION_ERROR for malformed requests', async () => {
  const api = new SyncApi();
  const response = await api.execute({ ...createRequest(), requestId: ' ' });

  assert.equal(response.ok, false);
  if (!response.ok) {
    assert.equal(response.requestId, 'unknown');
    assert.equal(response.error.code, 'VALIDATION_ERROR');
  }
});

test('passes request metadata to the handler context', async () => {
  const api = new SyncApi();
  let receivedCaller = '';
  api.register({
    contractName: 'storage.files',
    action: 'read',
    apiVersion: '1.2.0',
    handle: (_payload, context) => {
      receivedCaller = context.callerId ?? '';
      return null;
    },
  });

  const response = await api.execute(createRequest({ callerId: 'module-a' }));

  assert.equal(response.ok, true);
  assert.equal(receivedCaller, 'module-a');
});
