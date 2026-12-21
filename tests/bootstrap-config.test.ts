import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { loadBootstrapConfig } from '../core/bootstrap/config.js';

test('uses the four default service ports', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'onecore-config-'));
  const keys = ['HUB_PORT', 'MAIN_SERVER_PORT', 'BUILDER_PORT', 'RUNTIME_PORT'];
  const previous = keys.map(key => process.env[key]);
  try {
    keys.forEach(key => { delete process.env[key]; });
    const path = join(dir, 'bootstrap.json');
    await writeFile(path, JSON.stringify({ manifestsDirectory: './modules', autoStart: false }));
    const config = await loadBootstrapConfig(path);
    assert.deepEqual(config.ports, { hub: 3100, mainServer: 3101, builder: 3102, runtime: 3103 });
  } finally {
    keys.forEach((key, index) => { if (previous[index] === undefined) delete process.env[key]; else process.env[key] = previous[index]; });
    await rm(dir, { recursive: true, force: true });
  }
});

test('environment ports override JSON values and reject invalid values', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'onecore-config-'));
  const keys = ['HUB_PORT', 'MAIN_SERVER_PORT', 'BUILDER_PORT', 'RUNTIME_PORT'];
  const previous = keys.map(key => process.env[key]);
  try {
    process.env.HUB_PORT = '3100';
    process.env.MAIN_SERVER_PORT = '3101';
    process.env.BUILDER_PORT = '3102';
    process.env.RUNTIME_PORT = '3103';
    const path = join(dir, 'bootstrap.json');
    await writeFile(path, JSON.stringify({ manifestsDirectory: './modules', autoStart: false, ports: { hub: 3000, mainServer: 3001, builder: 3002, runtime: 3003 } }));
    const config = await loadBootstrapConfig(path);
    assert.deepEqual(config.ports, { hub: 3100, mainServer: 3101, builder: 3102, runtime: 3103 });
    process.env.HUB_PORT = 'invalid';
    await assert.rejects(() => loadBootstrapConfig(path), /HUB_PORT must be an integer/);
    process.env.HUB_PORT = '3100';
    process.env.RUNTIME_PORT = 'invalid';
    await assert.rejects(() => loadBootstrapConfig(path), /RUNTIME_PORT must be an integer/);
  } finally {
    keys.forEach((key, index) => { if (previous[index] === undefined) delete process.env[key]; else process.env[key] = previous[index]; });
    await rm(dir, { recursive: true, force: true });
  }
});
