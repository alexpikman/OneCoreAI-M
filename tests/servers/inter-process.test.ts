import test from 'node:test';
import assert from 'node:assert/strict';
import { EventBus } from '../../core/event-bus/event-bus.js';
import { ModuleRegistry } from '../../core/registry/module-registry.js';
import { SyncApi } from '../../core/sync-api/sync-api.js';
import { createBuilderServer } from '../../servers/builder/server.js';
import { createRuntimeServer } from '../../servers/runtime/server.js';
import { createMainServer } from '../../servers/main/server.js';

async function postSync(port: number, request: unknown): Promise<any> {
  const response = await fetch(`http://127.0.0.1:${port}/api/sync`, {
    method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(request),
  });
  return response.json();
}

test('Main routes Sync API requests to independent Builder and Runtime processes', async () => {
  const builderApi = new SyncApi();
  builderApi.register({ contractName: 'integration.builder', action: 'echo', apiVersion: '1.0.0', handle: payload => ({ service: 'builder', payload }) });
  const runtimeApi = new SyncApi();
  runtimeApi.register({ contractName: 'integration.runtime', action: 'echo', apiVersion: '1.0.0', handle: payload => ({ service: 'runtime', payload }) });
  const builder = await createBuilderServer({ port: 0, syncApi: builderApi });
  const runtime = await createRuntimeServer({ port: 0, syncApi: runtimeApi });
  const main = await createMainServer({
    port: 0, builderPort: builder.port, runtimePort: runtime.port,
    registry: new ModuleRegistry(), syncApi: new SyncApi(), eventBus: new EventBus(),
  });
  try {
    const builderResult = await postSync(main.port, {
      requestId: 'ipc-builder', contractName: 'integration.builder', apiVersion: '1.0.0',
      action: 'echo', payload: { value: 11 }, meta: { targetService: 'builder' },
    });
    assert.equal(builderResult.requestId, 'ipc-builder');
    assert.equal(builderResult.ok, true);
    assert.deepEqual(builderResult.data, { service: 'builder', payload: { value: 11 } });

    const runtimeResult = await postSync(main.port, {
      requestId: 'ipc-runtime', contractName: 'integration.runtime', apiVersion: '1.0.0',
      action: 'echo', payload: { value: 22 }, meta: { targetService: 'runtime' },
    });
    assert.equal(runtimeResult.requestId, 'ipc-runtime');
    assert.equal(runtimeResult.ok, true);
    assert.deepEqual(runtimeResult.data, { service: 'runtime', payload: { value: 22 } });
  } finally {
    await main.close();
    await builder.close();
    await runtime.close();
  }
});
