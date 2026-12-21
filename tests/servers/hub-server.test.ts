import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { EventBus } from '../../core/event-bus/event-bus.js';
import { ModuleRegistry } from '../../core/registry/module-registry.js';
import { SyncApi } from '../../core/sync-api/sync-api.js';
import { createHubServer } from '../../servers/hub/server.js';
import { createMainServer } from '../../servers/main/server.js';

async function jsonRequest(port: number, method: string, path: string, body?: unknown): Promise<{ status: number; data: any }> {
  const response = await fetch(`http://127.0.0.1:${port}${path}`, {
    method,
    headers: body !== undefined ? { 'content-type': 'application/json' } : {},
    ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
  });
  return { status: response.status, data: await response.json() };
}

test('HUB persists sessions, checkpoints, and recovers interrupted requests after restart', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'onecore-hub-'));
  const storagePath = join(dir, 'sessions.json');

  const first = await createHubServer({ port: 0, storagePath });
  let sessionId = '';
  try {
    const created = await jsonRequest(first.port, 'POST', '/api/hub/sessions', {
      agentId: 'agent.alpha',
      modelId: 'local/llama-3',
      goal: 'Summarize architecture spec',
    });
    assert.equal(created.status, 201);
    sessionId = created.data.session.sessionId;

    await jsonRequest(first.port, 'POST', `/api/hub/sessions/${sessionId}/messages`, {
      role: 'user',
      content: 'Start analysis',
    });
    await jsonRequest(first.port, 'PATCH', `/api/hub/sessions/${sessionId}/task`, {
      status: 'running',
      step: 'drafting',
      appendIntermediateResult: { section: 1, done: true },
    });
    await jsonRequest(first.port, 'POST', `/api/hub/sessions/${sessionId}/checkpoint`, {
      summary: 'After section 1',
    });

    // Record an idempotent in-flight request that will be interrupted by the restart.
    const req1 = await jsonRequest(first.port, 'POST', `/api/hub/sessions/${sessionId}/requests`, {
      requestId: 'req-inflight',
      input: { prompt: 'Continue section 2' },
      idempotencyKey: 'idem-1',
    });
    assert.equal(req1.status, 201);
    const reqDup = await jsonRequest(first.port, 'POST', `/api/hub/sessions/${sessionId}/requests`, {
      input: { prompt: 'Duplicate attempt' },
      idempotencyKey: 'idem-1',
    });
    assert.equal(reqDup.data.request.requestId, 'req-inflight');
  } finally {
    await first.close();
  }

  // Start a brand-new HUB instance pointing at the same persistent file.
  const second = await createHubServer({ port: 0, storagePath });
  try {
    const health = await jsonRequest(second.port, 'GET', '/health');
    assert.equal(health.data.service, 'hub');
    assert.equal(health.data.sessionsCount, 1);
    assert.equal(health.data.recoverableCount, 1);

    const loaded = await jsonRequest(second.port, 'GET', `/api/hub/sessions/${sessionId}`);
    assert.equal(loaded.status, 200);
    assert.equal(loaded.data.session.agentId, 'agent.alpha');
    assert.equal(loaded.data.session.modelId, 'local/llama-3');
    assert.equal(loaded.data.session.conversationContext.length, 1);
    assert.equal(loaded.data.session.recoveryState.status, 'recoverable');
    assert.equal(loaded.data.session.requestState[0].status, 'interrupted');

    const recovered = await jsonRequest(second.port, 'POST', `/api/hub/sessions/${sessionId}/recover`);
    assert.equal(recovered.status, 200);
    assert.equal(recovered.data.session.recoveryState.status, 'recovered');
    assert.equal(recovered.data.interruptedRequests.length, 1);
    assert.equal(recovered.data.interruptedRequests[0].requestId, 'req-inflight');
    assert.equal(recovered.data.resumeFromCheckpoint.summary, 'After section 1');
    assert.equal(recovered.data.taskState.step, 'drafting');
  } finally {
    await second.close();
    await rm(dir, { recursive: true, force: true });
  }
});

