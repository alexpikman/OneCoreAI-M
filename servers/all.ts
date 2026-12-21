import { createServer } from 'node:http';
import { resolve } from 'node:path';
import { loadBootstrapConfig } from '../core/bootstrap/config.js';
import { BootstrapHost } from '../core/bootstrap/host.js';
import { EventBus } from '../core/event-bus/event-bus.js';
import type { LifecycleAdapter, LifecycleContext } from '../core/lifecycle/dependency-plan.js';
import { createBuilderServer } from './builder/server.js';
import { createHubServer } from './hub/server.js';
import { createMainServer } from './main/server.js';
import { createRuntimeServer } from './runtime/server.js';
import { createServiceSyncApi } from './shared/sync-api.js';

function createDiagnosticsAdapter(): LifecycleAdapter {
  let ctx: LifecycleContext | undefined;
  return {
    init(context) {
      ctx = context;
      context.capabilities?.registerHandler('system.diagnostics@1', context.moduleId, () => ({
        service: 'main',
        module: context.moduleId,
        status: 'online',
      }));
      return { ok: true };
    },
    start() {
      ctx?.state?.set('startedAt', new Date().toISOString());
      return { ok: true };
    },
    stop() {
      return { ok: true };
    },
    health() {
      return { state: 'healthy', checkedAt: new Date().toISOString() };
    },
  };
}

function resolvePort(rawValue: string | undefined, fallback: number, name: string): number {
  const raw = rawValue ?? String(fallback);
  const port = Number(raw);
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    throw new RangeError(`Invalid ${name}: ${raw}`);
  }
  return port;
}

function readRawBody(request: Parameters<Parameters<typeof createServer>[0]>[0]): Promise<string> {
  return new Promise((resolveBody, reject) => {
    let body = '';
    request.on('data', chunk => { body += chunk.toString(); });
    request.on('error', reject);
    request.on('end', () => resolveBody(body));
  });
}

async function startPreviewProxy(listenPort: number, listenHost: string, targetPort: number): Promise<() => Promise<void>> {
  const proxy = createServer((request, response) => {
    void (async () => {
      const method = request.method ?? 'GET';
      const hasBody = method === 'POST' || method === 'PUT' || method === 'PATCH';
      const body = hasBody ? await readRawBody(request) : undefined;
      const remote = await fetch(`http://127.0.0.1:${targetPort}${request.url ?? '/'}`, {
        method,
        headers: hasBody ? { 'content-type': 'application/json' } : {},
        ...(hasBody && body !== undefined && body.length > 0 ? { body } : {}),
      });
      const contentType = remote.headers.get('content-type');
      const cacheControl = remote.headers.get('cache-control');
      response.statusCode = remote.status;
      if (contentType !== null) response.setHeader('content-type', contentType);
      if (cacheControl !== null) response.setHeader('cache-control', cacheControl);
      response.end(await remote.text());
    })().catch((error: unknown) => {
      response.statusCode = 502;
      response.setHeader('content-type', 'application/json; charset=utf-8');
      response.end(JSON.stringify({ ok: false, error: error instanceof Error ? error.message : 'Preview proxy error' }));
    });
  });

  await new Promise<void>((resolveListen, reject) => {
    proxy.once('error', reject);
    proxy.listen(listenPort, listenHost, () => {
      proxy.removeListener('error', reject);
      resolveListen();
    });
  });

  return () => new Promise<void>((resolveClose, reject) => {
    proxy.close(error => (error !== undefined ? reject(error) : resolveClose()));
  });
}

async function start(): Promise<void> {
  const configPath = process.env.BOOTSTRAP_CONFIG ?? 'config/bootstrap.example.json';
  const config = await loadBootstrapConfig(configPath);
  const hostAddress = process.env.HOST ?? '0.0.0.0';
  const mainPort = config.ports.mainServer; // 3101 by default (or MAIN_SERVER_PORT)
  const hubPort = config.ports.hub; // 3100 by default (or HUB_PORT)
  const previewPort = resolvePort(process.env.PORT, 3000, 'PORT');
  const rawInterval = Number(process.env.HEALTH_CHECK_INTERVAL_MS ?? '30000');
  const healthCheckIntervalMs = Number.isInteger(rawInterval) && rawInterval >= 0 ? rawInterval : 30_000;
  const hubStoragePath = resolve(process.env.HUB_STORAGE_PATH ?? '.onecoreai/hub/sessions.json');

  const hub = await createHubServer({
    port: hubPort,
    host: '127.0.0.1',
    storagePath: hubStoragePath,
  });
  const builder = await createBuilderServer({
    port: config.ports.builder,
    host: '127.0.0.1',
    syncApi: createServiceSyncApi('builder'),
  });
  const runtime = await createRuntimeServer({
    port: config.ports.runtime,
    host: '127.0.0.1',
    syncApi: createServiceSyncApi('runtime'),
  });

  const host = new BootstrapHost(config, {
    'system.diagnostics': createDiagnosticsAdapter(),
  });
  await host.run();
  if (healthCheckIntervalMs > 0) {
    host.startHealthMonitor(healthCheckIntervalMs);
  }

  const main = await createMainServer({
    port: mainPort,
    host: hostAddress,
    hubPort: hub.port,
    hubHost: '127.0.0.1',
    builderPort: builder.port,
    runtimePort: runtime.port,
    registry: host.registry,
    capabilities: host.capabilities,
    healthAggregator: host.healthAggregator,
    policyGate: host.policyGate,
    syncApi: createServiceSyncApi('main'),
    eventBus: new EventBus(),
  });

  const closePreviewProxy = previewPort !== main.port
    ? await startPreviewProxy(previewPort, hostAddress, main.port)
    : undefined;

  let stopping = false;
  const shutdown = async (): Promise<void> => {
    if (stopping) return;
    stopping = true;
    const tasks: Array<Promise<void>> = [
      main.close(),
      hub.close(),
      builder.close(),
      runtime.close(),
      host.stop(),
    ];
    if (closePreviewProxy !== undefined) tasks.unshift(closePreviewProxy());
    const results = await Promise.allSettled(tasks);
    if (results.some(result => result.status === 'rejected')) {
      console.error('OneCoreAI-M shutdown encountered errors', results);
      process.exitCode = 1;
    }
  };

  process.once('SIGINT', () => { void shutdown(); });
  process.once('SIGTERM', () => { void shutdown(); });

  const previewNote = closePreviewProxy !== undefined ? `, preview proxy: ${previewPort}->${main.port}` : '';
  console.log(`OneCoreAI-M Main listening on http://${hostAddress}:${main.port} (hub: ${hub.port}, builder: ${builder.port}, runtime: ${runtime.port}${previewNote})`);
}

void start().catch((error: unknown) => {
  console.error('OneCoreAI-M failed to start', error);
  process.exitCode = 1;
});
