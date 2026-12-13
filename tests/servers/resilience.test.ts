import test from 'node:test';
import assert from 'node:assert/strict';
import { EventBus } from '../../core/event-bus/event-bus.js';
import { ModuleRegistry } from '../../core/registry/module-registry.js';
import { SyncApi } from '../../core/sync-api/sync-api.js';
import { createBuilderServer } from '../../servers/builder/server.js';
import { createRuntimeServer } from '../../servers/runtime/server.js';
import { createMainServer } from '../../servers/main/server.js';

test('Main stays responsive when Builder is stopped and Runtime remains online', async () => {
  const builder = await createBuilderServer({ port: 0 });
  const runtime = await createRuntimeServer({ port: 0 });
  const main = await createMainServer({
    port: 0, builderPort: builder.port, runtimePort: runtime.port,
    registry: new ModuleRegistry(), syncApi: new SyncApi(), eventBus: new EventBus(), statusTimeoutMs: 80,
  });
  try {
    await builder.close();
    const started = Date.now();
    const statusResponse = await fetch(`http://127.0.0.1:${main.port}/status`);
    const status = await statusResponse.json() as { status: string; contours: { builder: { status: string; error?: { code: string } }; runtime: { status: string } } };
    assert.equal(status.status, 'online');
    assert.equal(status.contours.builder.status, 'offline');
    assert.equal(status.contours.builder.error?.code, 'INTERNAL_ERROR');
    assert.equal(status.contours.runtime.status, 'online');
    assert.ok(Date.now() - started < 500);
    const health = await fetch(`http://127.0.0.1:${main.port}/health`);
    assert.equal(health.status, 200);
  } finally {
    await main.close();
    await runtime.close();
  }
});

test('Main stays responsive when Runtime is stopped and Builder remains online', async () => {
  const builder = await createBuilderServer({ port: 0 });
  const runtime = await createRuntimeServer({ port: 0 });
  const main = await createMainServer({
    port: 0, builderPort: builder.port, runtimePort: runtime.port,
    registry: new ModuleRegistry(), syncApi: new SyncApi(), eventBus: new EventBus(), statusTimeoutMs: 80,
  });
  try {
    await runtime.close();
    const started = Date.now();
    const statusResponse = await fetch(`http://127.0.0.1:${main.port}/status`);
    const status = await statusResponse.json() as { status: string; contours: { builder: { status: string }; runtime: { status: string; error?: { code: string } } } };
    assert.equal(status.status, 'online');
    assert.equal(status.contours.builder.status, 'online');
    assert.equal(status.contours.runtime.status, 'offline');
    assert.equal(status.contours.runtime.error?.code, 'INTERNAL_ERROR');
    assert.ok(Date.now() - started < 500);
    assert.equal((await fetch(`http://127.0.0.1:${main.port}/health`)).status, 200);
  } finally {
    await main.close();
    await builder.close();
  }
});
