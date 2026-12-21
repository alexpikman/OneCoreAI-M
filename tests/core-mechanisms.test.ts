import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  BootstrapHost,
  CapabilityRegistry,
  CapabilityUnavailableError,
  CircuitBreaker,
  ConfigProvider,
  EventBus,
  FileStatePersistence,
  HealthAggregator,
  ModuleRegistry,
  PolicyGate,
  ProcessIsolatedAdapter,
  StateStore,
  SyncApi,
  WorkerIsolatedAdapter,
  planModuleLaunch,
  runWithBoundary,
  validateManifest,
} from '../core/index.js';
import type { LifecycleAdapter } from '../core/lifecycle/dependency-plan.js';
import type { ModuleManifest } from '../core/types.js';
import { readdir } from 'node:fs/promises';
import { HubSessionStore } from '../servers/hub/store.js';
import { createMainServer } from '../servers/main/server.js';

function manifest(overrides: Partial<ModuleManifest> & Pick<ModuleManifest, 'id'>): ModuleManifest {
  return {
    version: '1.0.0',
    apiVersion: '1.0.0',
    name: overrides.id,
    description: 'Mechanism test fixture',
    dependencies: [],
    provides: [],
    consumes: [],
    publishes: [],
    subscribes: [],
    permissions: [],
    resources: { memoryMb: 32, worker: false, isolation: 'shared' },
    ...overrides,
  };
}

test('CapabilityRegistry enforces address format, multi-provider priority, and unavailable errors', () => {
  const registry = new CapabilityRegistry();
  assert.throws(() => registry.register({
    address: 'bad_address',
    contract: 'contracts/bad@1',
    providerModule: 'mod.bad',
  }), /Invalid capability address/);

  assert.throws(() => registry.resolve('sample.missing@1'), CapabilityUnavailableError);
  registry.register({ address: 'sample.op@1', contract: 'contracts/sample.op@1', providerModule: 'mod.low', priority: 1 });
  registry.register({ address: 'sample.op@1', contract: 'contracts/sample.op@1', providerModule: 'mod.high', priority: 10 });
  assert.equal(registry.resolve('sample.op@1').providerModule, 'mod.high');

  registry.markUnavailable('sample.op@1', 'maintenance', 'mod.high');
  assert.equal(registry.resolve('sample.op@1').providerModule, 'mod.low');
  registry.markUnavailable('sample.op@1', 'offline', 'mod.low');
  assert.throws(() => registry.resolve('sample.op@1'), CapabilityUnavailableError);
});

test('planModuleLaunch marks missing required dependencies as failed and optional as degraded', () => {
  const plan = planModuleLaunch([
    manifest({ id: 'mod.base', dependencies: [] }),
    manifest({
      id: 'mod.optional-user',
      dependencies: [
        { id: 'mod.base', version: '^1.0.0' },
        { id: 'mod.missing-opt', version: '^1.0.0', optional: true },
      ],
    }),
    manifest({
      id: 'mod.required-user',
      dependencies: [{ id: 'mod.missing-req', version: '^1.0.0' }],
    }),
    manifest({
      id: 'mod.downstream',
      dependencies: [{ id: 'mod.required-user', version: '^1.0.0' }],
    }),
  ]);

  assert.equal(plan.statuses.get('mod.base'), 'ready');
  assert.equal(plan.statuses.get('mod.optional-user'), 'degraded');
  assert.equal(plan.statuses.get('mod.required-user'), 'failed');
  assert.equal(plan.statuses.get('mod.downstream'), 'failed');
  assert.deepEqual(plan.order.map(m => m.id), ['mod.base', 'mod.optional-user']);
});

