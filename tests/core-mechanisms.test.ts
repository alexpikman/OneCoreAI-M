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
  HealthAggregator,
  ModuleRegistry,
  PolicyGate,
  StateStore,
  SyncApi,
  planModuleLaunch,
  runWithBoundary,
} from '../core/index.js';
import type { LifecycleAdapter } from '../core/lifecycle/dependency-plan.js';
import type { ModuleManifest } from '../core/types.js';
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
