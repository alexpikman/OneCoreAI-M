import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { loadBootstrapConfig } from '../../core/bootstrap/config.js';
import { resolveBindHost } from '../shared/http-server.js';
import { createHubServer } from './server.js';

async function resolveHubPort(): Promise<number> {
  const explicitConfig = process.env.BOOTSTRAP_CONFIG;
  const configPath = explicitConfig ?? 'config/bootstrap.example.json';
  if (explicitConfig !== undefined || existsSync(configPath)) {
    const config = await loadBootstrapConfig(configPath);
    if (process.env.HUB_PORT === undefined && config.ports.hub === 3100) {
      console.warn('HUB: using port 3100 from config/default (set HUB_PORT to override).');
    }
    return config.ports.hub;
  }
  const raw = process.env.HUB_PORT;
  if (raw === undefined) {
    console.warn('HUB: neither HUB_PORT nor BOOTSTRAP_CONFIG is set; falling back to default port 3100.');
    return 3100;
  }
  const port = Number(raw);
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    throw new RangeError(`HUB_PORT must be an integer between 1 and 65535 (got ${raw})`);
  }
  return port;
}

async function start(): Promise<void> {
  const port = await resolveHubPort();
  const host = resolveBindHost(process.env.HUB_HOST);
  const storagePath = resolve(process.env.HUB_STORAGE_PATH ?? '.onecoreai/hub/sessions.json');
  const server = await createHubServer({ port, host, storagePath });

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
