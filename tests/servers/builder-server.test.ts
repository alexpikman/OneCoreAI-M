import test from 'node:test';
import assert from 'node:assert/strict';
import { SyncApi } from '../../core/sync-api/sync-api.js';
import { createBuilderServer } from '../../servers/builder/server.js';

test('builder exposes health and Sync API over HTTP', async () => {
  const api = new SyncApi();
  api.register({ contractName: 'builder.test', action: 'echo', apiVersion: '1.0.0', handle: (payload: unknown) => payload });
  const server = await createBuilderServer({ port: 0, syncApi: api });
  try {
    const health = await fetch(`http://127.0.0.1:${server.port}/health`);
    assert.equal(health.status, 200);
    assert.deepEqual(await health.json(), { service: 'builder', status: 'online' });
    const response = await fetch(`http://127.0.0.1:${server.port}/api/sync`, {
      method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ requestId: 'b-1', contractName: 'builder.test', apiVersion: '1.0.0', action: 'echo', payload: { value: 7 } }),
    });
    assert.deepEqual(await response.json(), { requestId: 'b-1', ok: true, data: { value: 7 } });
  } finally { await server.close(); }
});
