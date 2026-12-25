import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { ModuleManifest } from '../../core/types.js';
import { CapabilityRegistry } from '../../core/capabilities/capability-registry.js';
import { EventBus } from '../../core/event-bus/event-bus.js';
import { ModuleRegistry } from '../../core/registry/module-registry.js';
import {
  buildRuntimeProfiles,
  estimateModelResources,
  parseGgufHeader,
  probeHardware,
  scanGgufFolder,
} from '../../modules/local-runtime/engine.js';
import { createLocalRuntimeAdapter } from '../../modules/local-runtime/index.js';
import { createModelsAdapter } from '../../modules/models/index.js';
import { computeLiveRoadmap, roadmapPageHtml } from '../../servers/main/roadmap.js';
import { createRuntimeServer } from '../../servers/runtime/server.js';

function makeScopedState(namespace: string) {
  const map = new Map<string, unknown>();
  return {
    namespace,
    get<T = unknown>(key: string): T | undefined { return map.get(key) as T | undefined; },
    set<T = unknown>(key: string, value: T): void { map.set(key, value); },
    has(key: string): boolean { return map.has(key); },
    delete(key: string): boolean { return map.delete(key); },
    clear(): void { map.clear(); },
    keys(): string[] { return Array.from(map.keys()); },
  };
}

function createMinimalGgufBuffer(arch: string, name: string, ctxLen: number, layers: number): Buffer {
  const parts: Buffer[] = [];
  const header = Buffer.alloc(24);
  header.write('GGUF', 0, 'ascii');
  header.writeUInt32LE(3, 4); // version 3
  header.writeBigUInt64LE(0n, 8); // tensor count
  header.writeBigUInt64LE(4n, 16); // kv count
  parts.push(header);

  const pushStr = (s: string) => {
    const sb = Buffer.from(s, 'utf8');
    const lb = Buffer.alloc(8);
    lb.writeBigUInt64LE(BigInt(sb.length), 0);
    parts.push(lb, sb);
  };
  const pushKvStr = (k: string, v: string) => {
    pushStr(k);
    const tb = Buffer.alloc(4);
    tb.writeUInt32LE(8, 0); // STRING
    parts.push(tb);
    pushStr(v);
  };
  const pushKvU32 = (k: string, v: number) => {
    pushStr(k);
    const b = Buffer.alloc(8);
    b.writeUInt32LE(4, 0); // UINT32
    b.writeUInt32LE(v, 4);
    parts.push(b);
  };

  pushKvStr('general.architecture', arch);
  pushKvStr('general.name', name);
  pushKvU32(`${arch}.context_length`, ctxLen);
  pushKvU32(`${arch}.block_count`, layers);
  return Buffer.concat(parts);
}