test('CircuitBreaker limits half-open concurrency and runWithBoundary aborts timed-out operations', async () => {
  const breaker = new CircuitBreaker({ failureThreshold: 2, resetTimeoutMs: 20, halfOpenMaxInFlight: 1 });
  let aborted = false;

  const fail1 = await runWithBoundary(() => { throw new Error('boom'); }, { target: 'svc.a', breaker });
  assert.equal(fail1.ok, false);
  assert.equal(breaker.getState(), 'closed');

  const fail2 = await runWithBoundary(signal => new Promise((_resolve, reject) => {
    signal.addEventListener('abort', () => { aborted = true; reject(new Error('aborted')); });
  }), { target: 'svc.a', timeoutMs: 10, breaker });
  assert.equal(fail2.ok, false);
  if (!fail2.ok) assert.equal(fail2.error.code, 'TIMEOUT');
  assert.equal(aborted, true);
  assert.equal(breaker.getState(), 'open');

  // Wait for half-open transition and confirm only one probe is admitted at a time.
  await new Promise(resolve => setTimeout(resolve, 25));
  assert.equal(breaker.acquire(), true);
  assert.equal(breaker.acquire(), false);
  breaker.recordSuccess();
  assert.equal(breaker.getState(), 'closed');
});

test('BootstrapHost uses planModuleLaunch, rolls back failed startups, and supports recover()', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'onecore-host-'));
  let alphaStopped = 0;
  let recoveredWith: unknown;

  try {
    await writeFile(join(dir, 'a.json'), JSON.stringify(manifest({
      id: 'mod.alpha',
      provides: [{ name: 'sample.alpha', version: '1.0.0' }],
    })));
    await writeFile(join(dir, 'b.json'), JSON.stringify(manifest({
      id: 'mod.beta',
      dependencies: [{ id: 'mod.alpha', version: '^1.0.0' }],
    })));

    const alphaAdapter: LifecycleAdapter = {
      init: ctx => { ctx.state?.set('checkpoint', 7); return { ok: true }; },
      start: () => ({ ok: true }),
      stop: () => { alphaStopped += 1; return { ok: true }; },
      health: () => ({ state: 'healthy', checkedAt: new Date().toISOString() }),
      recover: state => { recoveredWith = state; return { ok: true }; },
    };

    const failingBeta: LifecycleAdapter = {
      init: () => ({ ok: true }),
      start: () => ({ ok: false, error: 'beta crashed' }),
      stop: () => ({ ok: true }),
      health: () => ({ state: 'unhealthy', checkedAt: new Date().toISOString() }),
    };

    const host = new BootstrapHost(
      { manifestsDirectory: dir, autoStart: true, ports: { hub: 3100, mainServer: 3101, builder: 3102, runtime: 3103 } },
      { 'mod.alpha': alphaAdapter, 'mod.beta': failingBeta },
    );

    await assert.rejects(() => host.run(), /mod\.beta/);
    assert.equal(alphaStopped, 1);
    assert.equal(host.registry.get('mod.alpha')?.status, 'stopped');
    assert.equal(host.registry.get('mod.beta')?.status, 'failed');
    assert.throws(() => host.capabilities.resolve('sample.alpha@1'), CapabilityUnavailableError);

    const recovered = await host.recover('mod.alpha');
    assert.equal(recovered, true);
    assert.deepEqual(recoveredWith, { checkpoint: 7 });
    assert.equal(host.registry.get('mod.alpha')?.status, 'running');
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('ConfigProvider and StateStore isolate namespaces and separate secrets', () => {
  const config = new ConfigProvider();
  config.set('mod.alpha', { retries: 3 }, raw => {
    const record = raw as { retries?: unknown };
    if (typeof record.retries !== 'number') throw new Error('retries must be number');
    return { retries: record.retries };
  });
  config.setSecret('mod.alpha', 'token', 'secret-value');
  assert.deepEqual(config.get('mod.alpha'), { retries: 3 });
  assert.equal('token' in (config.get('mod.alpha') ?? {}), false);
  assert.equal(config.getSecret('mod.alpha', 'token'), 'secret-value');
  assert.equal(config.getSecret('mod.beta', 'token'), undefined);

  const state = new StateStore();
  const alpha = state.forModule('mod.alpha');
  const beta = state.forModule('mod.beta');
  alpha.set('cursor', 42);
  assert.equal(beta.get('cursor'), undefined);
  assert.equal(alpha.get('cursor'), 42);
});

test('SyncApi enforces PolicyGate and records metrics in HealthAggregator', async () => {
  const capabilities = new CapabilityRegistry();
  const healthAggregator = new HealthAggregator(capabilities);
  const policyGate = new PolicyGate({
    check: request => ({ allowed: request.principal.id === 'allowed-user', reason: 'policy checked' }),
  });
  const api = new SyncApi({ policyGate, healthAggregator });
  api.register({ contractName: 'sample.secure', action: 'run', apiVersion: '1.0.0', handle: () => 'done' });

  const denied = await api.execute({
    requestId: 'p-1', contractName: 'sample.secure', apiVersion: '1.0.0', action: 'run',
    callerId: 'blocked-user', payload: null,
  });
  assert.equal(denied.ok, false);
  if (!denied.ok) assert.equal(denied.error.code, 'FORBIDDEN');

  const allowed = await api.execute({
    requestId: 'p-2', contractName: 'sample.secure', apiVersion: '1.0.0', action: 'run',
    callerId: 'allowed-user', payload: null,
  });
  assert.equal(allowed.ok, true);
  assert.equal(healthAggregator.getMetrics('sample.secure').invocations, 1);
});

test('Main exposes /api/capabilities, /api/capabilities/invoke, and /api/diagnostics/health', async () => {
  const registry = new ModuleRegistry();
  const capabilities = new CapabilityRegistry();
  const healthAggregator = new HealthAggregator(capabilities);
  const sample = manifest({
    id: 'sample.worker',
    provides: [{ name: 'sample.task', version: '1.0.0' }],
  });
  registry.register(sample);
  registry.updateStatus('sample.worker', 'running');
  capabilities.registerFromManifest(sample, 'active');
  capabilities.registerHandler('sample.task@1', 'sample.worker', payload => ({ handled: payload }));

  const main = await createMainServer({
    port: 0,
    builderPort: 1,
    runtimePort: 1,
    registry,
    capabilities,
    healthAggregator,
    syncApi: new SyncApi(),
    eventBus: new EventBus(),
    statusTimeoutMs: 25,
  });

  try {
    const capsRes = await fetch(`http://127.0.0.1:${main.port}/api/capabilities?status=active`);
    const capsJson = await capsRes.json() as { count: number; capabilities: Array<{ address: string }> };
    assert.equal(capsRes.status, 200);
    assert.equal(capsJson.count, 1);
    assert.equal(capsJson.capabilities[0]?.address, 'sample.task@1');

    const invokeRes = await fetch(`http://127.0.0.1:${main.port}/api/capabilities/invoke`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ requestId: 'inv-1', address: 'sample.task@1', payload: { x: 42 }, correlationId: 'corr-1' }),
    });
    const invokeJson = await invokeRes.json() as { ok: boolean; data: { handled: { x: number } } };
    assert.equal(invokeJson.ok, true);
    assert.deepEqual(invokeJson.data, { handled: { x: 42 } });

    const healthRes = await fetch(`http://127.0.0.1:${main.port}/api/diagnostics/health`);
    const healthJson = await healthRes.json() as { capabilities: { active: unknown[] }; modules: Array<{ metrics: { invocations: number } }> };
    assert.equal(healthRes.status, 200);
    assert.equal(healthJson.capabilities.active.length, 1);
    assert.equal(healthJson.modules[0]?.metrics.invocations, 1);
  } finally {
    await main.close();
  }
});

