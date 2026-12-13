import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { validateManifest } from '../core/manifest/validate.js';
import { ManifestValidationError } from '../core/errors.js';
const example = JSON.parse(await readFile(new URL('../examples/modules/diagnostics.manifest.json', import.meta.url), 'utf8')) as unknown;
test('accepts a valid module manifest', () => { assert.doesNotThrow(() => validateManifest(example)); });
test('rejects invalid field types and unknown fields', () => { const invalid = structuredClone(example) as Record<string, unknown>; invalid.name = 42; invalid.permissions = 'none'; invalid.extra = true; assert.throws(() => validateManifest(invalid), ManifestValidationError); });
test('validates nested resource and contract types', () => { const invalid = structuredClone(example) as { resources: Record<string, unknown>; provides: unknown[] }; invalid.resources.memoryMb = '32'; invalid.provides = [{ name: 'contract', version: 3 }]; assert.throws(() => validateManifest(invalid), ManifestValidationError); });
