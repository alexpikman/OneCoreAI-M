import { loadBootstrapConfig } from '../core/bootstrap/config.js';
import { BootstrapHost } from '../core/bootstrap/host.js';
import { EventBus } from '../core/event-bus/event-bus.js';
import type { LifecycleAdapter, LifecycleContext } from '../core/lifecycle/dependency-plan.js';
import { createBuilderServer } from './builder/server.js';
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

function resolveMainPort(): number {
  const raw = process.env.PORT ?? process.env.MAIN_SERVER_PORT ?? '3000';
  const port = Number(raw);
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    throw new RangeError(`Invalid main server port: ${raw}`);
  }
  return port;
}

async function start(): Promise<void> {
  const configPath = process.env.BOOTSTRAP_CONFIG ?? 'config/bootstrap.example.json';
  const config = await loadBootstrapConfig(configPath);
  const hostAddress = process.env.HOST ?? '0.0.0.0';
  const mainPort = resolveMainPort();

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

  const main = await createMainServer({
    port: mainPort,
    host: hostAddress,
    builderPort: builder.port,
    runtimePort: runtime.port,
    registry: host.registry,
    capabilities: host.capabilities,
    healthAggregator: host.healthAggregator,
    policyGate: host.policyGate,
    syncApi: createServiceSyncApi('main'),
    eventBus: new EventBus(),
  });

  let stopping = false;
  const shutdown = async (): Promise<void> => {
    if (stopping) return;
    stopping = true;
    const results = await Promise.allSettled([
      main.close(),
      builder.close(),
      runtime.close(),
      host.stop(),
    ]);
    if (results.some(result => result.status === 'rejected')) {
      console.error('OneCoreAI-M shutdown encountered errors', results);
      process.exitCode = 1;
    }
  };

  process.once('SIGINT', () => { void shutdown(); });
  process.once('SIGTERM', () => { void shutdown(); });

  console.log(`OneCoreAI-M Main server listening on http://${hostAddress}:${main.port} (builder: ${builder.port}, runtime: ${runtime.port})`);
}

void start().catch((error: unknown) => {
  console.error('OneCoreAI-M failed to start', error);
  process.exitCode = 1;
});