test('BootstrapHost periodic health monitor updates status and stops cleanly', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'onecore-monitor-'));
  let checks = 0;
  let state: 'healthy' | 'degraded' = 'healthy';

  try {
    await writeFile(join(dir, 'a.json'), JSON.stringify(manifest({
      id: 'mod.watched',
      provides: [{ name: 'sample.watch', version: '1.0.0' }],
    })));

    const adapter: LifecycleAdapter = {
      init: () => ({ ok: true }),
      start: () => ({ ok: true }),
      stop: () => ({ ok: true }),
      health: () => {
        checks += 1;
        return { state, checkedAt: new Date().toISOString() };
      },
    };

    const host = new BootstrapHost(
      { manifestsDirectory: dir, autoStart: true, ports: { hub: 3100, mainServer: 3101, builder: 3102, runtime: 3103 } },
      { 'mod.watched': adapter },
    );

    await host.run();
    assert.equal(host.registry.get('mod.watched')?.status, 'running');

    state = 'degraded';
    host.startHealthMonitor(15);
    await new Promise(resolve => setTimeout(resolve, 60));

    assert.equal(host.registry.get('mod.watched')?.status, 'degraded');
    const checksBeforeStop = checks;
    assert.ok(checksBeforeStop >= 2);

    await host.stop();
    await new Promise(resolve => setTimeout(resolve, 40));
    assert.equal(checks, checksBeforeStop);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('PolicyGate cannot be bypassed by omitting principal or callerId', async () => {
  const seenPrincipals: string[] = [];
  const policyGate = new PolicyGate({
    check: request => {
      seenPrincipals.push(request.principal.id);
      return { allowed: request.principal.id === 'trusted', reason: 'policy check' };
    },
  });

  const registry = new ModuleRegistry();
  const capabilities = new CapabilityRegistry();
  const sample = manifest({
    id: 'sample.guarded',
    provides: [{ name: 'sample.guarded', version: '1.0.0' }],
  });
  registry.register(sample);
  registry.updateStatus('sample.guarded', 'running');
  capabilities.registerFromManifest(sample, 'active');
  capabilities.registerHandler('sample.guarded@1', 'sample.guarded', () => 'secret-result');

  // Direct CapabilityRegistry.invoke() without principal must still invoke PolicyGate as anonymous.
  const directDenied = await capabilities.invoke('sample.guarded@1', null, { policyGate });
  assert.equal(directDenied.ok, false);
  if (!directDenied.ok) assert.equal(directDenied.error.code, 'FORBIDDEN');
  assert.deepEqual(seenPrincipals, ['anonymous']);

  const main = await createMainServer({
    port: 0,
    builderPort: 1,
    runtimePort: 1,
    registry,
    capabilities,
    policyGate,
    syncApi: new SyncApi(),
    eventBus: new EventBus(),
  });
  try {
    // Missing callerId on HTTP API must still run PolicyGate and be rejected.
    const resNoCaller = await fetch(`http://127.0.0.1:${main.port}/api/capabilities/invoke`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ requestId: 'no-caller', address: 'sample.guarded@1', payload: null }),
    });
    const jsonNoCaller = await resNoCaller.json() as { ok: boolean; error: { code: string } };
    assert.equal(jsonNoCaller.ok, false);
    assert.equal(jsonNoCaller.error.code, 'FORBIDDEN');

    const resTrusted = await fetch(`http://127.0.0.1:${main.port}/api/capabilities/invoke`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ requestId: 'trusted-1', address: 'sample.guarded@1', callerId: 'trusted', payload: null }),
    });
    const jsonTrusted = await resTrusted.json() as { ok: boolean; data: string };
    assert.equal(jsonTrusted.ok, true);
    assert.equal(jsonTrusted.data, 'secret-result');
  } finally {
    await main.close();
  }
});