test('local-runtime scans GGUF headers, exposes 2 deployment profiles, and blocks OOM models', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'onecore-gguf-'));
  try {
    const ggufPath = join(dir, 'tiny-test-Q4_K_M.gguf');
    await writeFile(ggufPath, createMinimalGgufBuffer('llama', 'Tiny Test 1B', 8192, 24));

    const parsed = parseGgufHeader(ggufPath);
    assert.equal(parsed.ggufValid, true);
    assert.equal(parsed.ggufVersion, 3);
    assert.equal(parsed.architecture, 'llama');
    assert.equal(parsed.name, 'Tiny Test 1B');
    assert.equal(parsed.nativeContextLength, 8192);
    assert.equal(parsed.layerCount, 24);

    const scan = scanGgufFolder(dir);
    assert.equal(scan.exists, true);
    assert.equal(scan.models.length, 1);
    assert.equal(scan.models[0]?.quantization, 'Q4_K_M');

    const hw = await probeHardware(1024);
    assert.ok(hw.cpuCores >= 1);
    assert.ok(hw.totalRamMb > 0);

    const profiles = buildRuntimeProfiles({ activeProfile: 'embedded-local', hardware: hw });
    assert.equal(profiles.length, 2);
    assert.deepEqual(profiles.map(p => p.id).sort(), ['embedded-local', 'isolated-cluster']);

    const safeEst = estimateModelResources({ modelSizeMb: 256, contextLength: 2048, runtimeProfile: 'embedded-local' }, hw);
    assert.equal(safeEst.canLaunch, true);

    const hugeEst = estimateModelResources({ modelSizeMb: 512000, contextLength: 32768, runtimeProfile: 'embedded-local' }, hw);
    assert.equal(hugeEst.verdict, 'blocked');
    assert.equal(hugeEst.canLaunch, false);

    // Module lifecycle check: blocks launching oversized model via capability
    const caps = new CapabilityRegistry();
    const rtManifest = JSON.parse(await readFile('modules/local-runtime/manifest.json', 'utf8')) as ModuleManifest;
    caps.registerFromManifest(rtManifest);
    const rt = createLocalRuntimeAdapter(join(dir, 'state.json'));
    rt.init({ moduleId: 'local-runtime', state: makeScopedState('local-runtime'), events: new EventBus(), capabilities: caps });
    rt.start();

    const estHugeRes = await caps.invoke<unknown, { verdict: string; canLaunch: boolean }>('local-runtime.models.estimate@1', {
      modelSizeMb: 250000,
      contextLength: 16384,
    });
    assert.equal(estHugeRes.ok, true);
    if (estHugeRes.ok) {
      assert.equal(estHugeRes.value.verdict, 'blocked');
      assert.equal(estHugeRes.value.canLaunch, false);
    }
    const loadSafe = await caps.invoke<unknown, { ok: boolean; blocked: boolean }>('local-runtime.models.load@1', {
      modelPath: ggufPath,
      modelName: 'Tiny Test 1B',
      contextLength: 2048,
    });
    assert.equal(loadSafe.ok, true);
    rt.stop();
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('models module supports extensible custom cloud and local providers/models CRUD', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'onecore-models-'));
  try {
    const caps = new CapabilityRegistry();
    const modelsManifest = JSON.parse(await readFile('modules/models/manifest.json', 'utf8')) as ModuleManifest;
    caps.registerFromManifest(modelsManifest);
    const mod = createModelsAdapter(join(dir, 'models.json'));
    mod.init({ moduleId: 'models', state: makeScopedState('models'), events: new EventBus(), capabilities: caps });
    mod.start();

    const addedProv = await caps.invoke<unknown, { providers: Array<{ id: string }>; customProviders: Array<{ id: string }> }>(
      'models.provider.upsert@1',
      {
        id: 'ollama-home',
        name: 'Ollama Home',
        kind: 'local',
        protocol: 'ollama',
        baseUrl: 'http://127.0.0.1:11434',
        envVar: '',
        runtimeProfile: 'embedded-local',
        models: ['qwen2.5-coder:7b'],
      },
    );
    assert.equal(addedProv.ok, true);
    if (!addedProv.ok) throw new Error(addedProv.error.message);
    assert.ok(addedProv.value.providers.some(p => p.id === 'ollama-home'));

    const addedModel = await caps.invoke<unknown, { models: Array<{ id: string; providerId: string; name: string; enabled: boolean }> }>(
      'models.model.upsert@1',
      {
        providerId: 'ollama-home',
        name: 'llama3.3:8b',
        profile: 'standard',
        contextLength: 8192,
      },
    );
    assert.equal(addedModel.ok, true);
    if (!addedModel.ok) throw new Error(addedModel.error.message);
    const created = addedModel.value.models.find(m => m.providerId === 'ollama-home' && m.name === 'llama3.3:8b');
    if (!created) throw new Error('Expected custom model to be created');

    const toggled = await caps.invoke<unknown, { models: Array<{ id: string; enabled: boolean }> }>(
      'models.model.toggle@1',
      { id: created.id, enabled: false },
    );
    assert.equal(toggled.ok, true);
    if (toggled.ok) {
      assert.equal(toggled.value.models.find(m => m.id === created.id)?.enabled, false);
    }

    const delProv = await caps.invoke<unknown, { customProviders: unknown[] }>(
      'models.provider.delete@1',
      { id: 'ollama-home' },
    );
    assert.equal(delProv.ok, true);
    if (delProv.ok) assert.equal(delProv.value.customProviders.length, 0);

    mod.stop();
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('runtime server exposes dual profiles, hardware probe, and estimate API', async () => {
  const srv = await createRuntimeServer({ port: 0 });
  try {
    const profRes = await fetch(`http://127.0.0.1:${srv.port}/api/runtime/profiles`);
    assert.equal(profRes.status, 200);
    const profJson = await profRes.json() as { profiles: Array<{ id: string }> };
    assert.equal(profJson.profiles.length, 2);

    const hwRes = await fetch(`http://127.0.0.1:${srv.port}/api/runtime/hardware`);
    assert.equal(hwRes.status, 200);
    const hwJson = await hwRes.json() as { hardware: { cpuCores: number; totalRamMb: number } };
    assert.ok(hwJson.hardware.cpuCores >= 1);

    const estRes = await fetch(`http://127.0.0.1:${srv.port}/api/runtime/estimate`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ modelSizeMb: 400000, contextLength: 16384 }),
    });
    assert.equal(estRes.status, 200);
    const estJson = await estRes.json() as { estimate: { verdict: string; canLaunch: boolean } };
    assert.equal(estJson.estimate.verdict, 'blocked');
    assert.equal(estJson.estimate.canLaunch, false);
  } finally {
    await srv.close();
  }
});

test('roadmap computes live progress snapshot and renders valid embedded JS', async () => {
  const snap = await computeLiveRoadmap({
    registry: new ModuleRegistry(),
    capabilities: new CapabilityRegistry(),
  });
  assert.ok(snap.totalCount >= 10);
  assert.ok(snap.overallProgressPct >= 0 && snap.overallProgressPct <= 100);
  assert.ok(snap.phases.length >= 4);

  const html = roadmapPageHtml();
  assert.ok(html.includes('id="overall-pct"'));
  const scriptMatch = /<script>([\s\S]*?)<\/script>/.exec(html);
  const scriptBody = scriptMatch?.[1];
  if (typeof scriptBody !== 'string' || scriptBody.length === 0) {
    throw new Error('roadmap embedded script missing');
  }
  assert.doesNotThrow(() => new Function(scriptBody));
});
