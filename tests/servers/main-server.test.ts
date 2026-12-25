import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { BootstrapHost } from '../../core/bootstrap/host.js';
import { CapabilityRegistry } from '../../core/capabilities/capability-registry.js';
import { DirectionRegistry } from '../../core/direction-registry/direction-registry.js';
import { EventBus } from '../../core/event-bus/event-bus.js';
import { ModuleWatcher } from '../../core/module-loader/watcher.js';
import { PolicyGate } from '../../core/policy/contract.js';
import type { PolicyPrincipal } from '../../core/policy/contract.js';
import { ModuleRegistry } from '../../core/registry/module-registry.js';
import { SyncApi } from '../../core/sync-api/sync-api.js';
import { chatPageHtml } from '../../servers/main/chat.js';
import { createEcosystemAdapters, createSystemAdapters } from '../../servers/main/diagnostics-adapter.js';
import { createMainServer } from '../../servers/main/server.js';
import { resolveBindHost, sendJson, startHttpServer } from '../../servers/shared/http-server.js';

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

test('resolveBindHost defaults to 127.0.0.1 and rejects 0.0.0.0 without ONECORE_API_TOKEN', () => {
  const prevHost = process.env.ONECORE_HOST;
  const prevLegacyHost = process.env.HOST;
  const prevToken = process.env.ONECORE_API_TOKEN;
  try {
    delete process.env.ONECORE_HOST;
    delete process.env.HOST;
    delete process.env.ONECORE_API_TOKEN;
    assert.equal(resolveBindHost(), '127.0.0.1');

    process.env.ONECORE_HOST = '0.0.0.0';
    assert.throws(() => resolveBindHost(), /ONECORE_API_TOKEN/);

    process.env.ONECORE_API_TOKEN = 'secret-token';
    assert.equal(resolveBindHost(), '0.0.0.0');
  } finally {
    if (prevHost === undefined) delete process.env.ONECORE_HOST; else process.env.ONECORE_HOST = prevHost;
    if (prevLegacyHost === undefined) delete process.env.HOST; else process.env.HOST = prevLegacyHost;
    if (prevToken === undefined) delete process.env.ONECORE_API_TOKEN; else process.env.ONECORE_API_TOKEN = prevToken;
  }
});

test('API token rejects missing/wrong token with 401 and maps valid token to authenticated service principal', async () => {
  const apiToken = 'main-test-token';
  const captured: PolicyPrincipal[] = [];
  const policyGate = new PolicyGate({
    check: request => {
      captured.push(request.principal);
      return { allowed: request.principal.authenticated === true, reason: 'auth checked' };
    },
  });
  const registry = new ModuleRegistry();
  const capabilities = new CapabilityRegistry();
  capabilities.register({ address: 'sample.secure@1', contract: 'contracts/sample.secure@1', providerModule: 'sample.mod', status: 'active' });
  capabilities.registerHandler('sample.secure@1', 'sample.mod', () => 'ok');

  const server = await createMainServer({
    port: 0, builderPort: 0, runtimePort: 0,
    apiToken,
    registry,
    capabilities,
    policyGate,
    enforcePolicyOnInvoke: true,
    syncApi: new SyncApi(),
    eventBus: new EventBus(),
  });
  try {
    assert.equal((await fetch(`http://127.0.0.1:${server.port}/health`)).status, 200);
    assert.equal((await fetch(`http://127.0.0.1:${server.port}/api/capabilities/invoke`, {
      method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ requestId: 'a1', address: 'sample.secure@1', payload: null }),
    })).status, 401);
    assert.equal((await fetch(`http://127.0.0.1:${server.port}/api/capabilities/invoke`, {
      method: 'POST', headers: { 'content-type': 'application/json', authorization: 'Bearer wrong-token' },
      body: JSON.stringify({ requestId: 'a2', address: 'sample.secure@1', payload: null }),
    })).status, 401);
    const okRes = await fetch(`http://127.0.0.1:${server.port}/api/capabilities/invoke`, {
      method: 'POST', headers: { 'content-type': 'application/json', authorization: `Bearer ${apiToken}` },
      body: JSON.stringify({ requestId: 'a3', address: 'sample.secure@1', payload: null }),
    });
    assert.equal(okRes.status, 200);
    const okJson = await okRes.json() as { ok: boolean; data: string };
    assert.equal(okJson.ok, true);
    assert.equal(okJson.data, 'ok');
    assert.equal(captured[0]?.id, 'service:main');
    assert.equal(captured[0]?.authenticated, true);
    assert.deepEqual(captured[0]?.roles, ['service']);
  } finally {
    await server.close();
  }
});

