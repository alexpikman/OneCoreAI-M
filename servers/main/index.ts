import { loadBootstrapConfig } from '../../core/bootstrap/config.js';
import { BootstrapHost } from '../../core/bootstrap/host.js';
import { EventBus } from '../../core/event-bus/event-bus.js';
import { createServiceSyncApi } from '../shared/sync-api.js';
import { createMainServer } from './server.js';

async function start(): Promise<void> {
  const configPath = process.env.BOOTSTRAP_CONFIG ?? 'config/bootstrap.example.json';
  const config = await loadBootstrapConfig(configPath);
  const host = new BootstrapHost(config);
  await host.run();
  const server = await createMainServer({
    port: config.ports.mainServer, builderPort: config.ports.builder, runtimePort: config.ports.runtime,
    registry: host.registry, capabilities: host.capabilities, healthAggregator: host.healthAggregator,
    syncApi: createServiceSyncApi('main'), eventBus: new EventBus(),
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
