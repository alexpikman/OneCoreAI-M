import { loadBootstrapConfig } from '../../core/bootstrap/config.js';
import { BootstrapHost } from '../../core/bootstrap/host.js';
import { EventBus } from '../../core/event-bus/event-bus.js';
import { resolveBindHost } from '../shared/http-server.js';
import { createServiceSyncApi } from '../shared/sync-api.js';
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
  const hostAddress = resolveBindHost();
  const healthCheckIntervalMs = resolveHealthCheckIntervalMs(process.env.HEALTH_CHECK_INTERVAL_MS);
  const enforcePolicyOnInvoke = process.env.ENFORCE_POLICY === 'true';
  const host = new BootstrapHost(config, createSystemAdapters(), { enforcePolicyOnInvoke });
  await host.run();
  if (healthCheckIntervalMs > 0) {
    host.startHealthMonitor(healthCheckIntervalMs);
  }
  const hubHost = process.env.HUB_HOST;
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
    eventBus: new EventBus(),
  });

  let stopping = false;
  const shutdown = async (): Promise<void> => {
    if (stopping) return;
    stopping = true;
    try { await server.close(); await host.stop(); }
    catch (error) { console.error('Main server shutdown failed', error); process.exitCode = 1; }
  };
  process.once('SIGINT', () => { void shutdown(); });
  process.once('SIGTERM', () => { void shutdown(); });
  console.log(`Main server listening on ${server.port}`);
}

void start().catch((error: unknown) => {
  console.error('Main server failed to start', error);
  process.exitCode = 1;
});