test('BootstrapHost rolls back initialized adapter on start failure and stops remaining modules on stop error', async () => {
  const dir1 = await mkdtemp(join(tmpdir(), 'onecore-init-rb-'));
  let failingStopped = 0;
  try {
    await writeFile(join(dir1, 'only.json'), JSON.stringify(manifest({ id: 'mod.init-fail' })));
    const adapter: LifecycleAdapter = {
      init: () => ({ ok: true }),
      start: () => ({ ok: false, error: 'start boom' }),
      stop: () => { failingStopped += 1; return { ok: true }; },
      health: () => ({ state: 'unhealthy', checkedAt: new Date().toISOString() }),
    };
    const host = new BootstrapHost(
      { manifestsDirectory: dir1, autoStart: true, ports: { hub: 3100, mainServer: 3101, builder: 3102, runtime: 3103 } },
      { 'mod.init-fail': adapter },
    );
    await assert.rejects(() => host.run(), /mod\.init-fail/);
    assert.equal(failingStopped, 1);
  } finally {
    await rm(dir1, { recursive: true, force: true });
  }

  const dir2 = await mkdtemp(join(tmpdir(), 'onecore-nonblock-stop-'));
  const stopped: string[] = [];
  try {
    await writeFile(join(dir2, 'a.json'), JSON.stringify(manifest({ id: 'mod.first' })));
    await writeFile(join(dir2, 'b.json'), JSON.stringify(manifest({
      id: 'mod.second',
      dependencies: [{ id: 'mod.first', version: '^1.0.0' }],
    })));
    const first: LifecycleAdapter = {
      init: () => ({ ok: true }),
      start: () => ({ ok: true }),
      stop: () => { stopped.push('mod.first'); return { ok: true }; },
      health: () => ({ state: 'healthy', checkedAt: new Date().toISOString() }),
    };
    const second: LifecycleAdapter = {
      init: () => ({ ok: true }),
      start: () => ({ ok: true }),
      stop: () => { stopped.push('mod.second'); return { ok: false, error: 'stop boom' }; },
      health: () => ({ state: 'healthy', checkedAt: new Date().toISOString() }),
    };
    const host = new BootstrapHost(
      { manifestsDirectory: dir2, autoStart: true, ports: { hub: 3100, mainServer: 3101, builder: 3102, runtime: 3103 } },
      { 'mod.first': first, 'mod.second': second },
    );
    await host.run();
    await assert.rejects(() => host.stop(), /mod\.second/);
    assert.deepEqual(stopped, ['mod.second', 'mod.first']);
    assert.equal(host.registry.get('mod.first')?.status, 'stopped');
    assert.equal(host.registry.get('mod.second')?.status, 'failed');
  } finally {
    await rm(dir2, { recursive: true, force: true });
  }
});

