import test from 'node:test';
import assert from 'node:assert/strict';
import {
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

test('CapabilityRegistry enforces address format and explicit unavailable errors', () => {
  const registry = new CapabilityRegistry();
  assert.throws(() => registry.register({
    address: 'bad_address',
    contract: 'contracts/bad@1',
    providerModule: 'mod.bad',
  }), /Invalid capability address/);

  assert.throws(() => registry.resolve('sample.missing@1'), CapabilityUnavailableError);
  registry.register({ address: 'sample.op@1', contract: 'contracts/sample.op@1', providerModule: 'mod.one' });
  registry.markDegraded('sample.op@1', 'high latency');
  assert.equal(registry.resolve('sample.op@1').status, 'degraded');
  registry.markUnavailable('sample.op@1', 'maintenance');
  assert.throws(() => registry.resolve('sample.op@1'), /maintenance/);
});

test('planModuleLaunch marks missing required dependencies as failed and optional as degraded', () => {
  const plan = planModuleLaunch([
    manifest({
      id: 'mod.base',
      dependencies: [],
    }),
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

test('CircuitBreaker and runWithBoundary isolate failures and timeouts', async () => {
  const breaker = new CircuitBreaker({ failureThreshold: 2, resetTimeoutMs: 50 });

  const fail1 = await runWithBoundary(() => { throw new Error('boom'); }, { target: 'svc.a', breaker });
  assert.equal(fail1.ok, false);
  assert.equal(breaker.getState(), 'closed');

  const fail2 = await runWithBoundary(() => new Promise(resolve => setTimeout(resolve, 60)), {
    target: 'svc.a',
    timeoutMs: 10,
    breaker,
  });
  assert.equal(fail2.ok, false);
  if (!fail2.ok) assert.equal(fail2.error.code, 'TIMEOUT');
  assert.equal(breaker.getState(), 'open');

  const blocked = await runWithBoundary(() => 'should-not-run', { target: 'svc.a', breaker });
  assert.equal(blocked.ok, false);
  if (!blocked.ok) assert.equal(blocked.error.code, 'CAPABILITY_UNAVAILABLE');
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

test('PolicyGate denies by default and delegates to registered evaluator', async () => {
  const gate = new PolicyGate();
  const denied = await gate.check({
    principal: { id: 'u1', kind: 'user' },
    action: 'execute',
    resource: 'sample.op@1',
  });
  assert.equal(denied.allowed, false);

  gate.setEvaluator({
    check: request => ({
      allowed: request.principal.grants?.includes(request.resource) ?? false,
      reason: 'evaluated',
      policyId: 'allow-list',
    }),
  });
  const allowed = await gate.check({
    principal: { id: 'u1', kind: 'user', grants: ['sample.op@1'] },
    action: 'execute',
    resource: 'sample.op@1',
  });
  assert.equal(allowed.allowed, true);
  assert.equal(allowed.policyId, 'allow-list');
});

test('Main exposes /api/capabilities and /api/diagnostics/health endpoints', async () => {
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
  healthAggregator.recordCall('sample.worker', 12, true, 'sample.task@1', 'corr-1');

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

    const healthRes = await fetch(`http://127.0.0.1:${main.port}/api/diagnostics/health`);
    const healthJson = await healthRes.json() as { capabilities: { active: unknown[] }; modules: Array<{ metrics: { invocations: number } }> };
    assert.equal(healthRes.status, 200);
    assert.equal(healthJson.capabilities.active.length, 1);
    assert.equal(healthJson.modules[0]?.metrics.invocations, 1);
  } finally {
    await main.close();
  }
});
