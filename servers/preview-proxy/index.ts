import { loadBootstrapConfig } from '../../core/bootstrap/config.js';
import { resolveApiToken } from '../shared/http-server.js';
import { resolvePreviewHost, resolvePreviewPort, startPreviewProxy } from '../shared/preview-proxy.js';

async function start(): Promise<void> {
  const configPath = process.env.BOOTSTRAP_CONFIG ?? 'config/bootstrap.example.json';
  const config = await loadBootstrapConfig(configPath);
  const apiToken = resolveApiToken();
  const proxy = await startPreviewProxy({
    listenPort: resolvePreviewPort().port,
    listenHost: resolvePreviewHost(process.env.PREVIEW_HOST, apiToken),
    targetPort: config.ports.mainServer,
    ...(apiToken !== undefined ? { apiToken } : {}),
  });

  let stopping = false;
  const shutdown = async (): Promise<void> => {
    if (stopping) return;
    stopping = true;
    try {
      await proxy.close();
    } catch (error) {
      console.error('Preview Proxy shutdown failed', error);
      process.exitCode = 1;
    }
  };
  process.once('SIGINT', () => { void shutdown(); });
  process.once('SIGTERM', () => { void shutdown(); });
  console.log(`Preview Proxy listening on http://127.0.0.1:${proxy.port}/ui/ -> Main :${config.ports.mainServer}`);
}

void start().catch((error: unknown) => {
  console.error('Preview Proxy failed to start', error);
  process.exitCode = 1;
});