test('Anonymous principal is allowed only when PolicyEvaluator explicitly allows it, and default PolicyGate denies', async () => {
  const registry = new ModuleRegistry();
  const capabilities = new CapabilityRegistry();
  const sample = manifest({
    id: 'sample.anon',
    provides: [{ name: 'sample.anon', version: '1.0.0' }],
  });
  registry.register(sample);
  registry.updateStatus('sample.anon', 'running');
  capabilities.registerFromManifest(sample, 'active');
  capabilities.registerHandler('sample.anon@1', 'sample.anon', () => 'public-ok');

  // Default PolicyGate (no evaluator) denies anonymous invocation.
  const defaultGate = new PolicyGate();
  const defaultDenied = await capabilities.invoke('sample.anon@1', null, { policyGate: defaultGate });
  assert.equal(defaultDenied.ok, false);
  if (!defaultDenied.ok) assert.equal(defaultDenied.error.code, 'FORBIDDEN');

  // Explicit allow for anonymous principal passes.
  const seen: Array<{ id: string; authenticated: boolean }> = [];
  const allowAnonGate = new PolicyGate({
    check: request => {
      seen.push({ id: request.principal.id, authenticated: request.principal.authenticated });
      return { allowed: request.principal.id === 'anonymous' && request.principal.authenticated === false, reason: 'explicit anon allow' };
    },
  });
  const allowed = await capabilities.invoke('sample.anon@1', null, { policyGate: allowAnonGate });
  assert.equal(allowed.ok, true);
  if (allowed.ok) assert.equal(allowed.value, 'public-ok');
  assert.deepEqual(seen, [{ id: 'anonymous', authenticated: false }]);
});

