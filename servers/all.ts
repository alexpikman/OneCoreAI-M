import { resolve } from 'node:path';
import { loadBootstrapConfig } from '../core/bootstrap/config.js';
import { BootstrapHost } from '../core/bootstrap/host.js';
import { DirectionRegistry } from '../core/direction-registry/direction-registry.js';
import { EventBus } from '../core/event-bus/event-bus.js';
import { ModuleWatcher } from '../core/module-loader/watcher.js';
import { createBuilderServer } from './builder/server.js';
import { createHubServer } from './hub/server.js';
import { createEcosystemAdapters } from './main/diagnostics-adapter.js';
import { createMainServer } from './main/server.js';
import { createRuntimeServer } from './runtime/server.js';
import { resolveApiToken, resolveBindHost } from './shared/http-server.js';
import { DEFAULT_PREVIEW_PORT, resolvePreviewHost, resolvePreviewPort, startPreviewProxy } from './shared/preview-proxy.js';
import type { RunningPreviewProxy } from './shared/preview-proxy.js';
import { createServiceSyncApi } from './shared/sync-api.js';

async function start(): Promise<void> {
  const configPath = process.env.BOOTSTRAP_CONFIG ?? 'config/bootstrap.example.json';
  const config = await loadBootstrapConfig(configPath);
  const apiToken = resolveApiToken();
  const hostAddress = resolveBindHost(process.env.ONECORE_HOST ?? '127.0.0.1', apiToken);
  const previewHost = resolvePreviewHost(process.env.PREVIEW_HOST, apiToken);
  const enforcePolicyOnInvoke = process.env.ENFORCE_POLICY === 'true';
  const mainPort = config.ports.mainServer; // 3101 by default (or MAIN_SERVER_PORT)
  const hubPort = config.ports.hub; // 3100 by default (or HUB_PORT)
  const { port: previewPort, explicitPreviewPort } = resolvePreviewPort();
  const rawInterval = Number(process.env.HEALTH_CHECK_INTERVAL_MS ?? '30000');
  const healthCheckIntervalMs = Number.isInteger(rawInterval) && rawInterval >= 0 ? rawInterval : 30_000;
  const hubStoragePath = resolve(process.env.HUB_STORAGE_PATH ?? '.onecoreai/hub/sessions.json');

  const eventBus = new EventBus();
  let hub: Awaited<ReturnType<typeof createHubServer>> | undefined;
  let builder: Awaited<ReturnType<typeof createBuilderServer>> | undefined;
  let runtime: Awaited<ReturnType<typeof createRuntimeServer>> | undefined;
  let host: BootstrapHost | undefined;
  let watcher: ModuleWatcher | undefined;
  let main: Awaited<ReturnType<typeof createMainServer>> | undefined;
  let activePreviewPort = previewPort;
  let previewProxy: RunningPreviewProxy | undefined;
  let devPortProxy: RunningPreviewProxy | undefined;

  const cleanupStarted = async (): Promise<PromiseSettledResult<void>[]> => {
    watcher?.stop();
    const tasks: Array<Promise<void>> = [];
    if (devPortProxy !== undefined) tasks.push(devPortProxy.close());
    if (previewProxy !== undefined) tasks.push(previewProxy.close());
    if (main !== undefined) tasks.push(main.close());
    if (hub !== undefined) tasks.push(hub.close());
    if (builder !== undefined) tasks.push(builder.close());
    if (runtime !== undefined) tasks.push(runtime.close());
    if (host !== undefined) tasks.push(host.stop());
    return Promise.allSettled(tasks);
  };

  try {
    hub = await createHubServer({
      port: hubPort,
      host: '127.0.0.1',
      storagePath: hubStoragePath,
      eventBus,
      ...(apiToken !== undefined ? { apiToken } : {}),
    });
    builder = await createBuilderServer({
      port: config.ports.builder,
      host: '127.0.0.1',
      syncApi: createServiceSyncApi('builder'),
      eventBus,
      mainServerPort: mainPort,
      layoutStoragePath: resolve(process.env.BUILDER_LAYOUT_STORAGE_PATH ?? '.onecoreai/builder/layout.json'),
      ...(apiToken !== undefined ? { apiToken } : {}),
    });
    runtime = await createRuntimeServer({
      port: config.ports.runtime,
      host: '127.0.0.1',
      syncApi: createServiceSyncApi('runtime'),
      eventBus,
      ...(apiToken !== undefined ? { apiToken } : {}),
    });

    const directionRegistry = new DirectionRegistry();
    const ecosystem = createEcosystemAdapters();
    host = new BootstrapHost(config, ecosystem.adapters, {
      events: eventBus,
      directionRegistry,
      enforcePolicyOnInvoke,
    });
    await host.run();

    const pluginsDir = config.pluginsDirectory !== undefined ? resolve(config.pluginsDirectory) : undefined;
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
      const scanSummary = await watcher.scan();
      if (scanSummary.failures.length > 0) {
        for (const failure of scanSummary.failures) {
          console.warn(`Plugin load failure (${failure.directory}): ${failure.error}`);
        }
      }
      watcher.startWatching();
    }

    if (healthCheckIntervalMs > 0) {
      host.startHealthMonitor(healthCheckIntervalMs);
    }

    main = await createMainServer({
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
      projectPlatformStoragePath: resolve(process.env.MAIN_PLATFORM_STORAGE_PATH ?? '.onecoreai/main/platform.json'),
      toolsModule: ecosystem.toolsModule,
      tasksModule: ecosystem.tasksModule,
      getPreviewTelemetry: () => previewProxy?.telemetry() ?? devPortProxy?.telemetry() ?? null,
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
        if (code === 'EADDRINUSE' && !explicitPreviewPort && previewPort !== DEFAULT_PREVIEW_PORT && main.port !== DEFAULT_PREVIEW_PORT) {
          console.warn(`Preview port ${previewPort} is already in use; falling back to default dev port ${DEFAULT_PREVIEW_PORT}.`);
          activePreviewPort = DEFAULT_PREVIEW_PORT;
          previewProxy = await startPreviewProxy({
            listenPort: DEFAULT_PREVIEW_PORT,
            listenHost: previewHost,
            targetPort: main.port,
            ...(apiToken !== undefined ? { apiToken } : {}),
          });
        } else if (code === 'EADDRINUSE' && !explicitPreviewPort) {
          console.warn(`Default preview port ${previewPort} is already in use; continuing without preview proxy.`);
        } else {
          throw error;
        }
      }
    }

    const rawEnvPort = process.env.PORT?.trim();
    const envPort = rawEnvPort !== undefined && rawEnvPort !== '' ? Number(rawEnvPort) : undefined;
    const reservedPorts = new Set<number>([main.port, hub.port, builder.port, runtime.port]);
    if (previewProxy !== undefined) reservedPorts.add(activePreviewPort);
    if (envPort !== undefined && Number.isInteger(envPort) && envPort >= 1 && envPort <= 65535 && !reservedPorts.has(envPort)) {
      try {
        devPortProxy = await startPreviewProxy({
          listenPort: envPort,
          listenHost: previewHost,
          targetPort: main.port,
          ...(apiToken !== undefined ? { apiToken } : {}),
        });
      } catch (error) {
        const code = (error as { code?: unknown } | null)?.code;
        if (code === 'EADDRINUSE') {
          console.warn(`Container PORT ${envPort} is already in use; continuing with preview proxy on ${activePreviewPort}.`);
        } else {
          throw error;
        }
      }
    }

    let stopping = false;
    const shutdown = async (): Promise<void> => {
      if (stopping) return;
      stopping = true;
      const results = await cleanupStarted();
      if (results.some(result => result.status === 'rejected')) {
        console.error('OneCoreAI-M shutdown encountered errors', results);
        process.exitCode = 1;
      }
    };

    process.once('SIGINT', () => { void shutdown(); });
    process.once('SIGTERM', () => { void shutdown(); });

    const previewNote = previewProxy !== undefined ? `, preview proxy: ${previewProxy.host}:${activePreviewPort}->${main.port}` : '';
    const devPortNote = devPortProxy !== undefined ? `, dev port: ${devPortProxy.host}:${devPortProxy.port}->${main.port}` : '';
    console.log(`OneCoreAI-M Main listening on http://${hostAddress}:${main.port} (hub: ${hub.port}, builder: ${builder.port}, runtime: ${runtime.port}${previewNote}${devPortNote})`);
  } catch (error) {
    await cleanupStarted();
    throw error;
  }
}

void start().catch((error: unknown) => {
  console.error('OneCoreAI-M failed to start', error);
  process.exitCode = 1;
});
