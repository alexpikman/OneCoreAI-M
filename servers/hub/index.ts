import { resolve } from 'node:path';
import { createHubServer } from './server.js';

function resolveHubPort(): number {
  const raw = process.env.HUB_PORT ?? '3100';
  const port = Number(raw);
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    throw new RangeError(`HUB_PORT must be an integer between 1 and 65535 (got ${raw})`);
  }
  return port;
}

async function start(): Promise<void> {
  const port = resolveHubPort();
  const host = process.env.HUB_HOST ?? '127.0.0.1';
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
