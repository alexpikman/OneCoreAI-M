import test from 'node:test';
import assert from 'node:assert/strict';
import { createRuntimeServer } from '../../servers/runtime/server.js';

test('runtime exposes health and its built-in Sync API health handler', async () => {
  const server = await createRuntimeServer({ port: 0 });
  try {
    const health = await fetch(`http://127.0.0.1:${server.port}/health`);
    assert.equal(health.status, 200);
    assert.deepEqual(await health.json(), { service: 'runtime', status: 'online' });
    const response = await fetch(`http://127.0.0.1:${server.port}/api/sync`, {
      method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ requestId: 'r-1', contractName: 'onecore.system', apiVersion: '1.0.0', action: 'health', payload: null }),
    });
    assert.deepEqual(await response.json(), { requestId: 'r-1', ok: true, data: { service: 'runtime', status: 'online' } });
  } finally { await server.close(); }
});
