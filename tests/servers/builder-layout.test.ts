import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { BuilderLayoutStore, DEFAULT_BUILDER_LAYOUT } from '../../servers/builder/layout-store.js';
import { createBuilderServer } from '../../servers/builder/server.js';

test('Builder layout defaults, persists independently, and restores after restart', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'onecore-builder-layout-'));
  const storagePath = join(directory, 'layout.json');
  try {
    const first = new BuilderLayoutStore(storagePath);
    assert.deepEqual(first.get(), DEFAULT_BUILDER_LAYOUT);
    first.save({ leftWidth: 310, rightWidth: 275, topHeight: 96, bottomHeight: 190 });
    first.close();

    const second = new BuilderLayoutStore(storagePath);
    assert.deepEqual(second.get(), { leftWidth: 310, rightWidth: 275, topHeight: 96, bottomHeight: 190 });
    second.close();

    const saved = JSON.parse(await readFile(storagePath, 'utf8'));
    assert.equal(saved.version, 1);
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});

test('Builder layout store rejects invalid dimensions without changing saved values', () => {
  const store = new BuilderLayoutStore();
  try {
    assert.throws(() => store.save({ leftWidth: 3000, rightWidth: 240, topHeight: 80, bottomHeight: 160 }), /leftWidth/);
    assert.deepEqual(store.get(), DEFAULT_BUILDER_LAYOUT);
  } finally {
    store.close();
  }
});

test('Builder serves its own UI and protected layout API on its own server', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'onecore-builder-ui-'));
  const storagePath = join(directory, 'layout.json');
  const uiDirectory = join(directory, 'static');
  const { mkdir, writeFile } = await import('node:fs/promises');
  await mkdir(uiDirectory);
  await writeFile(join(uiDirectory, 'index.html'), '<!doctype html><div id="builder-root"></div>');
  await writeFile(join(uiDirectory, 'builder.js'), 'window.builder = true;');
  const server = await createBuilderServer({
    port: 0, apiToken: 'builder-test-token', layoutStoragePath: storagePath, uiStaticDir: uiDirectory,
  });
  try {
    const ui = await fetch(`http://127.0.0.1:${server.port}/`);
    assert.equal(ui.status, 200);
    assert.match(await ui.text(), /builder-root/);

    const denied = await fetch(`http://127.0.0.1:${server.port}/api/layout`);
    assert.equal(denied.status, 401);

    const headers = { authorization: 'Bearer builder-test-token', 'content-type': 'application/json' };
    const initial = await fetch(`http://127.0.0.1:${server.port}/api/layout`, { headers });
    assert.equal(initial.status, 200);
    assert.deepEqual((await initial.json()).layout, DEFAULT_BUILDER_LAYOUT);

    const saved = await fetch(`http://127.0.0.1:${server.port}/api/layout`, {
      method: 'PUT', headers,
      body: JSON.stringify({ layout: { leftWidth: 300, rightWidth: 260, topHeight: 90, bottomHeight: 170 } }),
    });
    assert.equal(saved.status, 200);
    assert.deepEqual((await saved.json()).layout, { leftWidth: 300, rightWidth: 260, topHeight: 90, bottomHeight: 170 });

    const invalid = await fetch(`http://127.0.0.1:${server.port}/api/layout`, {
      method: 'PUT', headers,
      body: JSON.stringify({ layout: { leftWidth: 900, rightWidth: 260, topHeight: 90, bottomHeight: 170 } }),
    });
    assert.equal(invalid.status, 400);
  } finally {
    await server.close();
    await rm(directory, { recursive: true, force: true });
  }
});
