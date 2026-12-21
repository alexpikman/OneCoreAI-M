import { resolve } from 'node:path';
import { loadBootstrapConfig } from '../../core/bootstrap/config.js';
import { BootstrapHost } from '../../core/bootstrap/host.js';
import { DirectionRegistry } from '../../core/direction-registry/direction-registry.js';
import { EventBus } from '../../core/event-bus/event-bus.js';
import { ModuleWatcher } from '../../core/module-loader/watcher.js';
import { createHttpEventRelayTransport, serviceBaseUrl } from '../shared/event-relay.js';
import { resolveApiToken, resolveBindHost } from '../shared/http-server.js';
import { createServiceSyncApi } from '../shared/sync-api.js';
import { resolvePreviewHost, resolvePreviewPort, startPreviewProxy } from '../shared/preview-proxy.js';
import type { RunningPreviewProxy } from '../shared/preview-proxy.js';
import { createSystemAdapters } from './diagnostics-adapter.js';
import { createMainServer } from './server.js';

function resolveHealthCheckIntervalMs(rawValue: string | undefined): number {
  const raw = rawValue ?? '30000';
  const interval = Number(raw);
  if (!Number.isInteger(interval) || interval < 0) {
    throw new RangeError(`Invalid HEALTH_CHECK_INTERVAL_MS: ${raw}`);
  }
  return interval;
}

async function start(): Promise<void> {
  const configPath = process.env.BOOTSTRAP_CONFIG ?? 'config/bootstrap.example.json';
  const config = await loadBootstrapConfig(configPath);
  const apiToken = resolveApiToken();
  const hostAddress = resolveBindHost(undefined, apiToken);
  const healthCheckIntervalMs = resolveHealthCheckIntervalMs(process.env.HEALTH_CHECK_INTERVAL_MS);
  const enforcePolicyOnInvoke = process.env.ENFORCE_POLICY === 'true';
  const hubHost = process.env.HUB_HOST;
  const eventBus = new EventBus({
    transport: createHttpEventRelayTransport({
      targets: [
        serviceBaseUrl(config.ports.hub, hubHost),
        serviceBaseUrl(config.ports.builder),
        serviceBaseUrl(config.ports.runtime),
      ],
      ...(apiToken !== undefined ? { apiToken } : {}),
    }),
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
  const server = await createMainServer({
    port: config.ports.mainServer,
    host: hostAddress,
    hubPort: config.ports.hub,
    ...(hubHost !== undefined ? { hubHost } : {}),
    builderPort: config.ports.builder,
    runtimePort: config.ports.runtime,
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
    ...(apiToken !== undefined ? { apiToken } : {}),
  });

  let previewProxy: RunningPreviewProxy | undefined;
  try {
    const previewPort = resolvePreviewPort().port;
    if (previewPort === server.port) {
      throw new Error(`Preview Proxy port ${previewPort} matches Main; choose a different PREVIEW_PORT.`);
    }
    previewProxy = await startPreviewProxy({
      listenPort: previewPort,
      listenHost: resolvePreviewHost(process.env.PREVIEW_HOST, apiToken),
      targetPort: server.port,
      ...(apiToken !== undefined ? { apiToken } : {}),
    });
    console.log(`Preview Proxy listening on http://127.0.0.1:${previewProxy.port}/ui/`);
  } catch (error) {
    console.error(`Preview Proxy could not start; Main remains available on port ${server.port}.`, error);
  }

  let stopping = false;
  const shutdown = async (): Promise<void> => {
    if (stopping) return;
    stopping = true;
    watcher?.stop();
    try {
      await previewProxy?.close();
    } catch (error) {
      console.error('Preview Proxy shutdown failed', error);
      process.exitCode = 1;
    }
    try {
      await server.close();
      await host.stop();
    } catch (error) {
      console.error('Main server shutdown failed', error);
      process.exitCode = 1;
    }
  };
  process.once('SIGINT', () => { void shutdown(); });
  process.once('SIGTERM', () => { void shutdown(); });
  console.log(`Main server listening on ${server.port}`);
}

void start().catch((error: unknown) => {
  console.error('Main server failed to start', error);
  process.exitCode = 1;
});
