import test from 'node:test';
import assert from 'node:assert/strict';
import { EventBus } from '../../core/event-bus/event-bus.js';
import { ModuleRegistry } from '../../core/registry/module-registry.js';
import { SyncApi } from '../../core/sync-api/sync-api.js';
import { createMainServer } from '../../servers/main/server.js';
import {
  DEFAULT_PREVIEW_PORT,
  resolvePreviewHost,
  resolvePreviewPort,
  startPreviewProxy,
} from '../../servers/shared/preview-proxy.js';

test('Preview Proxy defaults to 3130 and gives PREVIEW_PORT precedence over PORT', () => {
  assert.equal(DEFAULT_PREVIEW_PORT, 3130);
  assert.deepEqual(resolvePreviewPort({}), { port: 3130, explicitPreviewPort: false });
  assert.deepEqual(resolvePreviewPort({ PREVIEW_PORT: '', PORT: '' }), { port: 3130, explicitPreviewPort: false });
  assert.deepEqual(resolvePreviewPort({ PORT: '3000' }), { port: 3130, explicitPreviewPort: false });
  assert.deepEqual(resolvePreviewPort({ PREVIEW_PORT: '3130', PORT: '3000' }), { port: 3130, explicitPreviewPort: true });
  assert.deepEqual(resolvePreviewPort({ PREVIEW_PORT: '3199', PORT: '3000' }), { port: 3199, explicitPreviewPort: true });
  assert.throws(() => resolvePreviewPort({ PREVIEW_PORT: 'abc', PORT: '3000' }), /Invalid PREVIEW_PORT/);
  assert.throws(() => resolvePreviewPort({ PREVIEW_PORT: '3000' }), /cannot use port 3000/);
});

test('Preview Proxy defaults to 127.0.0.1', async () => {
  const prevHost = process.env.PREVIEW_HOST;
  const prevToken = process.env.ONECORE_API_TOKEN;
  delete process.env.PREVIEW_HOST;
  delete process.env.ONECORE_API_TOKEN;

  const main = await createMainServer({
    port: 0,
    builderPort: 1,
    runtimePort: 1,
    registry: new ModuleRegistry(),
    syncApi: new SyncApi(),
    eventBus: new EventBus(),
  });
  let proxy: Awaited<ReturnType<typeof startPreviewProxy>> | undefined;
  try {
    assert.equal(resolvePreviewHost(), '127.0.0.1');
    proxy = await startPreviewProxy({ listenPort: 0, targetPort: main.port });
    assert.equal(proxy.host, '127.0.0.1');
    const health = await fetch(`http://127.0.0.1:${proxy.port}/health`);
    assert.equal(health.status, 200);
  } finally {
    await proxy?.close();
    await main.close();
    if (prevHost !== undefined) process.env.PREVIEW_HOST = prevHost;
    else delete process.env.PREVIEW_HOST;
    if (prevToken !== undefined) process.env.ONECORE_API_TOKEN = prevToken;
    else delete process.env.ONECORE_API_TOKEN;
  }
});

test('Preview Proxy refuses PREVIEW_HOST=0.0.0.0 without ONECORE_API_TOKEN', async () => {
  const prevToken = process.env.ONECORE_API_TOKEN;
  delete process.env.ONECORE_API_TOKEN;
  try {
    assert.throws(
      () => resolvePreviewHost('0.0.0.0'),
      /Refusing to bind to 0\.0\.0\.0 without ONECORE_API_TOKEN/,
    );
    await assert.rejects(
      () => startPreviewProxy({ listenPort: 0, listenHost: '0.0.0.0', targetPort: 3101 }),
      /Refusing to bind to 0\.0\.0\.0 without ONECORE_API_TOKEN/,
    );
  } finally {
    if (prevToken !== undefined) process.env.ONECORE_API_TOKEN = prevToken;
    else delete process.env.ONECORE_API_TOKEN;
  }
});

test('Preview Proxy allows PREVIEW_HOST=0.0.0.0 with ONECORE_API_TOKEN and protects routes', async () => {
  const token = 'preview-proxy-secret';
  const main = await createMainServer({
    port: 0,
    builderPort: 1,
    runtimePort: 1,
    registry: new ModuleRegistry(),
    syncApi: new SyncApi(),
    eventBus: new EventBus(),
    apiToken: token,
    statusTimeoutMs: 50,
  });
  let proxy: Awaited<ReturnType<typeof startPreviewProxy>> | undefined;
  try {
    assert.equal(resolvePreviewHost('0.0.0.0', token), '0.0.0.0');
    proxy = await startPreviewProxy({
      listenPort: 0,
      listenHost: '0.0.0.0',
      targetPort: main.port,
      apiToken: token,
    });
    assert.equal(proxy.host, '0.0.0.0');

    // /health remains open even on wildcard bind.
    const health = await fetch(`http://127.0.0.1:${proxy.port}/health`);
    assert.equal(health.status, 200);

    // Protected route without token returns 401.
    const unauth = await fetch(`http://127.0.0.1:${proxy.port}/status`);
    assert.equal(unauth.status, 401);

    // Protected route with valid token returns 200.
    const authed = await fetch(`http://127.0.0.1:${proxy.port}/status`, {
      headers: { authorization: `Bearer ${token}` },
    });
    assert.equal(authed.status, 200);
  } finally {
    await proxy?.close();
    await main.close();
  }
});

test('Preview Proxy streams SSE /api/events/stream in real time without buffering', async () => {
  const eventBus = new EventBus();
  const main = await createMainServer({
    port: 0,
    builderPort: 1,
    runtimePort: 1,
    registry: new ModuleRegistry(),
    syncApi: new SyncApi(),
    eventBus,
  });
  const proxy = await startPreviewProxy({ listenPort: 0, targetPort: main.port });
  const abortController = new AbortController();

  try {
    const sseRes = await fetch(`http://127.0.0.1:${proxy.port}/api/events/stream`, {
      headers: { accept: 'text/event-stream' },
      signal: abortController.signal,
    });
    assert.equal(sseRes.status, 200);
    assert.ok(sseRes.headers.get('content-type')?.includes('text/event-stream'));
    const reader = sseRes.body?.getReader();
    if (!reader) throw new Error('Expected readable SSE body');

    const decoder = new TextDecoder();
    let collected = '';
    const first = await reader.read();
    collected += decoder.decode(first.value, { stream: true });
    assert.ok(collected.includes('event: connected'));

    await eventBus.publish({
      eventId: 'proxy-sse-1',
      eventName: 'preview.proxy.sse.test',
      contractVersion: '1.0.0',
      timestamp: new Date().toISOString(),
      sourceModuleId: 'test',
      payload: { via: 'preview-proxy' },
    });

    while (!collected.includes('preview.proxy.sse.test')) {
      const next = await reader.read();
      if (next.done) break;
      collected += decoder.decode(next.value, { stream: true });
    }
    assert.ok(collected.includes('proxy-sse-1'));
    assert.ok(collected.includes('preview.proxy.sse.test'));
  } finally {
    abortController.abort();
    await proxy.close();
    await main.close();
  }
});

