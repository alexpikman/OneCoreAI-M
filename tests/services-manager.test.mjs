import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { dirname, resolve } from 'node:path';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const manager = resolve(root, 'scripts/services.mjs');

function run(args, env = process.env) {
  return execFileSync(process.execPath, [manager, ...args], {
    cwd: root,
    encoding: 'utf8',
    timeout: 10_000,
    env,
  });
}

test('service manager exposes machine-readable process status', () => {
  const result = JSON.parse(run(['status', '--json']));
  assert.ok(Array.isArray(result.services));
  assert.ok(Array.isArray(result.auxiliary));
  assert.equal(result.auxiliary.find((service) => service.service === 'previewProxy')?.port, 3130);
  assert.deepEqual(
    result.services.map((service) => service.service).sort(),
    ['builder', 'hub', 'main', 'runtime'],
  );
  assert.deepEqual(result.auxiliary.map((service) => service.service), ['previewProxy']);
  for (const service of result.services) {
    assert.ok(['online', 'external', 'offline'].includes(service.status));
    assert.ok(Number.isInteger(service.port));
    assert.equal(typeof service.managed, 'boolean');
  }
});

test('service manager rejects port 3000 before probing the Preview Proxy', () => {
  assert.throws(
    () => run(['status', '--json'], { ...process.env, PREVIEW_PORT: '3000' }),
    /PREVIEW_PORT cannot use port 3000/,
  );
});

test('service manager exposes machine-readable logs', () => {
  const result = JSON.parse(run(['logs', '--json']));
  assert.ok(result.logs && typeof result.logs === 'object');
  assert.deepEqual(Object.keys(result.logs).sort(), ['builder', 'hub', 'main', 'previewProxy', 'runtime']);
});

test('service manager help remains available without starting processes', () => {
  const output = run(['help']);
  assert.match(output, /start \[service\]/);
  assert.match(output, /verify/);
  assert.match(output, /previewProxy/);
});