test('standalone Main and servers/all.ts share identical system adapter set', async () => {
  const adapters = createSystemAdapters();
  assert.deepEqual(Object.keys(adapters).sort(), [
    'agents',
    'context',
    'evaluation',
    'integrations',
    'interaction',
    'journal',
    'knowledge',
    'local-runtime',
    'memory',
    'models',
    'orchestrator',
    'permissions',
    'scheduler',
    'skills',
    'system.diagnostics',
    'tasks',
    'tools',
  ]);
  const [mainEntry, allEntry] = await Promise.all([
    readFile('servers/main/index.ts', 'utf8'),
    readFile('servers/all.ts', 'utf8'),
  ]);
  assert.match(mainEntry, /create(System|Ecosystem)Adapters\(\)/);
  assert.match(allEntry, /create(System|Ecosystem)Adapters\(\)/);
});

test('Main HTTP API supports directions, module listing/detail, upload preview/install, lifecycle actions, and delete (D.9)', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'onecore-d9-api-'));
  try {
    const emptyManifestsDir = join(dir, 'manifests');
    const pluginsDir = join(dir, 'plugins');
    await mkdir(emptyManifestsDir, { recursive: true });
    await mkdir(pluginsDir, { recursive: true });

    const eventBus = new EventBus();
    const directionRegistry = new DirectionRegistry();
    const host = new BootstrapHost(
      { manifestsDirectory: emptyManifestsDir, autoStart: true, ports: { hub: 3100, mainServer: 3101, builder: 3102, runtime: 3103 } },
      {},
      { events: eventBus, directionRegistry },
    );
    await host.run();
    const watcher = new ModuleWatcher({ modulesDirectory: pluginsDir, host, directionRegistry, autoStart: true });

    const server = await createMainServer({
      port: 0,
      builderPort: 0,
      runtimePort: 0,
      registry: host.registry,
      capabilities: host.capabilities,
      healthAggregator: host.healthAggregator,
      eventBus,
      hostInstance: host,
      watcher,
      directionRegistry,
      pluginsDirectory: pluginsDir,
    });

    try {
      // 1. GET /api/directions & GET /api/directions/:direction/modules
      const dirsRes = await fetch(`http://127.0.0.1:${server.port}/api/directions`);
      assert.equal(dirsRes.status, 200);
      const dirsJson = await dirsRes.json() as { directions: Array<{ direction: string; targetService: string }> };
      assert.equal(dirsJson.directions.length, 7);
      assert.equal(dirsJson.directions.find(d => d.direction === 'knowledge')?.targetService, 'main');
      assert.equal(dirsJson.directions.find(d => d.direction === 'memory')?.targetService, 'hub');
      assert.equal(dirsJson.directions.find(d => d.direction === 'agents')?.targetService, 'runtime');

      const missingDirRes = await fetch(`http://127.0.0.1:${server.port}/api/directions/unknown/modules`);
      assert.equal(missingDirRes.status, 404);

      // 2. Preview upload rejects path traversal cleanly
      const badUploadRes = await fetch(`http://127.0.0.1:${server.port}/api/modules/upload`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          files: [{ path: '../escape.js', content: 'console.log(1);' }],
          confirm: false,
        }),
      });
      const badUploadJson = await badUploadRes.json() as { preview: { valid: boolean; errors: string[] } };
      assert.equal(badUploadJson.preview.valid, false);
      assert.ok(badUploadJson.preview.errors.some(e => e.includes('Unsafe file path')));

      // 3. Valid plugin upload preview -> confirm -> invoke capability
      const uploadFiles = [
        {
          path: 'manifest.json',
          content: JSON.stringify({
            id: 'demo-knowledge',
            version: '1.0.0',
            apiVersion: '1.0.0',
            direction: 'knowledge',
            name: 'Demo Knowledge',
            description: 'Uploaded knowledge plugin',
            lifecycle: ['init', 'start', 'stop', 'health'],
            provides: [{ address: 'knowledge.demo@1', contract: 'contracts/knowledge_demo@1' }],
            requires: [],
            resources: { isolation: 'shared', memoryMb: 32 },
            permissions: ['fs.read:data/'],
          }),
        },
        {
          path: 'src/index.js',
          content: `
            export default {
              init(ctx) {
                ctx.capabilities.registerHandler('knowledge.demo@1', ctx.moduleId, (payload) => ({ answer: 'ok', payload }));
                return { ok: true };
              },
              start() { return { ok: true }; },
              stop() { return { ok: true }; },
              health() { return { state: 'healthy', checkedAt: new Date().toISOString() }; }
            };
          `,
        },
      ];

      const previewRes = await fetch(`http://127.0.0.1:${server.port}/api/modules/upload`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ files: uploadFiles, confirm: false }),
      });
      const previewJson = await previewRes.json() as {
        preview: { moduleId: string; valid: boolean; direction: string; targetService: string; provides: string[]; permissions: string[] };
        installed: boolean;
      };
      assert.equal(previewRes.status, 200);
      assert.equal(previewJson.installed, false);
      assert.equal(previewJson.preview.valid, true);
      assert.equal(previewJson.preview.moduleId, 'demo-knowledge');
      assert.equal(previewJson.preview.direction, 'knowledge');
      assert.equal(previewJson.preview.targetService, 'main');
      assert.deepEqual(previewJson.preview.provides, ['knowledge.demo@1']);
      assert.equal(existsSync(join(pluginsDir, 'demo-knowledge', 'manifest.json')), false);

      const installRes = await fetch(`http://127.0.0.1:${server.port}/api/modules/upload`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ files: uploadFiles, confirm: true }),
      });
      const installJson = await installRes.json() as { installed: boolean; module: { manifest: { id: string }; status: string } };
      assert.equal(installRes.status, 200);
      assert.equal(installJson.installed, true);
      assert.equal(installJson.module.manifest.id, 'demo-knowledge');
      assert.equal(installJson.module.status, 'running');
      assert.equal(existsSync(join(pluginsDir, 'demo-knowledge', 'manifest.json')), true);

      // 4. GET /api/modules, GET /api/modules/:id, GET /api/directions/knowledge/modules
      const listRes = await fetch(`http://127.0.0.1:${server.port}/api/modules`);
      const listJson = await listRes.json() as { modules: Array<{ manifest: { id: string }; direction?: string; targetService?: string }> };
      assert.equal(listJson.modules.length, 1);
      assert.equal(listJson.modules[0]?.direction, 'knowledge');
      assert.equal(listJson.modules[0]?.targetService, 'main');

      const dirKnowledgeRes = await fetch(`http://127.0.0.1:${server.port}/api/directions/knowledge/modules`);
      const dirKnowledgeJson = await dirKnowledgeRes.json() as { count: number; modules: Array<{ manifest: { id: string } }> };
      assert.equal(dirKnowledgeJson.count, 1);
      assert.equal(dirKnowledgeJson.modules[0]?.manifest.id, 'demo-knowledge');

      const detailRes = await fetch(`http://127.0.0.1:${server.port}/api/modules/demo-knowledge`);
      assert.equal(detailRes.status, 200);
      const detailJson = await detailRes.json() as { manifest: { id: string }; capabilities: Array<{ address: string }> };
      assert.equal(detailJson.capabilities[0]?.address, 'knowledge.demo@1');

      // Invoke capability provided by uploaded plugin
      const invokeRes = await fetch(`http://127.0.0.1:${server.port}/api/capabilities/invoke`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ requestId: 'd9-inv', address: 'knowledge.demo@1', payload: { q: 'hi' } }),
      });
      const invokeJson = await invokeRes.json() as { ok: boolean; data: { answer: string; payload: { q: string } } };
      assert.equal(invokeJson.ok, true);
      assert.deepEqual(invokeJson.data, { answer: 'ok', payload: { q: 'hi' } });

      // 5. Stop -> Start -> Reload -> Delete
      const stopRes = await fetch(`http://127.0.0.1:${server.port}/api/modules/demo-knowledge/stop`, { method: 'POST', body: '{}' });
      assert.deepEqual(await stopRes.json(), { ok: true, status: 'stopped' });

      const startRes = await fetch(`http://127.0.0.1:${server.port}/api/modules/demo-knowledge/start`, { method: 'POST', body: '{}' });
      assert.deepEqual(await startRes.json(), { ok: true, status: 'running' });

      const reloadRes = await fetch(`http://127.0.0.1:${server.port}/api/modules/demo-knowledge/reload`, { method: 'POST', body: '{}' });
      assert.deepEqual(await reloadRes.json(), { ok: true, status: 'running' });

      const delRes = await fetch(`http://127.0.0.1:${server.port}/api/modules/demo-knowledge`, { method: 'DELETE' });
      assert.deepEqual(await delRes.json(), { ok: true, deleted: true });
      assert.equal(existsSync(join(pluginsDir, 'demo-knowledge')), false);
      assert.equal((await fetch(`http://127.0.0.1:${server.port}/api/modules/demo-knowledge`)).status, 404);
    } finally {
      watcher.stop();
      await server.close();
      await host.stop();
    }
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('Main read-only diagnostics endpoints expose process telemetry, logs, breakers, and communication traces', async () => {
  const api = new SyncApi();
  api.register({ contractName: 'diag.echo', action: 'ping', apiVersion: '1.0.0', handle: () => 'pong' });
  const events = new EventBus();
  const capabilities = new CapabilityRegistry();
  capabilities.register({ address: 'diag.sample@1', contract: 'contracts/diag.sample@1', providerModule: 'sample.mod', status: 'active' });
  capabilities.registerHandler('diag.sample@1', 'sample.mod', () => ({ ok: true }));

  const { createBuilderServer } = await import('../../servers/builder/server.js');
  const builder = await createBuilderServer({ port: 0, host: '127.0.0.1', eventBus: events });

  const main = await createMainServer({
    port: 0,
    builderPort: builder.port,
    runtimePort: 0,
    registry: new ModuleRegistry(),
    capabilities,
    syncApi: api,
    eventBus: events,
    statusTimeoutMs: 100,
    getPreviewTelemetry: () => ({
      service: 'preview-proxy',
      port: 3130,
      targetPort: 3101,
      host: '127.0.0.1',
      pid: process.pid,
      startedAt: new Date().toISOString(),
      uptimeMs: 1200,
      incomingRequests: 5,
      outgoingRequests: 5,
      errors: 0,
      outgoingErrors: 0,
      memoryRssBytes: 1024,
      heapUsedBytes: 512,
    }),
  });

  try {
    // Trigger sync API, capability invoke, and event publication for communication trace
    await fetch(`http://127.0.0.1:${main.port}/api/sync`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ requestId: 'req-c1', contractName: 'diag.echo', apiVersion: '1.0.0', action: 'ping', payload: null, trace: { correlationId: 'corr-comm-1' } }),
    });
    await fetch(`http://127.0.0.1:${main.port}/api/capabilities/invoke`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ requestId: 'req-c2', address: 'diag.sample@1', payload: {}, correlationId: 'corr-comm-2' }),
    });
    await fetch(`http://127.0.0.1:${main.port}/api/events`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ eventId: 'evt-c1', eventName: 'diag.pinged', contractVersion: '1.0.0', timestamp: new Date().toISOString(), sourceModuleId: 'sample.mod', correlationId: 'corr-comm-3', payload: {} }),
    });

    const procSelfRes = await fetch(`http://127.0.0.1:${main.port}/process`);
    assert.equal(procSelfRes.status, 200);
    const procSelf = await procSelfRes.json() as { service: string; pid: number; incomingRequests: number };
    assert.equal(procSelf.service, 'main');
    assert.equal(procSelf.pid, process.pid);
    assert.ok(procSelf.incomingRequests >= 1);

    const procsRes = await fetch(`http://127.0.0.1:${main.port}/api/diagnostics/processes`);
    assert.equal(procsRes.status, 200);
    const procsJson = await procsRes.json() as {
      processes: Array<{ service: string; status: string; pid: number | null; circuitBreaker: string }>;
    };
    const mainProc = procsJson.processes.find(p => p.service === 'main');
    const builderProc = procsJson.processes.find(p => p.service === 'builder');
    const runtimeProc = procsJson.processes.find(p => p.service === 'runtime');
    const previewProc = procsJson.processes.find(p => p.service === 'preview-proxy');
    assert.equal(mainProc?.status, 'online');
    assert.equal(builderProc?.status, 'online');
    assert.equal(builderProc?.pid, process.pid);
    assert.equal(runtimeProc?.status, 'offline');
    assert.equal(runtimeProc?.pid, null);
    assert.equal(previewProc?.status, 'online');

    const logsRes = await fetch(`http://127.0.0.1:${main.port}/api/diagnostics/logs`);
    assert.equal(logsRes.status, 200);
    const logsJson = await logsRes.json() as {
      logs: Array<{ action: string }>;
      breakers: { hub: string; builder: string; runtime: string };
      launchPlan: unknown;
    };
    assert.ok(Array.isArray(logsJson.logs));
    assert.equal(logsJson.breakers.builder, 'closed');
    assert.equal(logsJson.launchPlan, null);

    const commsRes = await fetch(`http://127.0.0.1:${main.port}/api/diagnostics/communications`);
    assert.equal(commsRes.status, 200);
    const commsJson = await commsRes.json() as {
      entries: Array<{ mechanism: string; operation: string; correlationId?: string }>;
    };
    assert.ok(commsJson.entries.some(e => e.mechanism === 'sync_api' && e.correlationId === 'corr-comm-1'));
    assert.ok(commsJson.entries.some(e => e.mechanism === 'capability_invoke' && e.correlationId === 'corr-comm-2'));
    assert.ok(commsJson.entries.some(e => e.mechanism === 'event_bus' && e.operation === 'diag.pinged'));
  } finally {
    await main.close();
    await builder.close();
  }
});

