import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { ModuleRegistry } from '../core/registry/module-registry.js';
import type { ModuleManifest } from '../core/types.js';
const manifest = JSON.parse(await readFile(new URL('../examples/modules/diagnostics.manifest.json', import.meta.url), 'utf8')) as ModuleManifest;
test('registers, retrieves, updates and looks up modules', () => { const registry = new ModuleRegistry(); registry.register(manifest); assert.equal(registry.get(manifest.id)?.status, 'registered'); assert.equal(registry.findProviders('system.diagnostics').length, 1); assert.equal(registry.findConsumers('system.diagnostics').length, 0); assert.equal(registry.updateStatus(manifest.id, 'running').status, 'running'); assert.equal(registry.list().length, 1); });
test('rejects duplicate registration', () => { const registry = new ModuleRegistry(); registry.register(manifest); assert.throws(() => registry.register(manifest)); });
