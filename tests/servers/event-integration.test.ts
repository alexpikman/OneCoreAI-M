import test from 'node:test';
import assert from 'node:assert/strict';
import type { EventEnvelope } from '../../core/contracts/types.js';
import { EventBus } from '../../core/event-bus/event-bus.js';
import { ModuleRegistry } from '../../core/registry/module-registry.js';
import { SyncApi } from '../../core/sync-api/sync-api.js';
import { createMainServer } from '../../servers/main/server.js';
import { createRuntimeServer } from '../../servers/runtime/server.js';
import { createHttpEventRelayTransport, serviceBaseUrl } from '../../servers/shared/event-relay.js';

test('POST /api/events validates envelopes, delivers subscribers and isolates handler failures', async () => {
  const events = new EventBus({ handlerTimeoutMs: 100 });
  let successfulDelivery = false;
  events.subscribe('integration.event', async () => { successfulDelivery = true; });
  events.subscribe('integration.event', async () => { throw new Error('subscriber failure'); });
  const main = await createMainServer({
    port: 0, builderPort: 1, runtimePort: 1, registry: new ModuleRegistry(),
    syncApi: new SyncApi(), eventBus: events,
  });
  try {
    const valid = await fetch(`http://127.0.0.1:${main.port}/api/events`, {
      method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        eventId: 'event-valid', eventName: 'integration.event', contractVersion: '1.0.0',
        timestamp: new Date().toISOString(), sourceModuleId: 'integration-test', payload: { value: 5 },
      }),
    });
    const result = await valid.json() as { eventId: string; delivered: number; failed: number; errors: Array<{ error: { code: string } }> };
    assert.equal(valid.status, 200);
    assert.equal(result.eventId, 'event-valid');
    assert.equal(result.delivered, 1);
    assert.equal(result.failed, 1);
    assert.equal(result.errors[0]?.error.code, 'INTERNAL_ERROR');
    assert.equal(successfulDelivery, true);

    const invalid = await fetch(`http://127.0.0.1:${main.port}/api/events`, {
      method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ eventId: 'bad-event', eventName: '', contractVersion: 'not-semver', timestamp: 'yesterday', sourceModuleId: '', payload: null }),
    });
    const failure = await invalid.json() as { requestId: string; ok: boolean; error: { code: string } };
    assert.equal(invalid.status, 400);
    assert.equal(failure.requestId, 'unknown');
    assert.equal(failure.ok, false);
    assert.equal(failure.error.code, 'VALIDATION_ERROR');
  } finally { await main.close(); }
});

test('Event published in Runtime is delivered to Main via HTTP relay with correlationId and causationId preserved', async () => {
  const received: EventEnvelope[] = [];
  const mainBus = new EventBus();
  mainBus.subscribe('runtime.heartbeat', (event) => { received.push(event); });

  const main = await createMainServer({
    port: 0, builderPort: 1, runtimePort: 1, registry: new ModuleRegistry(),
    syncApi: new SyncApi(), eventBus: mainBus,
  });
  const runtimeBus = new EventBus({
    transport: createHttpEventRelayTransport({
      targets: [serviceBaseUrl(main.port)],
    }),
  });
  const runtime = await createRuntimeServer({
    port: 0, syncApi: new SyncApi(), eventBus: runtimeBus,
  });
  try {
    const res = await fetch(`http://127.0.0.1:${runtime.port}/api/events`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        eventId: 'rt-ev-1',
        eventName: 'runtime.heartbeat',
        contractVersion: '1.0.0',
        timestamp: new Date().toISOString(),
        sourceModuleId: 'runtime.service',
        correlationId: 'corr-rt-main',
        causationId: 'cause-rt-main',
        payload: { ok: true },
      }),
    });
    assert.equal(res.status, 200);
    assert.equal(received.length, 1);
    assert.equal(received[0]?.correlationId, 'corr-rt-main');
    assert.equal(received[0]?.causationId, 'cause-rt-main');
    assert.deepEqual(received[0]?.payload, { ok: true });
  } finally {
    await runtime.close();
    await main.close();
  }
});

test('Event published in Main is delivered to Runtime via HTTP relay without echo loops or publisher failure', async () => {
  const runtimeReceived: EventEnvelope[] = [];
  const mainReceived: EventEnvelope[] = [];
  const runtimeTargets: string[] = [];

  const runtimeBus = new EventBus({
    transport: createHttpEventRelayTransport({
      targets: runtimeTargets,
    }),
  });
  runtimeBus.subscribe('main.broadcast', (event) => { runtimeReceived.push(event); });

  const runtime = await createRuntimeServer({
    port: 0, syncApi: new SyncApi(), eventBus: runtimeBus,
  });

  const mainBus = new EventBus({
    transport: createHttpEventRelayTransport({
      // Include one unreachable peer to verify publisher resilience and Runtime for Main -> Runtime relay.
      targets: ['http://127.0.0.1:1', serviceBaseUrl(runtime.port)],
    }),
  });
  mainBus.subscribe('main.broadcast', (event) => { mainReceived.push(event); });

  const main = await createMainServer({
    port: 0, builderPort: 1, runtimePort: runtime.port, registry: new ModuleRegistry(),
    syncApi: new SyncApi(), eventBus: mainBus,
  });
  runtimeTargets.push(serviceBaseUrl(main.port));

  try {
    const res = await fetch(`http://127.0.0.1:${main.port}/api/events`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        eventId: 'main-ev-1',
        eventName: 'main.broadcast',
        contractVersion: '1.0.0',
        timestamp: new Date().toISOString(),
        sourceModuleId: 'main.service',
        correlationId: 'corr-main-rt',
        causationId: 'cause-main-rt',
        payload: { wave: 'A.2' },
      }),
    });
    assert.equal(res.status, 200);
    const body = await res.json() as { delivered: number; failed: number };
    assert.equal(body.delivered, 1);
    // Unreachable peer 127.0.0.1:1 is reported as a transport failure without dropping local or Runtime delivery.
    assert.equal(body.failed, 1);
    assert.equal(mainReceived.length, 1);
    assert.equal(runtimeReceived.length, 1);
    assert.equal(runtimeReceived[0]?.correlationId, 'corr-main-rt');
    assert.equal(runtimeReceived[0]?.causationId, 'cause-main-rt');
    assert.deepEqual(runtimeReceived[0]?.payload, { wave: 'A.2' });
  } finally {
    await main.close();
    await runtime.close();
  }
});