test('BootstrapHost checkHealth() attempts recover() on unhealthy state across all three branches', async () => {
  // 1. unhealthy + successful recover() -> running
  const dirOk = await mkdtemp(join(tmpdir(), 'onecore-rec-ok-'));
  try {
    await writeFile(join(dirOk, 'a.json'), JSON.stringify(manifest({
      id: 'mod.heal',
      provides: [{ name: 'sample.heal', version: '1.0.0' }],
    })));
    let state: 'healthy' | 'unhealthy' = 'healthy';
    let recoverCalls = 0;
    const adapter: LifecycleAdapter = {
      init: () => ({ ok: true }),
      start: () => ({ ok: true }),
      stop: () => ({ ok: true }),
      health: () => ({ state, checkedAt: new Date().toISOString() }),
      recover: () => { recoverCalls += 1; state = 'healthy'; return { ok: true }; },
    };
    const host = new BootstrapHost(
      { manifestsDirectory: dirOk, autoStart: true, ports: { hub: 3100, mainServer: 3101, builder: 3102, runtime: 3103 } },
      { 'mod.heal': adapter },
    );
    await host.run();
    state = 'unhealthy';
    await host.checkHealth();
    assert.equal(recoverCalls, 1);
    assert.equal(host.registry.get('mod.heal')?.status, 'running');
    assert.equal(host.capabilities.resolve('sample.heal@1').status, 'active');
  } finally {
    await rm(dirOk, { recursive: true, force: true });
  }

  // 2. unhealthy + no recover() -> failed, capability unavailable
  const dirNo = await mkdtemp(join(tmpdir(), 'onecore-rec-no-'));
  try {
    await writeFile(join(dirNo, 'a.json'), JSON.stringify(manifest({
      id: 'mod.noheal',
      provides: [{ name: 'sample.noheal', version: '1.0.0' }],
    })));
    let state: 'healthy' | 'unhealthy' = 'healthy';
    const adapter: LifecycleAdapter = {
      init: () => ({ ok: true }),
      start: () => ({ ok: true }),
      stop: () => ({ ok: true }),
      health: () => ({ state, checkedAt: new Date().toISOString() }),
    };
    const host = new BootstrapHost(
      { manifestsDirectory: dirNo, autoStart: true, ports: { hub: 3100, mainServer: 3101, builder: 3102, runtime: 3103 } },
      { 'mod.noheal': adapter },
    );
    await host.run();
    state = 'unhealthy';
    await host.checkHealth();
    assert.equal(host.registry.get('mod.noheal')?.status, 'failed');
    assert.throws(() => host.capabilities.resolve('sample.noheal@1'), CapabilityUnavailableError);
  } finally {
    await rm(dirNo, { recursive: true, force: true });
  }

  // 3. unhealthy + failing recover() -> failed, capability unavailable
  const dirFail = await mkdtemp(join(tmpdir(), 'onecore-rec-fail-'));
  try {
    await writeFile(join(dirFail, 'a.json'), JSON.stringify(manifest({
      id: 'mod.failheal',
      provides: [{ name: 'sample.failheal', version: '1.0.0' }],
    })));
    let state: 'healthy' | 'unhealthy' = 'healthy';
    const adapter: LifecycleAdapter = {
      init: () => ({ ok: true }),
      start: () => ({ ok: true }),
      stop: () => ({ ok: true }),
      health: () => ({ state, checkedAt: new Date().toISOString() }),
      recover: () => ({ ok: false, error: 'cannot recover' }),
    };
    const host = new BootstrapHost(
      { manifestsDirectory: dirFail, autoStart: true, ports: { hub: 3100, mainServer: 3101, builder: 3102, runtime: 3103 } },
      { 'mod.failheal': adapter },
    );
    await host.run();
    state = 'unhealthy';
    await host.checkHealth();
    assert.equal(host.registry.get('mod.failheal')?.status, 'failed');
    assert.throws(() => host.capabilities.resolve('sample.failheal@1'), CapabilityUnavailableError);
  } finally {
    await rm(dirFail, { recursive: true, force: true });
  }
});

