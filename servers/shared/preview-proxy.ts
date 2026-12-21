import { createServer } from 'node:http';
import type { IncomingMessage } from 'node:http';
import { resolveBindHost } from './http-server.js';
import { ProcessTelemetryTracker, type ProcessTelemetrySnapshot } from './process-telemetry.js';

export interface PreviewProxyOptions {
  readonly listenPort: number;
  readonly listenHost?: string;
  readonly targetPort: number;
  readonly apiToken?: string;
}

export interface RunningPreviewProxy {
  readonly host: string;
  readonly port: number;
  telemetry(): ProcessTelemetrySnapshot;
  close(): Promise<void>;
}

/**
 * Resolves the bind host for the local Preview Proxy.
 * Defaults strictly to 127.0.0.1; wildcard binds (0.0.0.0 / ::) are permitted
 * only when ONECORE_API_TOKEN (or explicit apiToken) is configured.
 */
export function resolvePreviewHost(explicitHost?: string, apiToken?: string): string {
  const raw = explicitHost ?? process.env.PREVIEW_HOST ?? '127.0.0.1';
  const normalized = raw.trim() || '127.0.0.1';
  return resolveBindHost(normalized, apiToken);
}

function readRawBody(request: IncomingMessage): Promise<string> {
  return new Promise((resolveBody, reject) => {
    let body = '';
    request.on('data', chunk => { body += chunk.toString(); });
    request.on('error', reject);
    request.on('end', () => resolveBody(body));
  });
}

export async function startPreviewProxy(options: PreviewProxyOptions): Promise<RunningPreviewProxy> {
  const host = resolvePreviewHost(options.listenHost, options.apiToken);
  const targetPort = options.targetPort;
  const telemetry = new ProcessTelemetryTracker('preview-proxy');
  let activePort = options.listenPort;

  const proxy = createServer((request, response) => {
    telemetry.trackIncoming(response);
    void (async () => {
      const method = request.method ?? 'GET';
      const hasBody = method === 'POST' || method === 'PUT' || method === 'PATCH';
      const body = hasBody ? await readRawBody(request) : undefined;
      const forwardHeaders: Record<string, string> = {};
      if (hasBody) forwardHeaders['content-type'] = 'application/json';
      const authHeader = request.headers?.authorization;
      if (typeof authHeader === 'string') forwardHeaders.authorization = authHeader;
      const tokenHeader = request.headers?.['x-onecore-token'];
      if (typeof tokenHeader === 'string') forwardHeaders['x-onecore-token'] = tokenHeader;
      const relayHeader = request.headers?.['x-onecore-event-relay'];
      if (typeof relayHeader === 'string') forwardHeaders['x-onecore-event-relay'] = relayHeader;
      const remote = await fetch(`http://127.0.0.1:${targetPort}${request.url ?? '/'}`, {
        method,
        headers: forwardHeaders,
        ...(hasBody && body !== undefined && body.length > 0 ? { body } : {}),
      });
      telemetry.recordOutgoing(remote.ok);
      const contentType = remote.headers.get('content-type');
      const cacheControl = remote.headers.get('cache-control');
      response.statusCode = remote.status;
      if (contentType !== null) response.setHeader('content-type', contentType);
      if (cacheControl !== null) response.setHeader('cache-control', cacheControl);
      response.end(await remote.text());
    })().catch((error: unknown) => {
      telemetry.recordOutgoing(false);
      response.statusCode = 502;
      response.setHeader('content-type', 'application/json; charset=utf-8');
      response.end(JSON.stringify({ ok: false, error: error instanceof Error ? error.message : 'Preview proxy error' }));
    });
  });

  await new Promise<void>((resolveListen, reject) => {
    proxy.once('error', reject);
    proxy.listen(options.listenPort, host, () => {
      proxy.removeListener('error', reject);
      resolveListen();
    });
  });

  const addr = proxy.address();
  activePort = typeof addr === 'object' && addr !== null ? addr.port : options.listenPort;

  return {
    host,
    port: activePort,
    telemetry: () => telemetry.snapshot(activePort, { host, targetPort }),
    close: () => new Promise<void>((resolveClose, reject) => {
      proxy.close(error => (error !== undefined ? reject(error) : resolveClose()));
    }),
  };
}
