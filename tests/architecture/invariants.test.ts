import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import {
  BootstrapHost,
  CapabilityRegistry,
  CapabilityUnavailableError,
  HealthAggregator,
  planModuleLaunch,
} from '../../core/index.js';
import type { LifecycleAdapter } from '../../core/lifecycle/dependency-plan.js';
import type { ModuleManifest } from '../../core/types.js';

const FORBIDDEN_DOMAIN_WORDS = /\b(agent|tool|model|project|playbook|memory|voice|god)\b/i;

async function pathExists(path: string): Promise<boolean> {
  try {
    await readFile(path, 'utf8');
    return true;
  } catch {
    try {
      await readdir(path);
      return true;
    } catch {
      return false;
    }
  }
}

async function listDirSafe(dir: string): Promise<string[] | null> {
  try {
    return await readdir(dir);
  } catch {
    return null;
  }
}

async function collectTsFiles(dir: string): Promise<string[]> {
  const entries = await listDirSafe(dir);
  if (entries === null) return [];
  const results: string[] = [];
  for (const entry of entries) {
    const full = join(dir, entry);
    const subEntries = await listDirSafe(full);
    if (subEntries !== null) {
      results.push(...await collectTsFiles(full));
    } else if (entry.endsWith('.ts') && !entry.endsWith('.d.ts')) {
      results.push(full);
    }
  }
  return results;
}

async function findRepoRoot(): Promise<string> {
  const current = resolve('.');
  if (await listDirSafe(join(current, 'core')) !== null) return current;
  return resolve(join(current, '..'));
}

function findCrossModuleImports(ownerModule: string, allModules: string[], source: string): string[] {
  const hits: string[] = [];
  for (const other of allModules) {
    if (other === ownerModule) continue;
    const pattern = new RegExp(`from\\s+['"][^'"]*/${other}(?:/|['"])`);
    if (pattern.test(source)) hits.push(other);
  }
  return hits;
}

