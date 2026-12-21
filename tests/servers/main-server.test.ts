import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { CapabilityRegistry } from '../../core/capabilities/capability-registry.js';
import { EventBus } from '../../core/event-bus/event-bus.js';
import { PolicyGate } from '../../core/policy/contract.js';
import type { PolicyPrincipal } from '../../core/policy/contract.js';
import { ModuleRegistry } from '../../core/registry/module-registry.js';
import { SyncApi } from '../../core/sync-api/sync-api.js';
import { createSystemAdapters } from '../../servers/main/diagnostics-adapter.js';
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
  assert.deepEqual(Object.keys(adapters).sort(), ['journal', 'system.diagnostics']);
  const [mainEntry, allEntry] = await Promise.all([
    readFile('servers/main/index.ts', 'utf8'),
    readFile('servers/all.ts', 'utf8'),
  ]);
  assert.match(mainEntry, /createSystemAdapters\(\)/);
  assert.match(allEntry, /createSystemAdapters\(\)/);
});