test('BootstrapHost isolates worker modules, enforces memory limits, handles crashes without killing host, and recovers', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'onecore-worker-iso-'));
  try {
    await writeFile(join(dir, 'worker.json'), JSON.stringify(manifest({
      id: 'mod.worker',
      provides: [{ name: 'sample.worker', version: '1.0.0' }],
      resources: { memoryMb: 64, worker: true, isolation: 'worker' },
    })));
    const workerScript = `
      import { parentPort } from 'node:worker_threads';
      parentPort.on('message', (msg) => {
        if (msg.op === 'init' || msg.op === 'start' || msg.op === 'stop') {
          parentPort.postMessage({ id: msg.id, ok: true });
          return;
        }
        if (msg.op === 'health') {
          parentPort.postMessage({ id: msg.id, ok: true, value: { state: 'healthy', checkedAt: new Date().toISOString() } });
          return;
        }
        if (msg.op === 'invoke') {
          if (msg.payload && msg.payload.crash === true) {
            throw new Error('worker intentional crash');
          }
          parentPort.postMessage({ id: msg.id, ok: true, value: { echoed: msg.payload, isolated: 'worker' } });
        }
      });
    `;
    const entryPath = join(dir, 'worker-entry.mjs');
    await writeFile(entryPath, workerScript);

    const host = new BootstrapHost(
      { manifestsDirectory: dir, autoStart: true, ports: { hub: 3100, mainServer: 3101, builder: 3102, runtime: 3103 } },
      {},
      { isolatedEntries: { 'mod.worker': { entryPath, requestTimeoutMs: 3_000 } } },
    );

    await host.run();
    const adapter = host.getAdapter('mod.worker');
    if (!(adapter instanceof WorkerIsolatedAdapter)) {
      throw new Error('Expected WorkerIsolatedAdapter');
    }
    assert.equal(adapter.getMemoryLimitMb(), 64);
    assert.ok(typeof adapter.getThreadId() === 'number');
    assert.equal(host.registry.get('mod.worker')?.status, 'running');

    const okCall = await host.invokeCapability('sample.worker@1', { value: 7 });
    assert.equal(okCall.ok, true);
    if (okCall.ok) assert.deepEqual(okCall.value, { echoed: { value: 7 }, isolated: 'worker' });

    const crashCall = await host.invokeCapability('sample.worker@1', { crash: true });
    assert.equal(crashCall.ok, false);
    await new Promise(resolve => setTimeout(resolve, 100));
    assert.equal(host.registry.get('mod.worker')?.status, 'failed');
    assert.throws(() => host.capabilities.resolve('sample.worker@1'), CapabilityUnavailableError);

    const recovered = await host.recover('mod.worker');
    assert.equal(recovered, true);
    assert.equal(host.registry.get('mod.worker')?.status, 'running');
    assert.equal(host.capabilities.resolve('sample.worker@1').status, 'active');

    const afterRecover = await host.invokeCapability('sample.worker@1', { value: 99 });
    assert.equal(afterRecover.ok, true);
    if (afterRecover.ok) assert.deepEqual(afterRecover.value, { echoed: { value: 99 }, isolated: 'worker' });

    await host.stop();
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('BootstrapHost isolates child-process modules over IPC, survives crashes, and recovers', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'onecore-proc-iso-'));
  try {
    await writeFile(join(dir, 'proc.json'), JSON.stringify(manifest({
      id: 'mod.proc',
      provides: [{ name: 'sample.proc', version: '1.0.0' }],
      resources: { memoryMb: 64, worker: false, isolation: 'process' },
    })));
    const procScript = `
      process.on('message', (msg) => {
        if (msg.op === 'init' || msg.op === 'start' || msg.op === 'stop') {
          process.send({ id: msg.id, ok: true });
          return;
        }
        if (msg.op === 'health') {
          process.send({ id: msg.id, ok: true, value: { state: 'healthy', checkedAt: new Date().toISOString() } });
          return;
        }
        if (msg.op === 'invoke') {
          if (msg.payload && msg.payload.crash === true) {
            process.exit(1);
          }
          process.send({ id: msg.id, ok: true, value: { pid: process.pid, echoed: msg.payload } });
        }
      });
    `;
    const entryPath = join(dir, 'proc-entry.mjs');
    await writeFile(entryPath, procScript);

    const host = new BootstrapHost(
      { manifestsDirectory: dir, autoStart: true, ports: { hub: 3100, mainServer: 3101, builder: 3102, runtime: 3103 } },
      {},
      { isolatedEntries: { 'mod.proc': { entryPath, requestTimeoutMs: 3_000 } } },
    );

    await host.run();
    const adapter = host.getAdapter('mod.proc');
    if (!(adapter instanceof ProcessIsolatedAdapter)) {
      throw new Error('Expected ProcessIsolatedAdapter');
    }
    const childPid = adapter.getPid();
    assert.ok(typeof childPid === 'number' && childPid !== process.pid);

    const okCall = await host.invokeCapability('sample.proc@1', { value: 12 });
    assert.equal(okCall.ok, true);
    if (okCall.ok) assert.deepEqual(okCall.value, { pid: childPid, echoed: { value: 12 } });

    const crashCall = await host.invokeCapability('sample.proc@1', { crash: true });
    assert.equal(crashCall.ok, false);
    await new Promise(resolve => setTimeout(resolve, 100));
    assert.equal(host.registry.get('mod.proc')?.status, 'failed');
    assert.throws(() => host.capabilities.resolve('sample.proc@1'), CapabilityUnavailableError);

    const recovered = await host.recover('mod.proc');
    assert.equal(recovered, true);
    const newPid = adapter.getPid();
    assert.ok(typeof newPid === 'number' && newPid !== process.pid && newPid !== childPid);
    assert.equal(host.registry.get('mod.proc')?.status, 'running');

    const afterRecover = await host.invokeCapability('sample.proc@1', { value: 34 });
    assert.equal(afterRecover.ok, true);
    if (afterRecover.ok) assert.deepEqual(afterRecover.value, { pid: newPid, echoed: { value: 34 } });

    await host.stop();
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('StateStore with FileStatePersistence persists atomically and stays separate from HubSessionStore', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'onecore-state-persist-'));
  try {
    const stateFile = join(dir, 'core-state.json');
    const hubFile = join(dir, 'hub-sessions.json');

    const store1 = new StateStore({ persistence: new FileStatePersistence(stateFile) });
    store1.forModule('mod.alpha').set('cursor', 42);
    store1.forModule('mod.beta').set('flag', true);

    const hubStore = new HubSessionStore(hubFile);
    hubStore.createSession({ sessionId: 'sess-sep', agentId: 'a1', modelId: 'm1', goal: 'sep' });
    hubStore.close();

    // Reload from disk into a fresh StateStore instance.
    const store2 = new StateStore({ persistence: new FileStatePersistence(stateFile) });
    assert.equal(store2.get('mod.alpha', 'cursor'), 42);
    assert.equal(store2.get('mod.beta', 'flag'), true);
    assert.equal(store2.get('mod.alpha', 'flag'), undefined);

    const files = await readdir(dir);
    assert.ok(!files.some(name => name.endsWith('.tmp')), `stray temp files found: ${files.join(', ')}`);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('StateStore defaults to in-memory and does not persist across instances without FileStatePersistence (A.3)', () => {
  const first = new StateStore();
  first.forModule('mod.ephemeral').set('counter', 5);
  assert.equal(first.get('mod.ephemeral', 'counter'), 5);

  const second = new StateStore();
  assert.equal(second.get('mod.ephemeral', 'counter'), undefined);
});

test('ProcessIsolatedAdapter.stop() escalates to SIGKILL after stopTimeoutMs when child ignores SIGTERM (A.4)', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'onecore-sigkill-'));
  const warnings: string[] = [];
  try {
    const stubScript = `
      process.on('SIGTERM', () => { /* intentionally ignored */ });
      process.on('message', (msg) => {
        if (msg.op === 'init' || msg.op === 'start') {
          process.send({ id: msg.id, ok: true });
          return;
        }
        if (msg.op === 'stop') {
          // Intentionally hang without responding to trigger SIGKILL escalation.
          return;
        }
      });
    `;
    const entryPath = join(dir, 'stuck-child.mjs');
    await writeFile(entryPath, stubScript);

    const adapter = new ProcessIsolatedAdapter({
      entryPath,
      requestTimeoutMs: 120,
      stopTimeoutMs: 150,
      onWarn: (msg) => { warnings.push(msg); },
    });

    const dummyCtx = {
      moduleId: 'mod.stuck',
      state: new StateStore().forModule('mod.stuck'),
      capabilities: new CapabilityRegistry(),
      events: new EventBus(),
      policy: new PolicyGate(),
    };
    assert.equal((await adapter.init(dummyCtx)).ok, true);
    assert.equal((await adapter.start()).ok, true);

    const stopStarted = Date.now();
    const stopRes = await adapter.stop();
    const elapsed = Date.now() - stopStarted;
    assert.equal(stopRes.ok, true);
    assert.ok(elapsed >= 120, `expected stop to wait for SIGKILL escalation, got ${elapsed}ms`);
    assert.ok(warnings.some(w => w.includes('SIGKILL')), `expected SIGKILL warning log, got: ${JSON.stringify(warnings)}`);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('validateManifest warns when isolation is process and memoryMb is set (A.5)', () => {
  const originalWarn = console.warn;
  const warnings: string[] = [];
  console.warn = (...args: unknown[]) => { warnings.push(args.map(String).join(' ')); };
  try {
    validateManifest(manifest({
      id: 'mod.proc-warn',
      resources: { memoryMb: 128, worker: false, isolation: 'process' },
    }));
    assert.ok(
      warnings.some(w => w.includes('memoryMb') && w.includes('process')),
      `expected memoryMb warning for process isolation, got: ${JSON.stringify(warnings)}`,
    );
  } finally {
    console.warn = originalWarn;
  }
});