function makeManifest(overrides: Partial<ModuleManifest> & Pick<ModuleManifest, 'id'>): ModuleManifest {
  return {
    version: '1.0.0',
    apiVersion: '1.0.0',
    name: overrides.id,
    description: 'Architecture invariant fixture',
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

function makeExecutableAdapter(
  capabilityAddress: string,
  handler: (payload: unknown) => Promise<unknown> | unknown,
): LifecycleAdapter {
  return {
    init(ctx) {
      ctx.capabilities?.registerHandler(capabilityAddress, ctx.moduleId, handler, {
        failureThreshold: 1,
        resetTimeoutMs: 50,
      });
      return { ok: true };
    },
    start() {
      return { ok: true };
    },
    stop() {
      return { ok: true };
    },
    health() {
      return { state: 'healthy', checkedAt: new Date().toISOString() };
    },
  };
}

test('CI-1: Core contains zero forbidden domain words', async () => {
  const coreDir = join(await findRepoRoot(), 'core');
  const files = await collectTsFiles(coreDir);
  assert.ok(files.length > 0, 'expected TypeScript files in core/');

  const violations: string[] = [];
  for (const file of files) {
    const content = await readFile(file, 'utf8');
    const lines = content.split(/\r?\n/);
    lines.forEach((line, index) => {
      const match = FORBIDDEN_DOMAIN_WORDS.exec(line);
      if (match) {
        violations.push(`${file}:${index + 1}: matched "${match[0]}"`);
      }
    });
  }
  assert.deepEqual(violations, [], `Core must remain domain-agnostic:\n${violations.join('\n')}`);
});

test('CI-2: Modules do not import other modules directly (verified against detector rule)', async () => {
  // Verify the detector itself catches cross-module imports even when modules/ is empty.
  const fixtureHits = findCrossModuleImports(
    'mod-alpha',
    ['mod-alpha', 'mod-beta'],
    `import { x } from '../mod-beta/index.js';`,
  );
  assert.deepEqual(fixtureHits, ['mod-beta']);

  const modulesDir = join(await findRepoRoot(), 'modules');
  const entries = await listDirSafe(modulesDir);
  if (entries === null) return;

  const moduleNames: string[] = [];
  for (const entry of entries) {
    if (await listDirSafe(join(modulesDir, entry)) !== null) {
      moduleNames.push(entry);
    }
  }

  const violations: string[] = [];
  for (const name of moduleNames) {
    for (const file of await collectTsFiles(join(modulesDir, name))) {
      const content = await readFile(file, 'utf8');
      for (const hit of findCrossModuleImports(name, moduleNames, content)) {
        violations.push(`${file} imports module "${hit}" directly`);
      }
    }
  }
  assert.deepEqual(violations, []);
});

test('CI-3: Core never imports from servers, modules, examples, or desktop', async () => {
  const coreDir = join(await findRepoRoot(), 'core');
  const forbiddenImport = /from\s+['"][^'"]*(?:\/|^)(servers|modules|examples|desktop)\//;
  const violations: string[] = [];
  for (const file of await collectTsFiles(coreDir)) {
    const content = await readFile(file, 'utf8');
    if (forbiddenImport.test(content)) {
      violations.push(file);
    }
  }
  assert.deepEqual(violations, [], `Core must not depend on outer layers: ${violations.join(', ')}`);
});

test('CI-4: Core import graph and manifest dependency DAG reject cycles', async () => {
  const coreDir = join(await findRepoRoot(), 'core');
  const files = await collectTsFiles(coreDir);
  const graph = new Map<string, string[]>();
  const importRegex = /from\s+['"](\.[^'"]+)['"]/g;

  for (const file of files) {
    const content = await readFile(file, 'utf8');
    const edges: string[] = [];
    let match: RegExpExecArray | null;
    while ((match = importRegex.exec(content)) !== null) {
      const resolved = resolve(join(file, '..', match[1]!.replace(/\.js$/, '.ts')));
      if (await pathExists(resolved)) edges.push(resolved);
    }
    graph.set(file, edges);
  }

  const visiting = new Set<string>();
  const visited = new Set<string>();
  const dfs = (node: string): void => {
    if (visiting.has(node)) throw new Error(`Import cycle detected at ${node}`);
    if (visited.has(node)) return;
    visiting.add(node);
    for (const next of graph.get(node) ?? []) dfs(next);
    visiting.delete(node);
    visited.add(node);
  };
  for (const file of files) dfs(file);

  assert.throws(
    () => planModuleLaunch([
      makeManifest({ id: 'mod.alpha', dependencies: [{ id: 'mod.beta', version: '^1.0.0' }] }),
      makeManifest({ id: 'mod.beta', dependencies: [{ id: 'mod.alpha', version: '^1.0.0' }] }),
    ]),
    /cycle/i,
  );
});

test('CI-5: Disabling a module degrades only its capabilities and leaves platform online', () => {
  const capabilities = new CapabilityRegistry();
  const aggregator = new HealthAggregator(capabilities);

  capabilities.registerFromManifest(makeManifest({
    id: 'provider.primary',
    provides: [{ name: 'sample.compute', version: '1.0.0' }],
  }));
  capabilities.registerFromManifest(makeManifest({
    id: 'provider.secondary',
    provides: [{ name: 'sample.storage', version: '1.0.0' }],
  }));

  aggregator.recordHealth('provider.primary', { state: 'healthy', checkedAt: new Date().toISOString() });
  aggregator.recordHealth('provider.secondary', { state: 'healthy', checkedAt: new Date().toISOString() });

  aggregator.recordHealth('provider.primary', {
    state: 'unavailable',
    checkedAt: new Date().toISOString(),
    detail: 'disabled by operator',
  });

  assert.throws(() => capabilities.resolve('sample.compute@1'), CapabilityUnavailableError);
  assert.equal(capabilities.resolve('sample.storage@1').providerModule, 'provider.secondary');
  const snap = aggregator.snapshot();
  assert.equal(snap.capabilities.active.length, 1);
  assert.equal(snap.capabilities.unavailable.length, 1);
  assert.equal(snap.capabilities.unavailable[0]?.reason, 'disabled by operator');
});

test('CI-6: Real integrated path BootstrapHost -> CapabilityRegistry -> ErrorBoundary -> HealthAggregator', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'onecore-ci6-'));
  try {
    await writeFile(join(dir, 'primary.json'), JSON.stringify(makeManifest({
      id: 'provider.a',
      provides: [{ name: 'sample.alpha', version: '1.0.0' }],
    })));
    await writeFile(join(dir, 'no-adapter.json'), JSON.stringify(makeManifest({
      id: 'provider.ghost',
      provides: [{ name: 'sample.ghost', version: '1.0.0' }],
    })));

    const host = new BootstrapHost(
      { manifestsDirectory: dir, autoStart: true, ports: { hub: 3100, mainServer: 3101, builder: 3102, runtime: 3103 } },
      { 'provider.a': makeExecutableAdapter('sample.alpha@1', payload => ({ echo: payload })) },
    );
    await host.run();

    // Executable module is running and invocable through the full boundary contour.
    const result = await host.invokeCapability('sample.alpha@1', { ping: true }, { correlationId: 'ci6-corr' });
    assert.equal(result.ok, true);
    if (result.ok) assert.deepEqual(result.value, { echo: { ping: true } });
    assert.equal(host.healthAggregator.getMetrics('provider.a').invocations, 1);

    // Module without an adapter MUST NOT be marked active.
    assert.equal(host.registry.get('provider.ghost')?.status, 'registered');
    assert.throws(() => host.capabilities.resolve('sample.ghost@1'), CapabilityUnavailableError);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('CI-7: Multi-provider failover, v1/v2 coexistence, and JSON Schema parity', async () => {
  const capabilities = new CapabilityRegistry();
  capabilities.register({ address: 'sample.compute@1', contract: 'contracts/sample.compute@1.0.0', providerModule: 'provider.primary', priority: 10 });
  capabilities.register({ address: 'sample.compute@1', contract: 'contracts/sample.compute@1.0.0', providerModule: 'provider.backup', priority: 1 });
  capabilities.registerHandler('sample.compute@1', 'provider.primary', () => new Promise(resolve => setTimeout(resolve, 60)), { failureThreshold: 1, resetTimeoutMs: 500 });
  capabilities.registerHandler('sample.compute@1', 'provider.backup', () => 'from-backup');

  // Primary times out -> automatic failover to backup provider for the same address!
  const failover = await capabilities.invoke('sample.compute@1', null, { timeoutMs: 10 });
  assert.equal(failover.ok, true);
  if (failover.ok) assert.equal(failover.value, 'from-backup');

  // Upgrading provider preserves @1 alongside @2 and batch@1.
  capabilities.registerFromManifest(makeManifest({
    id: 'provider.primary',
    version: '2.0.0',
    provides: [
      { name: 'sample.compute', version: '1.0.0' },
      { name: 'sample.compute', version: '2.0.0' },
      { name: 'sample.batch', version: '1.0.0' },
    ],
  }));
  assert.equal(capabilities.resolve('sample.compute@1').status, 'active');
  assert.equal(capabilities.resolve('sample.compute@2').status, 'active');
  assert.equal(capabilities.resolve('sample.batch@1').status, 'active');

  // JSON Schema matches TS validator for dependencies[].optional.
  const schemaPath = join(await findRepoRoot(), 'schemas', 'module-manifest.schema.json');
  const schema = JSON.parse(await readFile(schemaPath, 'utf8')) as {
    properties: { dependencies: { items: { properties: Record<string, unknown> } } };
  };
  assert.deepEqual(schema.properties.dependencies.items.properties.optional, { type: 'boolean' });
});

test('CI-8: journal module respects architectural invariants and disabling it keeps platform online (B.5)', async () => {
  const repoRoot = await findRepoRoot();
  const journalManifestPath = join(repoRoot, 'modules', 'journal', 'manifest.json');
  const journalManifest = JSON.parse(await readFile(journalManifestPath, 'utf8')) as ModuleManifest;
  assert.equal(journalManifest.id, 'journal');
  assert.equal(journalManifest.requiresPersistence, true);

  // Core must never import journal directly.
  for (const file of await collectTsFiles(join(repoRoot, 'core'))) {
    const content = await readFile(file, 'utf8');
    assert.equal(/modules\/journal|from\s+['"][^'"]*journal/.test(content), false, `core/ must not import journal: ${file}`);
  }

  // Stop journal -> journal capabilities become unavailable while other modules stay active.
  const dir = await mkdtemp(join(tmpdir(), 'onecore-ci8-'));
  try {
    await writeFile(join(dir, 'diag.json'), JSON.stringify(makeManifest({
      id: 'system.diagnostics',
      provides: [{ name: 'system.diagnostics', version: '1.0.0' }],
    })));
    await writeFile(join(dir, 'journal.json'), JSON.stringify(journalManifest));

    let journalActive = true;
    const host = new BootstrapHost(
      { manifestsDirectory: dir, autoStart: true, ports: { hub: 3100, mainServer: 3101, builder: 3102, runtime: 3103 } },
      {
        'system.diagnostics': makeExecutableAdapter('system.diagnostics@1', () => ({ ok: true })),
        journal: {
          init(ctx) {
            ctx.capabilities?.registerHandler('journal.record@1', ctx.moduleId, () => ({ recordId: 'r1', stored: true }));
            ctx.capabilities?.registerHandler('journal.query@1', ctx.moduleId, () => ({ entries: [], total: 0 }));
            return { ok: true };
          },
          start() { journalActive = true; return { ok: true }; },
          stop() { journalActive = false; return { ok: true }; },
          health() {
            return {
              state: journalActive ? 'healthy' : 'unavailable',
              checkedAt: new Date().toISOString(),
              detail: journalActive ? 'ok' : 'journal disabled',
            };
          },
        },
      },
    );
    await host.run();
    assert.equal(host.capabilities.resolve('journal.record@1').status, 'active');
    assert.equal(host.capabilities.resolve('journal.query@1').status, 'active');

    // Simulate journal going unavailable while system.diagnostics stays healthy.
    journalActive = false;
    await host.checkHealth();
    assert.throws(() => host.capabilities.resolve('journal.record@1'), CapabilityUnavailableError);
    assert.throws(() => host.capabilities.resolve('journal.query@1'), CapabilityUnavailableError);
    assert.equal(host.capabilities.resolve('system.diagnostics@1').status, 'active');
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});
