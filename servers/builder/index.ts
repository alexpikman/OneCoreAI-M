import { loadBootstrapConfig } from '../../core/bootstrap/config.js';
import { resolveBindHost } from '../shared/http-server.js';
import { createServiceSyncApi } from '../shared/sync-api.js';
import { createBuilderServer } from './server.js';

async function start(): Promise<void> {
  const config = await loadBootstrapConfig(process.env.BOOTSTRAP_CONFIG ?? 'config/bootstrap.example.json');
  const host = resolveBindHost();
  const server = await createBuilderServer({ port: config.ports.builder, host, syncApi: createServiceSyncApi('builder') });
  let stopping = false;
  const shutdown = async (): Promise<void> => {
    if (stopping) return;
    stopping = true;
    try { await server.close(); }
    catch (error) { console.error('Builder shutdown failed', error); process.exitCode = 1; }
  };
  process.once('SIGINT', () => { void shutdown(); });
  process.once('SIGTERM', () => { void shutdown(); });
  console.log(`Builder server listening on ${server.port}`);
}

void start().catch((error: unknown) => {
  console.error('Builder server failed to start', error);
  process.exitCode = 1;
});
