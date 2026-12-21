import type { IncomingMessage, ServerResponse } from 'node:http';
import type { EventEnvelope } from '../../core/contracts/types.js';
import type { EventBus } from '../../core/event-bus/event-bus.js';

export interface SseHub {
  handleRequest(request: IncomingMessage, response: ServerResponse): void;
  clientCount(): number;
  close(): void;
}

export function formatSseFrame(eventName: string, data: unknown, id?: string): string {
  const lines: string[] = [];
  if (id !== undefined && id.length > 0) {
    lines.push(`id: ${id}`);
  }
  lines.push(`event: ${eventName}`);
  lines.push(`data: ${JSON.stringify(data)}`);
  return `${lines.join('\n')}\n\n`;
}

export function createSseHub(eventBus: EventBus, options: { keepAliveMs?: number } = {}): SseHub {
  const clients = new Set<ServerResponse>();
  const keepAliveMs = options.keepAliveMs ?? 20_000;

  const broadcast = (envelope: EventEnvelope): void => {
    const frame = formatSseFrame(envelope.eventName, envelope, envelope.eventId);
    for (const client of [...clients]) {
      try {
        client.write(frame);
      } catch {
        clients.delete(client);
      }
    }
  };

  const unsubscribe = eventBus.observe((envelope) => {
    broadcast(envelope);
  });

  const keepAliveTimer = keepAliveMs > 0
    ? setInterval(() => {
        for (const client of [...clients]) {
          try {
            client.write(': keepalive\n\n');
          } catch {
            clients.delete(client);
          }
        }
      }, keepAliveMs)
    : undefined;

  if (typeof keepAliveTimer === 'object' && keepAliveTimer !== null && 'unref' in keepAliveTimer && typeof (keepAliveTimer as { unref?: () => void }).unref === 'function') {
    (keepAliveTimer as { unref: () => void }).unref();
  }

  return {
    handleRequest(request, response) {
      response.statusCode = 200;
      response.setHeader('content-type', 'text/event-stream; charset=utf-8');
      response.setHeader('cache-control', 'no-cache, no-transform');
      response.setHeader('connection', 'keep-alive');
      response.setHeader('x-accel-buffering', 'no');

      clients.add(response);
      response.write(formatSseFrame('connected', {
        status: 'connected',
        timestamp: new Date().toISOString(),
      }));

      const cleanup = (): void => {
        clients.delete(response);
      };
      request.on('close', cleanup);
      response.on('close', cleanup);
    },
    clientCount() {
      return clients.size;
    },
    close() {
      unsubscribe();
      if (keepAliveTimer !== undefined) {
        clearInterval(keepAliveTimer);
      }
      for (const client of [...clients]) {
        try {
          client.end();
        } catch {
          // Ignore already-closed sockets during shutdown.
        }
      }
      clients.clear();
    },
  };
}
