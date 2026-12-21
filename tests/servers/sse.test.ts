import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { BootstrapHost } from '../../core/bootstrap/host.js';
import { EventBus } from '../../core/event-bus/event-bus.js';
import { ModuleRegistry } from '../../core/registry/module-registry.js';
import { SyncApi } from '../../core/sync-api/sync-api.js';
import { createMainServer } from '../../servers/main/server.js';

async function readSseUntil(
  reader: ReadableStreamDefaultReader<Uint8Array>,
  predicate: (collected: string) => boolean,
  timeoutMs = 2000,
): Promise<string> {
  const decoder = new TextDecoder();
  let collected = '';
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const remaining = Math.max(10, deadline - Date.now());
    const chunk = await Promise.race([
      reader.read(),
      new Promise<never>((_, reject) => setTimeout(() => reject(new Error(`SSE read timeout. Buffer:\n${collected}`)), remaining)),
    ]);
    if (chunk.done) break;
    if (chunk.value) {
      collected += decoder.decode(chunk.value, { stream: true });
      if (predicate(collected)) return collected;
    }
  }
  return collected;
}

test('SSE /api/events/stream enforces auth and delivers BootstrapHost & EventBus events in real time', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'onecore-sse-'));
  await writeFile(join(dir, 'sample.json'), JSON.stringify({
    id: 'sse.sample',
    version: '1.0.0',
    apiVersion: '1.0.0',
    name: 'SSE Sample',
    description: 'SSE fixture module',
    dependencies: [],
    provides: [{ name: 'sample.ping', version: '1.0.0' }],
    consumes: [],
    publishes: [],
    subscribes: [],
    permissions: [],
    resources: { memoryMb: 32, worker: false, isolation: 'shared' },
  }));

  const eventBus = new EventBus();
  const host = new BootstrapHost(
    { manifestsDirectory: dir, autoStart: true, ports: { hub: 3100, mainServer: 3101, builder: 3102, runtime: 3103 } },
    {
      'sse.sample': {
        init(ctx) {
          ctx.capabilities?.registerHandler('sample.ping@1', ctx.moduleId, () => 'pong');
          return { ok: true };
        },
        start() { return { ok: true }; },
        stop() { return { ok: true }; },
        health() { return { state: 'healthy', checkedAt: new Date().toISOString() }; },
      },
    },
    { events: eventBus },
  );

  const server = await createMainServer({
    port: 0,
    builderPort: 0,
    runtimePort: 0,
    apiToken: 'sse-token',
    registry: host.registry,
    capabilities: host.capabilities,
    healthAggregator: host.healthAggregator,
    syncApi: new SyncApi(),
    eventBus,
  });

  const controller = new AbortController();
  try {
    // Missing token -> 401
    const unauth = await fetch(`http://127.0.0.1:${server.port}/api/events/stream`);
    assert.equal(unauth.status, 401);

    // Connect with Bearer token
    const response = await fetch(`http://127.0.0.1:${server.port}/api/events/stream`, {
      headers: { authorization: 'Bearer sse-token' },
      signal: controller.signal,
    });
    assert.equal(response.status, 200);
    assert.match(response.headers.get('content-type') ?? '', /text\/event-stream/);
    if (response.body === null) throw new Error('Expected SSE response body');
    const reader = response.body.getReader();

    const initial = await readSseUntil(reader, txt => txt.includes('event: connected'));
    assert.match(initial, /event: connected/);

    // Trigger real BootstrapHost lifecycle events -> delivered on SSE stream
    await host.run();
    const afterStart = await readSseUntil(
      reader,
      txt => txt.includes('event: module.registered') && txt.includes('event: module.started') && txt.includes('event: capability.registered'),
    );
    assert.match(afterStart, /"moduleId":"sse\.sample"/);
    assert.match(afterStart, /"address":"sample\.ping@1"/);

    // Stopping host emits module.stopped & capability.unavailable
    await host.stop();
    const afterStop = await readSseUntil(
      reader,
      txt => txt.includes('event: module.stopped') && txt.includes('event: capability.unavailable'),
    );
    assert.match(afterStop, /event: module\.stopped/);
    assert.match(afterStop, /event: capability\.unavailable/);

    // Direct EventBus event also streams immediately
    await eventBus.publish({
      eventId: 'sse-custom-1',
      eventName: 'sse.custom',
      contractVersion: '1.0.0',
      timestamp: new Date().toISOString(),
      sourceModuleId: 'test',
      payload: { hello: 'sse' },
    });
    const custom = await readSseUntil(reader, txt => txt.includes('event: sse.custom'));
    assert.match(custom, /"hello":"sse"/);
  } finally {
    controller.abort();
    await server.close();
    await rm(dir, { recursive: true, force: true });
  }
});

test('SSE stream works without token when server has no ONECORE_API_TOKEN configured', async () => {
  const bus = new EventBus();
  const server = await createMainServer({
    port: 0,
    builderPort: 0,
    runtimePort: 0,
    registry: new ModuleRegistry(),
    syncApi: new SyncApi(),
    eventBus: bus,
  });
  const controller = new AbortController();
  try {
    const res = await fetch(`http://127.0.0.1:${server.port}/api/events/stream`, { signal: controller.signal });
    assert.equal(res.status, 200);
    const reader = res.body!.getReader();
    const frame = await readSseUntil(reader, txt => txt.includes('event: connected'));
    assert.match(frame, /"status":"connected"/);
  } finally {
    controller.abort();
    await server.close();
  }
});
