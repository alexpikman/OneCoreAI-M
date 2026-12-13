import test from 'node:test';
import assert from 'node:assert/strict';
import { EventBus } from '../../core/event-bus/event-bus.js';
import { ModuleRegistry } from '../../core/registry/module-registry.js';
import { SyncApi } from '../../core/sync-api/sync-api.js';
import { createMainServer } from '../../servers/main/server.js';
import { sendJson, startHttpServer } from '../../servers/shared/http-server.js';

test('main exposes health, registry status and structured unavailable contour state', async () => {
  const server = await createMainServer({
    port: 0, builderPort: 0, runtimePort: 0,
    registry: new ModuleRegistry(), syncApi: new SyncApi(), eventBus: new EventBus(),
    statusTimeoutMs: 100,
  });
  try {
    const health = await fetch(`http://127.0.0.1:${server.port}/health`);
    assert.deepEqual(await health.json(), { service: 'main', status: 'online' });
    const response = await fetch(`http://127.0.0.1:${server.port}/status`);
    const status = await response.json() as { status: string; modules: unknown[]; contours: { builder: { status: string; error?: { code: string } }; runtime: { status: string } } };
    assert.equal(status.status, 'online');
    assert.deepEqual(status.modules, []);
    assert.equal(status.contours.builder.status, 'offline');
    assert.equal(status.contours.builder.error?.code, 'INTERNAL_ERROR');
    assert.equal(status.contours.runtime.status, 'offline');
  } finally { await server.close(); }
});

test('main reports TIMEOUT when a contour health endpoint does not respond in time', async () => {
  const slow = await startHttpServer(async (_request, response) => {
    await new Promise<void>(resolve => setTimeout(resolve, 60));
    sendJson(response, 200, { status: 'online' });
  }, 0);
  const main = await createMainServer({
    port: 0, builderPort: slow.port, runtimePort: 0,
    registry: new ModuleRegistry(), syncApi: new SyncApi(), eventBus: new EventBus(),
    statusTimeoutMs: 10,
  });
  try {
    const response = await fetch(`http://127.0.0.1:${main.port}/status`);
    const status = await response.json() as { contours: { builder: { status: string; error?: { code: string } } } };
    assert.equal(status.contours.builder.status, 'offline');
    assert.equal(status.contours.builder.error?.code, 'TIMEOUT');
  } finally {
    await main.close();
    await slow.close();
  }
});

test('main dispatches Sync API requests and publishes EventEnvelope values', async () => {
  const api = new SyncApi();
  api.register({ contractName: 'main.test', action: 'ping', apiVersion: '1.0.0', handle: () => 'pong' });
  const events = new EventBus();
  let received = false;
  events.subscribe('test.event', () => { received = true; });
  const server = await createMainServer({
    port: 0, builderPort: 0, runtimePort: 0,
    registry: new ModuleRegistry(), syncApi: api, eventBus: events,
  });
  try {
    const sync = await fetch(`http://127.0.0.1:${server.port}/api/sync`, {
      method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ requestId: 'm-1', contractName: 'main.test', apiVersion: '1.0.0', action: 'ping', payload: null }),
    });
    assert.deepEqual(await sync.json(), { requestId: 'm-1', ok: true, data: 'pong' });
    const event = await fetch(`http://127.0.0.1:${server.port}/api/events`, {
      method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ eventId: 'e-1', eventName: 'test.event', contractVersion: '1.0.0', timestamp: new Date().toISOString(), sourceModuleId: 'test', payload: {} }),
    });
    const result = await event.json() as { delivered: number; failed: number };
    assert.equal(result.delivered, 1);
    assert.equal(result.failed, 0);
    assert.equal(received, true);
  } finally { await server.close(); }
});
