import test from 'node:test';
import assert from 'node:assert/strict';
import type { EventEnvelope } from '../../core/contracts/types.js';
import { EventBus } from '../../core/event-bus/event-bus.js';
import { ModuleRegistry } from '../../core/registry/module-registry.js';
import { SyncApi } from '../../core/sync-api/sync-api.js';
import { createBuilderServer } from '../../servers/builder/server.js';
import { createHubServer } from '../../servers/hub/server.js';
import { createRuntimeServer } from '../../servers/runtime/server.js';
import { createMainServer } from '../../servers/main/server.js';
import { createHttpEventRelayTransport } from '../../servers/shared/event-relay.js';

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

test('EventBus HTTP relay propagates envelopes across services with trace IDs, echo prevention, and error isolation', async () => {
  const token = 'relay-test-token';
  const mainEvents: EventEnvelope[] = [];
  const runtimeEvents: EventEnvelope[] = [];
  const hubEvents: EventEnvelope[] = [];

  const mainBus = new EventBus();
  const runtimeBus = new EventBus();
  const hubBus = new EventBus();

  mainBus.subscribe('sample.relayed', (event) => { mainEvents.push(event); });
  runtimeBus.subscribe('sample.relayed', (event) => { runtimeEvents.push(event); });
  hubBus.subscribe('sample.relayed', (event) => { hubEvents.push(event); });

  const hub = await createHubServer({ port: 0, eventBus: hubBus, apiToken: token });
  const runtime = await createRuntimeServer({ port: 0, eventBus: runtimeBus, apiToken: token });
  const main = await createMainServer({
    port: 0,
    hubPort: hub.port,
    builderPort: 1,
    runtimePort: runtime.port,
    registry: new ModuleRegistry(),
    syncApi: new SyncApi(),
    eventBus: mainBus,
    apiToken: token,
  });

  // Bidirectional relays between Main <-> Runtime and Main <-> HUB, plus one dead peer to verify error isolation.
  mainBus.setTransport(createHttpEventRelayTransport({
    targets: [`http://127.0.0.1:${runtime.port}`, `http://127.0.0.1:${hub.port}`],
    apiToken: token,
    timeoutMs: 500,
  }));
  runtimeBus.setTransport(createHttpEventRelayTransport({
    targets: [`http://127.0.0.1:${main.port}`],
    apiToken: token,
    timeoutMs: 500,
  }));
  hubBus.setTransport(createHttpEventRelayTransport({
    targets: [`http://127.0.0.1:${main.port}`, 'http://127.0.0.1:1'],
    apiToken: token,
    timeoutMs: 150,
  }));

  try {
    const fromRuntime: EventEnvelope = {
      eventId: 'ev-rt-1',
      eventName: 'sample.relayed',
      contractVersion: '1.0.0',
      timestamp: new Date().toISOString(),
      sourceModuleId: 'runtime.mod',
      correlationId: 'corr-123',
      causationId: 'cause-456',
      payload: { origin: 'runtime' },
    };

    const runtimeResult = await runtimeBus.publish(fromRuntime);
    assert.equal(runtimeResult.delivered, 1);
    assert.equal(runtimeResult.failed, 0);
    // Delivered to Runtime locally and relayed to Main once (no echo back to Runtime).
    assert.equal(runtimeEvents.length, 1);
    assert.equal(mainEvents.length, 1);
    assert.equal(mainEvents[0]?.correlationId, 'corr-123');
    assert.equal(mainEvents[0]?.causationId, 'cause-456');
    assert.deepEqual(mainEvents[0]?.payload, { origin: 'runtime' });

    const fromHub: EventEnvelope = {
      eventId: 'ev-hub-1',
      eventName: 'sample.relayed',
      contractVersion: '1.0.0',
      timestamp: new Date().toISOString(),
      sourceModuleId: 'hub.mod',
      correlationId: 'corr-789',
      causationId: 'cause-012',
      payload: { origin: 'hub' },
    };

    const hubResult = await hubBus.publish(fromHub);
    // Local subscriber succeeded even though the unreachable peer failed.
    assert.equal(hubResult.delivered, 1);
    assert.equal(hubResult.failed, 1);
    assert.equal(hubEvents.length, 1);
    assert.equal(mainEvents.length, 2);
    assert.equal(mainEvents[1]?.correlationId, 'corr-789');
    assert.equal(mainEvents[1]?.causationId, 'cause-012');
    assert.equal(runtimeEvents.length, 1);
  } finally {
    await main.close();
    await runtime.close();
    await hub.close();
  }
});
