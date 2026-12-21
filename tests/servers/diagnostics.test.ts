import test from 'node:test';
import assert from 'node:assert/strict';
import { EventBus } from '../../core/event-bus/event-bus.js';
import { ModuleRegistry } from '../../core/registry/module-registry.js';
import { SyncApi } from '../../core/sync-api/sync-api.js';
import { createMainServer } from '../../servers/main/server.js';

function manifest() {
  return {
    id: 'diagnostics.sample',
    name: 'Diagnostics Sample',
    version: '1.2.3',
    apiVersion: '1.0.0',
    description: 'Test module',
    dependencies: [{ id: 'base.module', version: '^1.0.0' }],
    provides: [{ name: 'sample.contract', version: '1.0.0' }],
    consumes: [],
    publishes: [{ name: 'sample.created' }],
    subscribes: [],
    permissions: [],
    resources: { memoryMb: 32, worker: false, isolation: 'shared' as const },
  };
}

function event(eventId: string) {
  return {
    eventId,
    eventName: 'diagnostics.sample.created',
    contractVersion: '1.0.0',
    timestamp: new Date().toISOString(),
    sourceModuleId: 'diagnostics.sample',
    payload: { value: eventId },
  };
}

async function postJson(port: number, path: string, body: unknown) {
  return fetch(`http://127.0.0.1:${port}${path}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  });
}

test('Main serves the diagnostics screen and exposes timed contour and registry data', async () => {
  const registry = new ModuleRegistry();
  registry.register(manifest());
  registry.updateStatus('diagnostics.sample', 'running');
  const main = await createMainServer({
    port: 0, builderPort: 1, runtimePort: 1, registry,
    syncApi: new SyncApi(), eventBus: new EventBus(), statusTimeoutMs: 25,
  });
  try {
    const home = await fetch(`http://127.0.0.1:${main.port}/`);
    const homeHtml = await home.text();
    assert.equal(home.status, 200);
    assert.match(homeHtml, /Управление системой/);
    assert.match(homeHtml, /OneCore Studio/);
    assert.match(homeHtml, /href="\/ui\/"/);
    assert.match(homeHtml, /href="\/studio\/"/);
    assert.match(homeHtml, /href="\/diagnostics"/);

    const page = await fetch(`http://127.0.0.1:${main.port}/diagnostics`);
    const html = await page.text();
    assert.equal(page.status, 200);
    assert.match(page.headers.get('content-type') ?? '', /text\/html/);
    assert.match(html, /OneCoreAI/);
    assert.match(html, /Module Registry/);
    assert.match(html, /event-filter/);

    const response = await fetch(`http://127.0.0.1:${main.port}/status`);
    const status = await response.json() as {
      main: { port: number; status: string };
      modules: Array<{ manifest: { id: string; name: string; apiVersion: string; dependencies: unknown[] }; status: string }>;
      contours: { builder: { status: string; latencyMs: number; error?: { code: string } }; runtime: { status: string; latencyMs: number; error?: { code: string } } };
    };
    assert.equal(status.main.port, main.port);
    assert.equal(status.main.status, 'online');
    assert.equal(status.modules[0]?.manifest.id, 'diagnostics.sample');
    assert.equal(status.modules[0]?.manifest.name, 'Diagnostics Sample');
    assert.equal(status.modules[0]?.manifest.apiVersion, '1.0.0');
    assert.equal(status.modules[0]?.status, 'running');
    assert.equal(status.modules[0]?.manifest.dependencies.length, 1);
    assert.equal(status.contours.builder.status, 'offline');
    assert.equal(status.contours.runtime.status, 'offline');
    assert.ok(status.contours.builder.latencyMs >= 0);
    assert.ok(status.contours.runtime.latencyMs >= 0);
    assert.ok(status.contours.builder.error);
    assert.ok(status.contours.runtime.error);
  } finally { await main.close(); }
});

