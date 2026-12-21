import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { startHttpServer } from '../../servers/shared/http-server.js';
import { MainProjectPlatform } from '../../servers/main/project-platform.js';
import { signProjectScope, verifyProjectScope } from '../../servers/shared/project-scope.js';
import { createBuilderServer } from '../../servers/builder/server.js';

test('Main authentication, project isolation, entities, and movable placements persist', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'onecore-main-platform-'));
  const storagePath = join(directory, 'platform.json');
  const previousBootstrapToken = process.env.ONECORE_ADMIN_BOOTSTRAP_TOKEN;
  const previousAdminUser = process.env.ONECORE_ADMIN_USERNAME;
  const previousAdminPassword = process.env.ONECORE_ADMIN_PASSWORD;
  delete process.env.ONECORE_ADMIN_USERNAME;
  delete process.env.ONECORE_ADMIN_PASSWORD;
  process.env.ONECORE_ADMIN_BOOTSTRAP_TOKEN = 'test-bootstrap-secret';
  const platform = new MainProjectPlatform(storagePath);
  const server = await startHttpServer(async (request, response) => {
    if (!await platform.handle(request, response)) {
      response.statusCode = 404;
      response.end();
    }
  }, 0, '127.0.0.1');
  const base = 'http://127.0.0.1:' + server.port;
  try {
    const bootstrap = await fetch(base + '/api/auth/bootstrap', {
      method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ bootstrapToken: 'test-bootstrap-secret', username: 'admin', password: 'a-very-long-test-password' }),
    });
    assert.equal(bootstrap.status, 201);
    const cookie = bootstrap.headers.get('set-cookie')?.split(';')[0];
    assert.ok(cookie);

    const denied = await fetch(base + '/api/projects');
    assert.equal(denied.status, 401);

    const createProject = await fetch(base + '/api/projects', {
      method: 'POST', headers: { cookie: cookie!, 'content-type': 'application/json' },
      body: JSON.stringify({ name: 'Control Center' }),
    });
    assert.equal(createProject.status, 201);
    const project = (await createProject.json() as { project: { id: string } }).project;

    const createEntity = await fetch(base + '/api/projects/' + project.id + '/entities', {
      method: 'POST', headers: { cookie: cookie!, 'content-type': 'application/json' },
      body: JSON.stringify({ type: 'system.block', data: { title: 'Status' }, configuration: { visible: true } }),
    });
    assert.equal(createEntity.status, 201);
    const entity = (await createEntity.json() as { entity: { id: string } }).entity;

    const firstPlacementResponse = await fetch(base + '/api/projects/' + project.id + '/placements', {
      method: 'POST', headers: { cookie: cookie!, 'content-type': 'application/json' },
      body: JSON.stringify({ entityId: entity.id, region: 'left', position: 0 }),
    });
    assert.equal(firstPlacementResponse.status, 201);
    const firstPlacement = (await firstPlacementResponse.json() as { placement: { id: string } }).placement;

    const secondPlacementResponse = await fetch(base + '/api/projects/' + project.id + '/placements', {
      method: 'POST', headers: { cookie: cookie!, 'content-type': 'application/json' },
      body: JSON.stringify({ entityId: entity.id, region: 'right', position: 2 }),
    });
    assert.equal(secondPlacementResponse.status, 201);
    const secondPlacement = (await secondPlacementResponse.json() as { placement: { id: string } }).placement;

    const move = await fetch(base + '/api/projects/' + project.id + '/placements/' + firstPlacement.id, {
      method: 'PATCH', headers: { cookie: cookie!, 'content-type': 'application/json' },
      body: JSON.stringify({ region: 'center', position: 4 }),
    });
    assert.equal(move.status, 200);
    const moved = (await move.json() as { placement: { id: string; entityId: string; region: string; position: number } }).placement;
    assert.equal(moved.id, firstPlacement.id);
    assert.equal(moved.entityId, entity.id);
    assert.equal(moved.region, 'center');
    assert.equal(moved.position, 4);

    const groupMove = await fetch(base + '/api/projects/' + project.id + '/placements', {
      method: 'PATCH', headers: { cookie: cookie!, 'content-type': 'application/json' },
      body: JSON.stringify({ placementIds: [firstPlacement.id, secondPlacement.id], region: 'bottom', positionStart: 10 }),
    });
    assert.equal(groupMove.status, 200);
    const group = (await groupMove.json() as { placements: Array<{ id: string; region: string; position: number }> }).placements;
    assert.deepEqual(group.map(item => item.id), [firstPlacement.id, secondPlacement.id]);
    assert.deepEqual(group.map(item => item.position), [10, 11]);
    assert.ok(group.every(item => item.region === 'bottom'));

    const parentMove = await fetch(base + '/api/projects/' + project.id + '/placements/' + firstPlacement.id, {
      method: 'PATCH', headers: { cookie: cookie!, 'content-type': 'application/json' },
      body: JSON.stringify({ parentId: secondPlacement.id }),
    });
    assert.equal(parentMove.status, 200);
    const cycle = await fetch(base + '/api/projects/' + project.id + '/placements/' + secondPlacement.id, {
      method: 'PATCH', headers: { cookie: cookie!, 'content-type': 'application/json' },
      body: JSON.stringify({ parentId: firstPlacement.id }),
    });
    assert.equal(cycle.status, 400);

    const scope = platform.resolveProjectScope({ headers: { cookie } } as never, project.id);
    assert.equal(scope?.projectId, project.id);
    assert.equal(scope?.role, 'owner');
  } finally {
    await server.close();
    platform.close();
    await rm(directory, { recursive: true, force: true });
    if (previousBootstrapToken === undefined) delete process.env.ONECORE_ADMIN_BOOTSTRAP_TOKEN;
    else process.env.ONECORE_ADMIN_BOOTSTRAP_TOKEN = previousBootstrapToken;
    if (previousAdminUser === undefined) delete process.env.ONECORE_ADMIN_USERNAME;
    else process.env.ONECORE_ADMIN_USERNAME = previousAdminUser;
    if (previousAdminPassword === undefined) delete process.env.ONECORE_ADMIN_PASSWORD;
    else process.env.ONECORE_ADMIN_PASSWORD = previousAdminPassword;
  }
});

