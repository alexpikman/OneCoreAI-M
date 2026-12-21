import { loadBootstrapConfig } from '../../core/bootstrap/config.js';
import { resolveBindHost } from '../shared/http-server.js';
import { createServiceSyncApi } from '../shared/sync-api.js';
import { createRuntimeServer } from './server.js';

async function start(): Promise<void> {
  const config = await loadBootstrapConfig(process.env.BOOTSTRAP_CONFIG ?? 'config/bootstrap.example.json');
  const host = resolveBindHost();
  const server = await createRuntimeServer({ port: config.ports.runtime, host, syncApi: createServiceSyncApi('runtime') });
  let stopping = false;
  const shutdown: () => Promise<void> = async () => {
    if (stopping) return;
    stopping = true;
    try { await server.close(); }
    catch (error) { console.error('Runtime shutdown failed', error); process.exitCode = 1; }
  };
  process.once('SIGINT', () => { void shutdown(); });
  process.once('SIGTERM', () => { void shutdown(); });
  console.log(`Runtime server listening on ${server.port}`);
}

void start().catch((error: unknown) => {
  console.error('Runtime server failed to start', error);
  process.exitCode = 1;
});
