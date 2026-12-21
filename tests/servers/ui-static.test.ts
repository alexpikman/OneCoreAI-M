import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { EventBus } from '../../core/event-bus/event-bus.js';
import { ModuleRegistry } from '../../core/registry/module-registry.js';
import { SyncApi } from '../../core/sync-api/sync-api.js';
import { createMainServer } from '../../servers/main/server.js';

test('Main serves built UI under /ui/ without auth, redirects /ui, and blocks path traversal', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'onecore-ui-static-'));
  await mkdir(join(dir, 'assets'), { recursive: true });
  await writeFile(join(dir, 'index.html'), '<!doctype html><html><body><div id="root"></div></body></html>');
  await writeFile(join(dir, 'assets', 'app.js'), 'console.log("ok");');

  const server = await createMainServer({
    port: 0,
    builderPort: 0,
    runtimePort: 0,
    apiToken: 'ui-test-token',
    uiStaticDir: dir,
    registry: new ModuleRegistry(),
    syncApi: new SyncApi(),
    eventBus: new EventBus(),
  });

  try {
    const redirectRes = await fetch(`http://127.0.0.1:${server.port}/ui`, { redirect: 'manual' });
    assert.equal(redirectRes.status, 302);
    assert.equal(redirectRes.headers.get('location'), '/ui/');

    const indexRes = await fetch(`http://127.0.0.1:${server.port}/ui/`);
    assert.equal(indexRes.status, 200);
    assert.match(indexRes.headers.get('content-type') ?? '', /text\/html/);
    assert.match(await indexRes.text(), /id="root"/);

    const jsRes = await fetch(`http://127.0.0.1:${server.port}/ui/assets/app.js`);
    assert.equal(jsRes.status, 200);
    assert.match(jsRes.headers.get('content-type') ?? '', /javascript/);
    assert.equal(await jsRes.text(), 'console.log("ok");');

    const missingAssetRes = await fetch(`http://127.0.0.1:${server.port}/ui/assets/missing.js`);
    assert.equal(missingAssetRes.status, 404);

    // Path traversal attempts must never leak files via HTTP fetch or direct handler calls.
    const traversalEncoded = await fetch(`http://127.0.0.1:${server.port}/ui/%2e%2e/package.json`);
    assert.ok([400, 401, 404].includes(traversalEncoded.status));

    const { tryServeUiStatic } = await import('../../servers/main/static-ui.js');
    const checkStatus = (badPath: string): number => {
      const mockRes = { statusCode: 0, setHeader: () => {}, write: () => true, end: () => {}, on: () => mockRes };
      assert.equal(tryServeUiStatic('GET', badPath, mockRes, dir), true);
      return mockRes.statusCode;
    };
    assert.equal(checkStatus('/ui/../package.json'), 400);
    assert.equal(checkStatus('/ui/%2e%2e/package.json'), 400);
    assert.equal(checkStatus('/ui/assets/../../package.json'), 400);
    assert.equal(checkStatus('/ui/a\\b'), 400);

    // API remains protected even though /ui/ shell is public.
    const statusNoToken = await fetch(`http://127.0.0.1:${server.port}/status`);
    assert.equal(statusNoToken.status, 401);
  } finally {
    await server.close();
    await rm(dir, { recursive: true, force: true });
  }
});