test('Main-to-Builder project scopes are signed, short-lived, and tamper resistant', () => {
  const secret = 'a-test-internal-secret-that-is-long-enough';
  const token = signProjectScope({ userId: 'user-1', projectId: 'project-1', role: 'owner' }, secret, 1000);
  const verified = verifyProjectScope(token, secret, 2000);
  assert.equal(verified?.userId, 'user-1');
  assert.equal(verified?.projectId, 'project-1');
  assert.equal(verifyProjectScope(token + 'x', secret, 2000), undefined);
  assert.equal(verifyProjectScope(token, secret, 62_000), undefined);
  assert.equal(verifyProjectScope(token, 'wrong-secret-that-is-also-long-enough', 2000), undefined);
});

test('Builder accepts a valid signed project scope only behind its service credential', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'onecore-builder-scope-'));
  const previousSecret = process.env.ONECORE_INTERNAL_SECRET;
  const scopeSecret = 'builder-scope-test-secret-with-32-plus-characters';
  process.env.ONECORE_INTERNAL_SECRET = scopeSecret;
  const server = await createBuilderServer({
    port: 0,
    apiToken: 'builder-service-test-token',
    scopeSecret,
    layoutStoragePath: join(directory, 'layout.json'),
  });
  const base = 'http://127.0.0.1:' + server.port;
  try {
    const scope = signProjectScope({ userId: 'user-1', projectId: 'project-1', role: 'owner' }, scopeSecret);
    const denied = await fetch(base + '/internal/project-scope', {
      method: 'POST', headers: { 'content-type': 'application/json', 'x-onecore-project-scope': scope },
      body: '{}',
    });
    assert.equal(denied.status, 401);

    const accepted = await fetch(base + '/internal/project-scope', {
      method: 'POST',
      headers: {
        authorization: 'Bearer builder-service-test-token',
        'content-type': 'application/json',
        'x-onecore-project-scope': scope,
      },
      body: '{}',
    });
    assert.equal(accepted.status, 200);
    const result = await accepted.json() as { accepted: boolean; scope: { userId: string; projectId: string } };
    assert.equal(result.accepted, true);
    assert.equal(result.scope.userId, 'user-1');
    assert.equal(result.scope.projectId, 'project-1');
  } finally {
    await server.close();
    await rm(directory, { recursive: true, force: true });
    if (previousSecret === undefined) delete process.env.ONECORE_INTERNAL_SECRET;
    else process.env.ONECORE_INTERNAL_SECRET = previousSecret;
  }
});
