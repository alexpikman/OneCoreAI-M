import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { startHttpServer } from '../../servers/shared/http-server.js';
import { MainProjectPlatform } from '../../servers/main/project-platform.js';
import { signProjectScope, verifyProjectScope } from '../../servers/shared/project-scope.js';
import { createBuilderServer } from '../../servers/builder/server.js';
import { createMainServer } from '../../servers/main/server.js';
import { ModuleRegistry } from '../../core/registry/module-registry.js';
import { EventBus } from '../../core/event-bus/event-bus.js';

test('Main authentication, project isolation, entities, and movable placements persist', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'onecore-main-platform-'));
  const storagePath = join(directory, 'platform.json');
  const previousBootstrapToken = process.env.ONECORE_ADMIN_BOOTSTRAP_TOKEN;
  const previousAdminUser = process.env.ONECORE_ADMIN_USERNAME;
  const previousAdminPassword = process.env.ONECORE_ADMIN_PASSWORD;
  delete process.env.ONECORE_ADMIN_USERNAME;
  delete process.env.ONECORE_ADMIN_PASSWORD;
  process.env.ONECORE_ADMIN_BOOTSTRAP_TOKEN = 'test-bootstrap-secret';
  let platform = new MainProjectPlatform(storagePath);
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
    await bootstrap.text();
    const setCookie = bootstrap.headers.get('set-cookie') ?? '';
    assert.match(setCookie, /HttpOnly/);
    assert.match(setCookie, /SameSite=Strict/);
    const cookie = setCookie.split(';')[0];
    assert.ok(cookie);

    const denied = await fetch(base + '/api/projects');
    assert.equal(denied.status, 401);
    await denied.text();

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

    const secondProjectResponse = await fetch(base + '/api/projects', {
      method: 'POST', headers: { cookie: cookie!, 'content-type': 'application/json' },
      body: JSON.stringify({ name: 'Isolated Project' }),
    });
    assert.equal(secondProjectResponse.status, 201);
    const secondProject = (await secondProjectResponse.json() as { project: { id: string } }).project;
    const crossProjectPlacement = await fetch(base + '/api/projects/' + secondProject.id + '/placements', {
      method: 'POST', headers: { cookie: cookie!, 'content-type': 'application/json' },
      body: JSON.stringify({ entityId: entity.id }),
    });
    assert.equal(crossProjectPlacement.status, 400);
    await crossProjectPlacement.text();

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
    await parentMove.text();
    const cycle = await fetch(base + '/api/projects/' + project.id + '/placements/' + secondPlacement.id, {
      method: 'PATCH', headers: { cookie: cookie!, 'content-type': 'application/json' },
      body: JSON.stringify({ parentId: firstPlacement.id }),
    });
    assert.equal(cycle.status, 400);
    await cycle.text();

    const scope = platform.resolveProjectScope({ headers: { cookie } } as never, project.id);
    assert.equal(scope?.projectId, project.id);
    assert.equal(scope?.role, 'owner');

    platform.close();
    platform = new MainProjectPlatform(storagePath);
    const restoredProjects = await fetch(base + '/api/projects', { headers: { cookie: cookie! } });
    assert.equal(restoredProjects.status, 200);
    const restoredList = (await restoredProjects.json() as { projects: Array<{ id: string }> }).projects;
    assert.equal(restoredList[0]?.id, project.id);
    const restoredEntities = await fetch(base + '/api/projects/' + project.id + '/entities', { headers: { cookie: cookie! } });
    assert.equal(restoredEntities.status, 200);
    const restoredEntityList = (await restoredEntities.json() as { entities: Array<{ id: string }> }).entities;
    assert.equal(restoredEntityList[0]?.id, entity.id);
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
      method: 'POST', headers: { 'x-onecore-project-scope': scope },
    });
    assert.equal(denied.status, 401);
    await denied.text();

    const accepted = await fetch(base + '/internal/project-scope', {
      method: 'POST',
      headers: {
        authorization: 'Bearer builder-service-test-token',
        'x-onecore-project-scope': scope,
      },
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

test('Main authenticates the user and forwards only a signed project scope to Builder', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'onecore-main-builder-scope-'));
  const previous = {
    bootstrap: process.env.ONECORE_ADMIN_BOOTSTRAP_TOKEN,
    internal: process.env.ONECORE_INTERNAL_SECRET,
    username: process.env.ONECORE_ADMIN_USERNAME,
    password: process.env.ONECORE_ADMIN_PASSWORD,
  };
  const scopeSecret = 'main-builder-scope-test-secret-with-at-least-32-chars';
  const builderUiMainPort = Number(process.env.MAIN_SERVER_PORT ?? 3101);
  process.env.ONECORE_ADMIN_BOOTSTRAP_TOKEN = 'one-time-bootstrap-token';
  process.env.ONECORE_INTERNAL_SECRET = scopeSecret;
  delete process.env.ONECORE_ADMIN_USERNAME;
  delete process.env.ONECORE_ADMIN_PASSWORD;
  const builder = await createBuilderServer({
    port: 0, apiToken: 'internal-service-token', scopeSecret,
    mainServerPort: builderUiMainPort,
    layoutStoragePath: join(directory, 'builder-layout.json'),
  });
  const main = await createMainServer({
    port: 0, builderPort: builder.port, runtimePort: 0,
    registry: new ModuleRegistry(), eventBus: new EventBus(),
    apiToken: 'internal-service-token',
    projectPlatformStoragePath: join(directory, 'main-platform.json'),
  });
  const base = 'http://127.0.0.1:' + main.port;
  const origin = 'http://127.0.0.1:' + builder.port;
  try {
    const builderUi = await fetch('http://127.0.0.1:' + builder.port + '/');
    assert.equal(builderUi.status, 200);
    const builderHtml = await builderUi.text();
    assert.match(builderHtml, new RegExp('name="onecore-main-port" content="' + builderUiMainPort + '"'));
    assert.match(builderHtml, /id="structure-tree"/);
    assert.match(builderHtml, /id="element-editor"/);
    const builderScript = await (await fetch('http://127.0.0.1:' + builder.port + '/builder.js')).text();
    assert.match(builderScript, /auth\/login/);
    assert.match(builderScript, /projects/);
    assert.match(builderScript, /placements/);
    assert.doesNotMatch(builderScript, /localStorage|ONECORE_API_TOKEN/);

    const bootstrap = await fetch(base + '/api/auth/bootstrap', {
      method: 'POST',
      headers: { origin, 'content-type': 'application/json' },
      body: JSON.stringify({
        bootstrapToken: 'one-time-bootstrap-token',
        username: 'owner',
        password: 'a-different-long-password',
      }),
    });
    assert.equal(bootstrap.status, 201);
    assert.equal(bootstrap.headers.get('access-control-allow-credentials'), 'true');
    await bootstrap.text();
    const cookie = bootstrap.headers.get('set-cookie')?.split(';')[0];
    assert.ok(cookie);

    const layoutRead = await fetch(base + '/api/builder/layout', {
      headers: { origin, cookie: cookie! },
    });
    assert.equal(layoutRead.status, 200);
    const layoutData = (await layoutRead.json() as { layout: { leftWidth: number } }).layout;
    assert.equal(layoutData.leftWidth, 240);
    const layoutWrite = await fetch(base + '/api/builder/layout', {
      method: 'PUT',
      headers: { origin, cookie: cookie!, 'content-type': 'application/json' },
      body: JSON.stringify({ layout: { leftWidth: 280, rightWidth: 260, topHeight: 90, bottomHeight: 170 } }),
    });
    assert.equal(layoutWrite.status, 200);
    const savedLayout = (await layoutWrite.json() as { layout: { leftWidth: number } }).layout;
    assert.equal(savedLayout.leftWidth, 280);
    const csrfDenied = await fetch(base + '/api/builder/layout', {
      method: 'PUT',
      headers: { origin: 'http://attacker.example', cookie: cookie!, 'content-type': 'application/json' },
      body: JSON.stringify({ layout: { leftWidth: 300, rightWidth: 260, topHeight: 90, bottomHeight: 170 } }),
    });
    assert.equal(csrfDenied.status, 403);
    await csrfDenied.text();

    const createProject = await fetch(base + '/api/projects', {
      method: 'POST', headers: { cookie: cookie!, 'content-type': 'application/json' },
      body: JSON.stringify({ name: 'Scoped Builder Project' }),
    });
    assert.equal(createProject.status, 201);
    const project = (await createProject.json() as { project: { id: string } }).project;

    const context = await fetch(base + '/api/projects/' + project.id + '/builder-context', {
      headers: { cookie: cookie! },
    });
    assert.equal(context.status, 200);
    const contextBody = await context.json() as { builder: { accepted: boolean; scope: { userId: string; projectId: string; role: string } } };
    assert.equal(contextBody.builder.accepted, true);
    assert.equal(contextBody.builder.scope.projectId, project.id);
    assert.equal(contextBody.builder.scope.role, 'owner');

    const denied = await fetch(base + '/api/projects/' + project.id + '/builder-context');
    assert.equal(denied.status, 404);
    await denied.text();

    // Verify scaffolding home page on existing project and creating project with scaffoldHome: true
    const scaffoldEmpty = await fetch(base + '/api/projects/' + project.id + '/scaffold-home', {
      method: 'POST',
      headers: { cookie: cookie!, 'content-type': 'application/json' },
      body: JSON.stringify({}),
    });
    assert.equal(scaffoldEmpty.status, 201);
    const scaffoldBody = await scaffoldEmpty.json() as { created: boolean; entitiesCount: number; placementsCount: number };
    assert.equal(scaffoldBody.created, true);
    assert.ok(scaffoldBody.entitiesCount >= 5);
    assert.equal(scaffoldBody.entitiesCount, scaffoldBody.placementsCount);

    const projectEntities = await (await fetch(base + '/api/projects/' + project.id + '/entities', {
      headers: { cookie: cookie! },
    })).json() as { entities: Array<{ type: string; data: { href?: string } }> };
    assert.ok(projectEntities.entities.some(e => e.type === 'studio.entry' && typeof e.data?.href === 'string' && e.data.href.includes('/studio/?projectId=' + project.id)));

    const redirectProjectRoot = await fetch(base + '/project', { redirect: 'manual' });
    assert.equal(redirectProjectRoot.status, 302);
    assert.equal(redirectProjectRoot.headers.get('location'), '/project/');

    const projectPage = await fetch(base + '/project/' + project.id);
    assert.equal(projectPage.status, 200);
    const projectPageHtml = await projectPage.text();
    assert.match(projectPageHtml, /Перейти в OneCore Studio/);
    assert.match(projectPageHtml, new RegExp(project.id));
    assert.doesNotMatch(projectPageHtml, /Scoped Builder Project/);

    const autoScaffolded = await fetch(base + '/api/projects', {
      method: 'POST',
      headers: { cookie: cookie!, 'content-type': 'application/json' },
      body: JSON.stringify({ name: 'Auto Home Project', scaffoldHome: true }),
    });
    assert.equal(autoScaffolded.status, 201);
    const autoJson = await autoScaffolded.json() as { project: { id: string }; homeScaffolded?: boolean };
    assert.equal(autoJson.homeScaffolded, true);
    const autoPlacements = await (await fetch(base + '/api/projects/' + autoJson.project.id + '/placements', {
      headers: { cookie: cookie! },
    })).json() as { placements: Array<{ region: string }> };
    assert.ok(autoPlacements.placements.some(p => p.region === 'center'));
    assert.ok(autoPlacements.placements.some(p => p.region === 'top'));
  } finally {
    await main.close();
    await builder.close();
    await rm(directory, { recursive: true, force: true });
    if (previous.bootstrap === undefined) delete process.env.ONECORE_ADMIN_BOOTSTRAP_TOKEN;
    else process.env.ONECORE_ADMIN_BOOTSTRAP_TOKEN = previous.bootstrap;
    if (previous.internal === undefined) delete process.env.ONECORE_INTERNAL_SECRET;
    else process.env.ONECORE_INTERNAL_SECRET = previous.internal;
    if (previous.username === undefined) delete process.env.ONECORE_ADMIN_USERNAME;
    else process.env.ONECORE_ADMIN_USERNAME = previous.username;
    if (previous.password === undefined) delete process.env.ONECORE_ADMIN_PASSWORD;
    else process.env.ONECORE_ADMIN_PASSWORD = previous.password;
  }
});
