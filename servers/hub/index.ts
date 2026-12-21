import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { loadBootstrapConfig } from '../../core/bootstrap/config.js';
import { EventBus } from '../../core/event-bus/event-bus.js';
import { createHttpEventRelayTransport, serviceBaseUrl } from '../shared/event-relay.js';
import { resolveApiToken, resolveBindHost } from '../shared/http-server.js';
import { createHubServer } from './server.js';

async function resolveHubConfig(): Promise<{ hubPort: number; mainPort: number }> {
  const explicitConfig = process.env.BOOTSTRAP_CONFIG;
  const configPath = explicitConfig ?? 'config/bootstrap.example.json';
  if (explicitConfig !== undefined || existsSync(configPath)) {
    const config = await loadBootstrapConfig(configPath);
    if (process.env.HUB_PORT === undefined && config.ports.hub === 3100) {
      console.warn('HUB: using port 3100 from config/default (set HUB_PORT to override).');
    }
    return { hubPort: config.ports.hub, mainPort: config.ports.mainServer };
  }
  const rawMain = Number(process.env.MAIN_SERVER_PORT ?? '3101');
  const mainPort = Number.isInteger(rawMain) && rawMain >= 1 && rawMain <= 65535 ? rawMain : 3101;
  const raw = process.env.HUB_PORT;
  if (raw === undefined) {
    console.warn('HUB: neither HUB_PORT nor BOOTSTRAP_CONFIG is set; falling back to default port 3100.');
    return { hubPort: 3100, mainPort };
  }
  const port = Number(raw);
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    throw new RangeError(`HUB_PORT must be an integer between 1 and 65535 (got ${raw})`);
  }
  return { hubPort: port, mainPort };
}

async function start(): Promise<void> {
  const { hubPort, mainPort } = await resolveHubConfig();
  const apiToken = resolveApiToken();
  const host = resolveBindHost(process.env.HUB_HOST, apiToken);
  const storagePath = resolve(process.env.HUB_STORAGE_PATH ?? '.onecoreai/hub/sessions.json');
  const eventBus = new EventBus({
    transport: createHttpEventRelayTransport({
      targets: [serviceBaseUrl(mainPort)],
      ...(apiToken !== undefined ? { apiToken } : {}),
    }),
  });
  const server = await createHubServer({
    port: hubPort,
    host,
    storagePath,
    eventBus,
    ...(apiToken !== undefined ? { apiToken } : {}),
  });

  let stopping = false;
  const shutdown = async (): Promise<void> => {
    if (stopping) return;
    stopping = true;
    try { await server.close(); }
    catch (error) { console.error('HUB server shutdown failed', error); process.exitCode = 1; }
  };

  process.once('SIGINT', () => { void shutdown(); });
  process.once('SIGTERM', () => { void shutdown(); });
  console.log(`HUB server listening on http://${host}:${server.port} (storage: ${storagePath})`);
}

void start().catch((error: unknown) => {
  console.error('HUB server failed to start', error);
  process.exitCode = 1;
});