test('POST /api/modules/:id/reload restarts built-in modules safely without unregistering them', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'onecore-builtin-reload-'));
  try {
    const emptyManifestsDir = join(dir, 'manifests');
    await mkdir(emptyManifestsDir, { recursive: true });
    const eventBus = new EventBus();
    const directionRegistry = new DirectionRegistry();
    const ecosystem = createEcosystemAdapters();
    const host = new BootstrapHost(
      {
        manifestsDirectory: emptyManifestsDir,
        additionalManifestDirectories: [resolve('modules', 'skills')],
        pluginsDirectory: resolve('modules'),
        autoStart: true,
        ports: { hub: 3100, mainServer: 3101, builder: 3102, runtime: 3103 },
      },
      { skills: ecosystem.adapters.skills! },
      { events: eventBus, directionRegistry },
    );
    await host.run();

    const watcher = new ModuleWatcher({
      modulesDirectory: resolve('modules'),
      host,
      directionRegistry,
      autoStart: true,
    });
    const server = await createMainServer({
      port: 0,
      builderPort: 0,
      runtimePort: 0,
      registry: host.registry,
      capabilities: host.capabilities,
      healthAggregator: host.healthAggregator,
      syncApi: new SyncApi(),
      eventBus,
      hostInstance: host,
      directionRegistry,
      watcher,
      pluginsDirectory: resolve('modules'),
    });

    try {
      const reloadRes = await fetch(`http://127.0.0.1:${server.port}/api/modules/skills/reload`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({}),
      });
      assert.equal(reloadRes.status, 200);
      const reloadJson = await reloadRes.json() as { ok: boolean; status: string };
      assert.equal(reloadJson.ok, true);
      assert.equal(reloadJson.status, 'running');
      assert.equal(host.registry.get('skills')?.status, 'running');
    } finally {
      watcher.stop();
      await server.close();
      await host.stop();
    }
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('ModuleWatcher.reloadModule preserves running plugin when replacement fails to load', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'onecore-safe-reload-'));
  try {
    const emptyManifestsDir = join(dir, 'manifests');
    const pluginsDir = join(dir, 'plugins');
    const pluginDir = join(pluginsDir, 'safe.demo');
    await mkdir(emptyManifestsDir, { recursive: true });
    await mkdir(join(pluginDir, 'src'), { recursive: true });
    await writeFile(join(pluginDir, 'manifest.json'), JSON.stringify({
      id: 'safe.demo',
      name: 'Safe Demo',
      description: 'Test plugin for safe reload',
      version: '1.0.0',
      apiVersion: '1.0.0',
      provides: [{ name: 'safe.demo', version: '1.0.0' }],
      requires: [],
      permissions: ['capabilities.invoke'],
      resources: { memoryMb: 32, isolation: 'shared' },
    }));
    await writeFile(
      join(pluginDir, 'src', 'index.mjs'),
      'export function createAdapter(){return{async init(ctx){ctx.capabilities.registerHandler("safe.demo@1","safe.demo",async()=>({ok:true}));return{ok:true};},async start(){return{ok:true};},async stop(){return{ok:true};},async health(){return{state:"healthy",checkedAt:new Date().toISOString()};}};}',
    );

    const eventBus = new EventBus();
    const directionRegistry = new DirectionRegistry();
    const host = new BootstrapHost(
      { manifestsDirectory: emptyManifestsDir, pluginsDirectory: pluginsDir, autoStart: true, ports: { hub: 3100, mainServer: 3101, builder: 3102, runtime: 3103 } },
      {},
      { events: eventBus, directionRegistry },
    );
    await host.run();

    const watcher = new ModuleWatcher({ modulesDirectory: pluginsDir, host, directionRegistry, autoStart: true });
    const summary = await watcher.scan();
    assert.equal(summary.registered.length, 1);
    assert.equal(host.registry.get('safe.demo')?.status, 'running');

    // Break the entry file and attempt reload; existing running module must remain registered and running.
    await rm(join(pluginDir, 'src', 'index.mjs'));
    await assert.rejects(() => watcher.reloadModule('safe.demo'));
    assert.equal(host.registry.get('safe.demo')?.status, 'running');
    await host.stop();
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('chatPageHtml exposes large overlay modals for all 9 left-menu items with valid embedded JS', () => {
  const html = chatPageHtml();
  assert.ok(html.includes('id="wsm-backdrop"'));
  for (const key of ['context', 'providers', 'models', 'agents', 'integrations', 'settings', 'modules', 'system', 'journal']) {
    assert.ok(html.includes(`${key}: {`), `missing OVERLAY_META entry for ${key}`);
  }
  const scriptMatch = /<script>([\s\S]*?)<\/script>/.exec(html);
  const scriptBody = scriptMatch?.[1];
  if (typeof scriptBody !== 'string' || scriptBody.length === 0) {
    throw new Error('embedded script not found');
  }
  assert.doesNotThrow(() => new Function(scriptBody));
});
