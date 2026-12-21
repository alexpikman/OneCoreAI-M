import test from 'node:test';
import assert from 'node:assert/strict';
import { readdir, readFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import {
  CapabilityRegistry,
  CapabilityUnavailableError,
  HealthAggregator,
  planModuleLaunch,
  runWithBoundary,
} from '../../core/index.js';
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

test('CI-2: Modules do not import other modules directly', async () => {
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
      for (const other of moduleNames) {
        if (other === name) continue;
        const pattern = new RegExp(`from\\s+['"][^'"]*/${other}(?:/|['"])`);
        if (pattern.test(content)) {
          violations.push(`${file} imports module "${other}" directly`);
        }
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

test('CI-6: Every active capability passes boundary invocation contract check', async () => {
  const capabilities = new CapabilityRegistry();
  const providers = new Map<string, () => Promise<string>>();

  capabilities.register({ address: 'sample.alpha@1', contract: 'contracts/sample.alpha@1', providerModule: 'mod.a' });
  providers.set('sample.alpha@1', async () => 'ok-alpha');

  capabilities.register({ address: 'sample.beta@1', contract: 'contracts/sample.beta@1', providerModule: 'mod.b' });
  providers.set('sample.beta@1', async () => 'ok-beta');

  for (const entry of capabilities.list({ status: 'active' })) {
    const resolved = capabilities.resolve(entry.address);
    const handler = providers.get(resolved.address);
    if (handler === undefined) {
      throw new Error(`missing handler for ${resolved.address}`);
    }
    const result = await runWithBoundary(handler, { target: resolved.address, timeoutMs: 100 });
    assert.equal(result.ok, true);
  }
});

test('CI-7: Upgrading a module preserves v1 capability addresses alongside new addresses', () => {
  const capabilities = new CapabilityRegistry();

  capabilities.registerFromManifest(makeManifest({
    id: 'provider.compute',
    version: '1.0.0',
    provides: [{ name: 'sample.compute', version: '1.0.0' }],
  }));
  assert.equal(capabilities.resolve('sample.compute@1').providerModule, 'provider.compute');

  capabilities.registerFromManifest(makeManifest({
    id: 'provider.compute',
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
});
