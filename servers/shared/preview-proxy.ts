import { createServer } from 'node:http';
import type { IncomingMessage } from 'node:http';
import { resolveBindHost } from './http-server.js';
import { ProcessTelemetryTracker, type ProcessTelemetrySnapshot } from './process-telemetry.js';

export const DEFAULT_PREVIEW_PORT = 3130;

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

function parsePortValue(rawValue: string, sourceName: string): number {
  const port = Number(rawValue.trim());
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    throw new RangeError(`Invalid ${sourceName}: ${rawValue}`);
  }
  if (port === 3000) {
    throw new RangeError(`${sourceName} cannot use port 3000; that port is reserved outside OneCoreAI-M`);
  }
  return port;
}

/**
 * Resolves the listen port for the local Preview Proxy.
 * PREVIEW_PORT takes precedence; defaults to 3130. Generic PORT is ignored.
 */
export function resolvePreviewPort(
  env: Readonly<{ PREVIEW_PORT?: string; PORT?: string }> = process.env,
): { port: number; explicitPreviewPort: boolean } {
  const explicitPreviewPort = env.PREVIEW_PORT;
  if (explicitPreviewPort !== undefined && explicitPreviewPort.trim() !== '') {
    return {
      port: parsePortValue(explicitPreviewPort, 'PREVIEW_PORT'),
      explicitPreviewPort: true,
    };
  }
  return { port: DEFAULT_PREVIEW_PORT, explicitPreviewPort: false };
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
    const controller = new AbortController();
    let closed = false;
    let responseCompleted = false;
    response.on('close', () => {
      if (!responseCompleted) {
        closed = true;
        controller.abort();
      }
    });

    void (async () => {
      const method = request.method ?? 'GET';
      const hasBody = method === 'POST' || method === 'PUT' || method === 'PATCH';
      const body = hasBody ? await readRawBody(request) : undefined;
      const forwardHeaders: Record<string, string> = {};
      if (hasBody) forwardHeaders['content-type'] = 'application/json';
      const acceptHeader = request.headers?.accept;
      if (typeof acceptHeader === 'string') forwardHeaders.accept = acceptHeader;
      const authHeader = request.headers?.authorization;
      if (typeof authHeader === 'string') forwardHeaders.authorization = authHeader;
      const tokenHeader = request.headers?.['x-onecore-token'];
      if (typeof tokenHeader === 'string') forwardHeaders['x-onecore-token'] = tokenHeader;
      const relayHeader = request.headers?.['x-onecore-event-relay'];
      if (typeof relayHeader === 'string') forwardHeaders['x-onecore-event-relay'] = relayHeader;
      const cookieHeader = request.headers?.cookie;
      if (typeof cookieHeader === 'string') forwardHeaders.cookie = cookieHeader;
      const remote = await fetch(`http://127.0.0.1:${targetPort}${request.url ?? '/'}`, {
        method,
        headers: forwardHeaders,
        signal: controller.signal,
        ...(hasBody && body !== undefined && body.length > 0 ? { body } : {}),
      });
      telemetry.recordOutgoing(remote.ok);
      const contentType = remote.headers.get('content-type');
      const cacheControl = remote.headers.get('cache-control');
      const location = remote.headers.get('location');
      const setCookie = remote.headers.get('set-cookie');
      response.statusCode = remote.status;
      if (contentType !== null) response.setHeader('content-type', contentType);
      if (cacheControl !== null) response.setHeader('cache-control', cacheControl);
      if (location !== null) response.setHeader('location', location);
      if (setCookie !== null) response.setHeader('set-cookie', setCookie);

      if (contentType !== null && contentType.includes('text/event-stream') && remote.body !== null) {
        const reader = remote.body.getReader();
        const decoder = new TextDecoder();
        try {
          while (!closed) {
            const { value, done } = await reader.read();
            if (done || closed) break;
            const chunk = decoder.decode(value, { stream: true });
            if (chunk.length > 0) {
              response.write(chunk);
            }
          }
          const trailing = decoder.decode();
          if (!closed && trailing.length > 0) {
            response.write(trailing);
          }
        } finally {
          void reader.cancel().catch(() => undefined);
          if (!closed) {
            responseCompleted = true;
            response.end();
          }
        }
        return;
      }

      const payloadText = await remote.text();
      responseCompleted = true;
      response.end(payloadText);
    })().catch((error: unknown) => {
      if (closed || controller.signal.aborted) {
        return;
      }
      telemetry.recordOutgoing(false);
      responseCompleted = true;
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