test('Main reports HUB contour status, proxies /api/hub/*, and degrades gracefully when HUB stops', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'onecore-hub-main-'));
  const hub = await createHubServer({ port: 0, storagePath: join(dir, 'sessions.json') });
  const main = await createMainServer({
    port: 0,
    hubPort: hub.port,
    hubHost: '0.0.0.0',
    builderPort: 1,
    runtimePort: 1,
    registry: new ModuleRegistry(),
    syncApi: new SyncApi(),
    eventBus: new EventBus(),
    statusTimeoutMs: 50,
  });
  try {
    const statusOnline = await jsonRequest(main.port, 'GET', '/status');
    assert.equal(statusOnline.data.contours.hub.status, 'online');

    const created = await jsonRequest(main.port, 'POST', '/api/hub/sessions', {
      agentId: 'agent.proxy',
      modelId: 'cloud/default',
    });
    assert.equal(created.status, 201);

    const listed = await jsonRequest(main.port, 'GET', '/api/hub/sessions');
    assert.equal(listed.status, 200);
    assert.equal(listed.data.count, 1);

    const syncHealth = await jsonRequest(main.port, 'POST', '/api/sync', {
      requestId: 'hub-sync-1',
      contractName: 'onecore.system',
      apiVersion: '1.0.0',
      action: 'health',
      payload: null,
      meta: { targetService: 'hub' },
    });
    assert.equal(syncHealth.data.ok, true);
    assert.equal(syncHealth.data.data.service, 'hub');

    // Stopping HUB leaves Main healthy with HUB marked offline.
    await hub.close();
    const statusAfterStop = await jsonRequest(main.port, 'GET', '/status');
    assert.equal(statusAfterStop.data.status, 'online');
    assert.equal(statusAfterStop.data.contours.hub.status, 'offline');
  } finally {
    await main.close();
    await rm(dir, { recursive: true, force: true });
  }
});

test('HubSessionStore prevents concurrent open on the same file and releases lock on close', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'onecore-hub-lock-'));
  const storagePath = join(dir, 'sessions.json');
  const first = await createHubServer({ port: 0, storagePath });
  try {
    await assert.rejects(
      () => createHubServer({ port: 0, storagePath }),
      /already locked/,
    );
  } finally {
    await first.close();
  }

  // Reopening after clean close succeeds immediately.
  const second = await createHubServer({ port: 0, storagePath });
  try {
    const health = await jsonRequest(second.port, 'GET', '/health');
    assert.equal(health.status, 200);
  } finally {
    await second.close();
    await rm(dir, { recursive: true, force: true });
  }
});

test('API token protects Main and HUB routes while /health remains open and Main forwards token', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'onecore-auth-'));
  const apiToken = 'test-secret-token-123';
  const hub = await createHubServer({ port: 0, storagePath: join(dir, 'sessions.json'), apiToken });
  const main = await createMainServer({
    port: 0,
    hubPort: hub.port,
    builderPort: 1,
    runtimePort: 1,
    apiToken,
    registry: new ModuleRegistry(),
    syncApi: new SyncApi(),
    eventBus: new EventBus(),
  });
  try {
    // Health stays accessible without token.
    assert.equal((await jsonRequest(main.port, 'GET', '/health')).status, 200);
    assert.equal((await jsonRequest(hub.port, 'GET', '/health')).status, 200);

    // Protected endpoints reject missing token.
    assert.equal((await jsonRequest(main.port, 'GET', '/status')).status, 401);
    assert.equal((await jsonRequest(hub.port, 'GET', '/api/hub/sessions')).status, 401);

    // Authenticated request to Main proxies through to authenticated HUB seamlessly.
    const res = await fetch(`http://127.0.0.1:${main.port}/api/hub/sessions`, {
      headers: { authorization: `Bearer ${apiToken}` },
    });
    assert.equal(res.status, 200);
    const data = await res.json() as { count: number };
    assert.equal(data.count, 0);
  } finally {
    await main.close();
    await hub.close();
    await rm(dir, { recursive: true, force: true });
  }
});

test('HubSessionStore takes over stale lockfile from dead PID and leaves no stray temp files', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'onecore-hub-stale-'));
  const storagePath = join(dir, 'sessions.json');
  await writeFile(`${storagePath}.lock`, '999999');

  const hub = await createHubServer({ port: 0, storagePath });
  try {
    hub.store.createSession({ agentId: 'a1', modelId: 'm1' });
    hub.store.createSession({ agentId: 'a2', modelId: 'm2' });
    const files = await readdir(dir);
    assert.equal(files.some(name => name.endsWith('.tmp')), false);
    assert.equal(hub.store.listSessions().length, 2);
  } finally {
    await hub.close();
    await rm(dir, { recursive: true, force: true });
  }
});
