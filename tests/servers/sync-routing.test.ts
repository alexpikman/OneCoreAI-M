import test from 'node:test';
import assert from 'node:assert/strict';
import { EventBus } from '../../core/event-bus/event-bus.js';
import { ModuleRegistry } from '../../core/registry/module-registry.js';
import { SyncApi } from '../../core/sync-api/sync-api.js';
import { createBuilderServer } from '../../servers/builder/server.js';
import { createMainServer } from '../../servers/main/server.js';
import { startHttpServer, sendJson } from '../../servers/shared/http-server.js';

async function post(port: number, body: unknown): Promise<{ status: number; body: any }> {
  const response = await fetch(`http://127.0.0.1:${port}/api/sync`, {
    method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body),
  });
  return { status: response.status, body: await response.json() };
}

test('remote Sync API normalizes unknown contract, action and incompatible version errors', async () => {
  const api = new SyncApi();
  api.register({ contractName: 'routing.contract', action: 'known', apiVersion: '1.0.0', handle: () => 'ok' });
  const builder = await createBuilderServer({ port: 0, syncApi: api });
  const main = await createMainServer({
    port: 0, builderPort: builder.port, runtimePort: 1,
    registry: new ModuleRegistry(), syncApi: new SyncApi(), eventBus: new EventBus(),
  });
  try {
    const base = { apiVersion: '1.0.0', payload: null, meta: { targetService: 'builder' } };
    const unknownContract = await post(main.port, { ...base, requestId: 'unknown-contract', contractName: 'missing.contract', action: 'x' });
    assert.equal(unknownContract.body.requestId, 'unknown-contract');
    assert.equal(unknownContract.body.error.code, 'NOT_FOUND');

    const unknownAction = await post(main.port, { ...base, requestId: 'unknown-action', contractName: 'routing.contract', action: 'missing' });
    assert.equal(unknownAction.body.requestId, 'unknown-action');
    assert.equal(unknownAction.body.error.code, 'NOT_FOUND');

    const incompatible = await post(main.port, { ...base, requestId: 'bad-version', contractName: 'routing.contract', action: 'known', apiVersion: '2.0.0' });
    assert.equal(incompatible.body.requestId, 'bad-version');
    assert.equal(incompatible.body.error.code, 'UNSUPPORTED_VERSION');
  } finally {
    await main.close();
    await builder.close();
  }
});

test('Main validates incoming requests and times out remote HTTP calls with requestId preserved', async () => {
  const slow = await startHttpServer(async (_request, response) => {
    await new Promise<void>(resolve => setTimeout(resolve, 100));
    sendJson(response, 200, { requestId: 'slow-call', ok: true, data: 'late' });
  }, 0);
  const main = await createMainServer({
    port: 0, builderPort: slow.port, runtimePort: 1,
    registry: new ModuleRegistry(), syncApi: new SyncApi(), eventBus: new EventBus(), syncTimeoutMs: 500,
  });
  try {
    const invalid = await post(main.port, { requestId: 'invalid', contractName: 'x', apiVersion: 'not-semver', action: 'x', payload: null, meta: { targetService: 'builder' } });
    assert.equal(invalid.body.requestId, 'invalid');
    assert.equal(invalid.body.error.code, 'VALIDATION_ERROR');

    const timedOut = await post(main.port, {
      requestId: 'slow-call', contractName: 'slow.contract', apiVersion: '1.0.0',
      action: 'wait', payload: null, timeoutMs: 15, meta: { targetService: 'builder' },
    });
    assert.equal(timedOut.body.requestId, 'slow-call');
    assert.equal(timedOut.body.ok, false);
    assert.equal(timedOut.body.error.code, 'TIMEOUT');
  } finally {
    await main.close();
    await slow.close();
  }
});

test('unavailable remote service returns a structured INTERNAL_ERROR', async () => {
  const main = await createMainServer({
    port: 0, builderPort: 1, runtimePort: 1, registry: new ModuleRegistry(),
    syncApi: new SyncApi(), eventBus: new EventBus(),
  });
  try {
    const result = await post(main.port, {
      requestId: 'offline-builder', contractName: 'offline.contract', apiVersion: '1.0.0',
      action: 'run', payload: null, meta: { targetService: 'builder' },
    });
    assert.equal(result.body.requestId, 'offline-builder');
    assert.equal(result.body.ok, false);
    assert.equal(result.body.error.code, 'INTERNAL_ERROR');
  } finally { await main.close(); }
});