test('diagnostics screen displays topology module fields and links from the topology endpoint', async () => {
  const registry = new ModuleRegistry();
  registry.register(manifest());
  registry.updateStatus('diagnostics.sample', 'running');
  const main = await createMainServer({
    port: 0, builderPort: 1, runtimePort: 1, registry,
    syncApi: new SyncApi(), eventBus: new EventBus(), statusTimeoutMs: 25,
  });
  try {
    const response = await fetch(`http://127.0.0.1:${main.port}/diagnostics`);
    const html = await response.text();
    assert.equal(response.status, 200);
    for (const selector of ['topology-modules', 'topology-links', 'topology-updated']) {
      assert.match(html, new RegExp('id="' + selector + '"'));
    }
    assert.match(html, /fetch\('\/api\/diagnostics\/topology'/);
    for (const field of [
      'lifecycleStatus', 'reachable', 'targetService', 'latencyMs', 'lastCheckedAt', 'errorCode',
      'dependencies', 'consumes', 'subscribes', 'provides', 'publishes',
      'fromModuleId', 'toModuleId', 'contractName', 'eventName',
    ]) assert.ok(html.includes(field), 'diagnostics screen should render ' + field);
    assert.match(html, /renderTopology\(\)/);
    assert.match(html, /renderFeed\(result\.entries/);
    assert.match(html, /setInterval\(\(\)=>\{if\(!paused\)void refresh\(\);\},5000\)/);
  } finally { await main.close(); }
});

test('diagnostics feed records ingress events, delivery errors and normalized Main errors with filters and clear', async () => {
  const eventBus = new EventBus();
  eventBus.subscribe('diagnostics.sample.created', () => { throw new Error('subscriber failure'); });
  const main = await createMainServer({
    port: 0, builderPort: 1, runtimePort: 1,
    registry: new ModuleRegistry(), syncApi: new SyncApi(), eventBus,
  });
  try {
    const published = await postJson(main.port, '/api/events', event('feed-event-1'));
    assert.equal(published.status, 200);

    const invalid = await postJson(main.port, '/api/events', { ...event('invalid'), eventName: '', contractVersion: 'bad' });
    assert.equal(invalid.status, 400);

    const syncFailure = await postJson(main.port, '/api/sync', {
      requestId: 'missing-action', contractName: 'missing.contract',
      apiVersion: '1.0.0', action: 'missing', payload: null,
    });
    assert.equal(syncFailure.status, 200);

    const allResponse = await fetch(`http://127.0.0.1:${main.port}/api/diagnostics/events?type=all&limit=100`);
    const all = await allResponse.json() as { entries: Array<{ type: string; name: string; data: any }>; count: number };
    assert.ok(all.count >= 4);
    assert.ok(all.entries.some(entry => entry.type === 'event' && entry.data.event.eventId === 'feed-event-1'));
    assert.ok(all.entries.some(entry => entry.type === 'error' && entry.name === 'event-delivery'));
    assert.ok(all.entries.some(entry => entry.type === 'error' && entry.name === 'event-ingress'));
    assert.ok(all.entries.some(entry => entry.type === 'error' && entry.name === 'sync-api'));

    const eventsResponse = await fetch(`http://127.0.0.1:${main.port}/api/diagnostics/events?type=event`);
    const events = await eventsResponse.json() as { entries: Array<{ type: string }> };
    assert.ok(events.entries.length >= 1);
    assert.ok(events.entries.every(entry => entry.type === 'event'));

    const errorsResponse = await fetch(`http://127.0.0.1:${main.port}/api/diagnostics/events?type=error`);
    const errors = await errorsResponse.json() as { entries: Array<{ type: string }> };
    assert.ok(errors.entries.length >= 3);
    assert.ok(errors.entries.every(entry => entry.type === 'error'));

    const cleared = await fetch(`http://127.0.0.1:${main.port}/api/diagnostics/events`, { method: 'DELETE' });
    assert.deepEqual(await cleared.json(), { cleared: true });
    const afterClear = await fetch(`http://127.0.0.1:${main.port}/api/diagnostics/events`);
    const clearedFeed = await afterClear.json() as { entries: unknown[]; count: number };
    assert.deepEqual(clearedFeed.entries, []);
    assert.equal(clearedFeed.count, 0);
  } finally { await main.close(); }
});

test('diagnostics event buffer remains bounded and feed limit is capped', async () => {
  const main = await createMainServer({
    port: 0, builderPort: 1, runtimePort: 1,
    registry: new ModuleRegistry(), syncApi: new SyncApi(), eventBus: new EventBus(),
  });
  try {
    const requests = Array.from({ length: 205 }, (_, index) =>
      postJson(main.port, '/api/events', event(`bounded-${index}`)),
    );
    const responses = await Promise.all(requests);
    assert.ok(responses.every(response => response.status === 200));
    const feed = await fetch(`http://127.0.0.1:${main.port}/api/diagnostics/events?type=event&limit=999`);
    const result = await feed.json() as { entries: Array<{ data: { event: { eventId: string } } }>; count: number; limit: number };
    assert.equal(result.count, 200);
    assert.equal(result.entries.length, 200);
    assert.equal(result.limit, 200);
  } finally { await main.close(); }
});

test('Main proxies OneCore Studio static assets under /studio/ and rejects traversal', async () => {
  const { createBuilderServer } = await import('../../servers/builder/server.js');
  const builder = await createBuilderServer({ port: 0, host: '127.0.0.1' });
  const main = await createMainServer({
    port: 0,
    builderPort: builder.port,
    runtimePort: 0,
    registry: new ModuleRegistry(),
    syncApi: new SyncApi(),
    eventBus: new EventBus(),
  });
  try {
    const redirectRes = await fetch(`http://127.0.0.1:${main.port}/studio`, { redirect: 'manual' });
    assert.equal(redirectRes.status, 302);
    assert.equal(redirectRes.headers.get('location'), '/studio/');

    const studioPage = await fetch(`http://127.0.0.1:${main.port}/studio/`);
    assert.equal(studioPage.status, 200);
    const studioHtml = await studioPage.text();
    assert.match(studioHtml, /OneCore Studio/);
    assert.match(studioHtml, /href="builder\.css"/);
    assert.match(studioHtml, /src="builder\.js"/);

    const studioScript = await fetch(`http://127.0.0.1:${main.port}/studio/builder.js`);
    assert.equal(studioScript.status, 200);
    assert.match(await studioScript.text(), /viaStudioProxy/);

    const traversal = await fetch(`http://127.0.0.1:${main.port}/studio/%2e%2e/package.json`);
    assert.ok([400, 401, 404].includes(traversal.status));

    const encodedBackslash = await fetch(`http://127.0.0.1:${main.port}/studio/assets/..%5cpackage.json`);
    assert.equal(encodedBackslash.status, 400);
  } finally {
    await main.close();
    await builder.close();
  }
});
