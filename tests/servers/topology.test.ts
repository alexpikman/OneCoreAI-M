import test from 'node:test';
import assert from 'node:assert/strict';
import { EventBus } from '../../core/event-bus/event-bus.js';
import { ModuleRegistry } from '../../core/registry/module-registry.js';
import type { ModuleManifest } from '../../core/types.js';
import { SyncApi } from '../../core/sync-api/sync-api.js';
import { createMainServer } from '../../servers/main/server.js';
import { buildDiagnosticsTopology } from '../../servers/main/topology.js';

function manifest(id: string, overrides: Partial<ModuleManifest> = {}): ModuleManifest {
  return {
    id,
    name: id,
    version: '1.2.3',
    apiVersion: '1.0.0',
    description: 'Topology test module',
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

const availability = {
  main: { reachable: true, latencyMs: 0, lastCheckedAt: '2026-12-13T17:19:59.000Z', errorCode: null },
  builder: { reachable: true, latencyMs: 3, lastCheckedAt: '2026-12-13T17:19:59.000Z', errorCode: null },
  runtime: { reachable: false, latencyMs: 25, lastCheckedAt: '2026-12-13T17:19:59.000Z', errorCode: 'TIMEOUT' },
};

test('diagnostics topology returns an empty model for an empty registry', () => {
  const topology = buildDiagnosticsTopology(
    new ModuleRegistry(),
    availability,
    {},
    '2026-12-13T17:20:00.000Z',
  );

  assert.deepEqual(topology, {
    generatedAt: '2026-12-13T17:20:00.000Z',
    modules: [],
    links: [],
  });
});

test('diagnostics topology maps manifest inputs and outputs and links matching contracts and events', () => {
  const registry = new ModuleRegistry();
  registry.register(manifest('contract-provider', {
    name: 'Contract Provider',
    provides: [{ name: 'inference.local.complete', version: '1.0.0' }],
    publishes: [{ name: 'runtime.job.completed' }],
  }));
  registry.updateStatus('contract-provider', 'running');
  registry.register(manifest('contract-consumer', {
    dependencies: [{ id: 'models-registry', version: '^1.0.0' }],
    consumes: [{ name: 'inference.local.complete', version: '1.0.0' }],
    subscribes: [{ name: 'runtime.job.completed' }],
  }));
  registry.register(manifest('unrelated-module', {
    consumes: [{ name: 'unmatched.contract', version: '1.0.0' }],
    subscribes: [{ name: 'unmatched.event' }],
  }));

  const topology = buildDiagnosticsTopology(
    registry,
    availability,
    { 'contract-provider': 'builder', 'contract-consumer': 'runtime' },
    '2026-12-13T17:20:00.000Z',
  );

  assert.equal(topology.modules.length, 3);
  assert.deepEqual(topology.modules[0]?.availability, {
    targetService: 'builder',
    ...availability.builder,
  });
  assert.equal(topology.modules[1]?.availability.targetService, 'runtime');
  assert.equal(topology.modules[1]?.availability.reachable, false);
  assert.equal(topology.modules[2]?.availability.targetService, 'main');
  assert.deepEqual(topology.modules[1]?.inputs, {
    dependencies: ['models-registry'],
    consumes: ['inference.local.complete'],
    subscribes: ['runtime.job.completed'],
  });
  assert.deepEqual(topology.modules[0]?.outputs, {
    provides: ['inference.local.complete'],
    publishes: ['runtime.job.completed'],
  });
  assert.deepEqual(topology.links, [
    {
      kind: 'sync',
      fromModuleId: 'contract-consumer',
      toModuleId: 'contract-provider',
      contractName: 'inference.local.complete',
    },
    {
      kind: 'event',
      fromModuleId: 'contract-provider',
      toModuleId: 'contract-consumer',
      eventName: 'runtime.job.completed',
    },
  ]);
});

test('topology endpoint stays available when Builder and Runtime are unreachable', async () => {
  const registry = new ModuleRegistry();
  registry.register(manifest('builder-module'));
  registry.register(manifest('runtime-module'));
  registry.register(manifest('main-module'));

  const server = await createMainServer({
    port: 0,
    builderPort: 1,
    runtimePort: 1,
    registry,
    syncApi: new SyncApi(),
    eventBus: new EventBus(),
    statusTimeoutMs: 25,
    moduleServiceMap: { 'builder-module': 'builder', 'runtime-module': 'runtime' },
  });

  try {
    const response = await fetch(`http://127.0.0.1:${server.port}/api/diagnostics/topology`);
    assert.equal(response.status, 200);
    const topology = await response.json() as {
      generatedAt: string;
      modules: Array<{
        id: string;
        lifecycleStatus: string;
        availability: { reachable: boolean; targetService: string; latencyMs: number; lastCheckedAt: string; errorCode: string | null };
      }>;
      links: unknown[];
    };
    assert.ok(Number.isFinite(Date.parse(topology.generatedAt)));
    assert.deepEqual(topology.links, []);
    assert.equal(topology.modules.find(module => module.id === 'builder-module')?.availability.targetService, 'builder');
    assert.equal(topology.modules.find(module => module.id === 'runtime-module')?.availability.targetService, 'runtime');
    assert.equal(topology.modules.find(module => module.id === 'main-module')?.availability.targetService, 'main');
    for (const id of ['builder-module', 'runtime-module']) {
      const module = topology.modules.find(item => item.id === id);
      assert.equal(module?.availability.reachable, false);
      assert.ok(module && module.availability.latencyMs >= 0);
      assert.ok(module && Number.isFinite(Date.parse(module.availability.lastCheckedAt)));
      assert.ok(module?.availability.errorCode);
    }
  } finally {
    await server.close();
  }
});
