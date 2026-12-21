import { resolve } from 'node:path';
import { loadBootstrapConfig } from '../core/bootstrap/config.js';
import { BootstrapHost } from '../core/bootstrap/host.js';
import { DirectionRegistry } from '../core/direction-registry/direction-registry.js';
import { EventBus } from '../core/event-bus/event-bus.js';
import { ModuleWatcher } from '../core/module-loader/watcher.js';
import { createBuilderServer } from './builder/server.js';
import { createHubServer } from './hub/server.js';
import { createSystemAdapters } from './main/diagnostics-adapter.js';
import { createMainServer } from './main/server.js';
import { createRuntimeServer } from './runtime/server.js';
import { resolveApiToken, resolveBindHost } from './shared/http-server.js';
import { resolvePreviewHost, startPreviewProxy } from './shared/preview-proxy.js';
import type { RunningPreviewProxy } from './shared/preview-proxy.js';
import { createServiceSyncApi } from './shared/sync-api.js';

function resolvePort(rawValue: string | undefined, fallback: number, name: string): number {
  const raw = rawValue ?? String(fallback);
  const port = Number(raw);
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    throw new RangeError(`Invalid ${name}: ${raw}`);
  }
  return port;
}

async function start(): Promise<void> {
  const configPath = process.env.BOOTSTRAP_CONFIG ?? 'config/bootstrap.example.json';
  const config = await loadBootstrapConfig(configPath);
  const apiToken = resolveApiToken();
  const hostAddress = resolveBindHost(process.env.ONECORE_HOST ?? '127.0.0.1', apiToken);
  const previewHost = resolvePreviewHost(process.env.PREVIEW_HOST, apiToken);
  const enforcePolicyOnInvoke = process.env.ENFORCE_POLICY === 'true';
  const mainPort = config.ports.mainServer; // 3101 by default (or MAIN_SERVER_PORT)
  const hubPort = config.ports.hub; // 3100 by default (or HUB_PORT)
  const explicitPreviewPort = process.env.PREVIEW_PORT;
  const previewPort = resolvePort(explicitPreviewPort ?? process.env.PORT, 3000, explicitPreviewPort !== undefined ? 'PREVIEW_PORT' : 'PORT');
  const rawInterval = Number(process.env.HEALTH_CHECK_INTERVAL_MS ?? '30000');
  const healthCheckIntervalMs = Number.isInteger(rawInterval) && rawInterval >= 0 ? rawInterval : 30_000;
  const hubStoragePath = resolve(process.env.HUB_STORAGE_PATH ?? '.onecoreai/hub/sessions.json');

  const eventBus = new EventBus();
  const hub = await createHubServer({
    port: hubPort,
    host: '127.0.0.1',
    storagePath: hubStoragePath,
    eventBus,
    ...(apiToken !== undefined ? { apiToken } : {}),
  });
  const builder = await createBuilderServer({
    port: config.ports.builder,
    host: '127.0.0.1',
    syncApi: createServiceSyncApi('builder'),
    eventBus,
    ...(apiToken !== undefined ? { apiToken } : {}),
  });
  const runtime = await createRuntimeServer({
    port: config.ports.runtime,
    host: '127.0.0.1',
    syncApi: createServiceSyncApi('runtime'),
    eventBus,
    ...(apiToken !== undefined ? { apiToken } : {}),
  });

  const directionRegistry = new DirectionRegistry();
  const host = new BootstrapHost(config, createSystemAdapters(), {
    events: eventBus,
    directionRegistry,
    enforcePolicyOnInvoke,
  });
  await host.run();

  const pluginsDir = config.pluginsDirectory !== undefined ? resolve(config.pluginsDirectory) : undefined;
  let watcher: ModuleWatcher | undefined;
  if (pluginsDir !== undefined) {
    watcher = new ModuleWatcher({
      modulesDirectory: pluginsDir,
      host,
      directionRegistry,
      autoStart: config.autoStart,
      onError: (error) => {
        console.warn('Module watcher error:', error instanceof Error ? error.message : String(error));
      },
    });
    await watcher.scan();
    watcher.startWatching();
  }

  if (healthCheckIntervalMs > 0) {
    host.startHealthMonitor(healthCheckIntervalMs);
  }

  let activePreviewPort = previewPort;
  let previewProxy: RunningPreviewProxy | undefined;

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
    enforcePolicyOnInvoke,
    syncApi: createServiceSyncApi('main'),
    eventBus,
    hostInstance: host,
    directionRegistry,
    ...(watcher !== undefined ? { watcher } : {}),
    pluginsDirectory: pluginsDir ?? resolve('modules'),
    getPreviewTelemetry: () => previewProxy?.telemetry() ?? null,
    ...(apiToken !== undefined ? { apiToken } : {}),
  });

  if (previewPort !== main.port) {
    try {
      previewProxy = await startPreviewProxy({
        listenPort: previewPort,
        listenHost: previewHost,
        targetPort: main.port,
        ...(apiToken !== undefined ? { apiToken } : {}),
      });
    } catch (error) {
      const code = (error as { code?: unknown } | null)?.code;
      if (code === 'EADDRINUSE' && explicitPreviewPort === undefined && previewPort !== 3000 && main.port !== 3000) {
        console.warn(`Preview port ${previewPort} is already in use; falling back to default dev port 3000.`);
        activePreviewPort = 3000;
        previewProxy = await startPreviewProxy({
          listenPort: 3000,
          listenHost: previewHost,
          targetPort: main.port,
          ...(apiToken !== undefined ? { apiToken } : {}),
        });
      } else {
        watcher?.stop();
        await Promise.allSettled([main.close(), hub.close(), builder.close(), runtime.close(), host.stop()]);
        throw error;
      }
    }
  }

  let stopping = false;
  const shutdown = async (): Promise<void> => {
    if (stopping) return;
    stopping = true;
    watcher?.stop();
    const tasks: Array<Promise<void>> = [
      main.close(),
      hub.close(),
      builder.close(),
      runtime.close(),
      host.stop(),
    ];
    if (previewProxy !== undefined) tasks.unshift(previewProxy.close());
    const results = await Promise.allSettled(tasks);
    if (results.some(result => result.status === 'rejected')) {
      console.error('OneCoreAI-M shutdown encountered errors', results);
      process.exitCode = 1;
    }
  };

  process.once('SIGINT', () => { void shutdown(); });
  process.once('SIGTERM', () => { void shutdown(); });

  const previewNote = previewProxy !== undefined ? `, preview proxy: ${previewProxy.host}:${activePreviewPort}->${main.port}` : '';
  console.log(`OneCoreAI-M Main listening on http://${hostAddress}:${main.port} (hub: ${hub.port}, builder: ${builder.port}, runtime: ${runtime.port}${previewNote})`);
}

void start().catch((error: unknown) => {
  console.error('OneCoreAI-M failed to start', error);
  process.exitCode = 1;
});
