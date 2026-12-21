import type { IncomingMessage } from 'node:http';
import type { EventEnvelope } from '../../core/contracts/types.js';
import type { EventTransport } from '../../core/event-bus/types.js';
import { buildAuthHeaders } from './http-server.js';

export const EVENT_RELAY_HEADER = 'x-onecore-event-relay';

export function isRelayedEvent(request: IncomingMessage): boolean {
  const header = request.headers?.[EVENT_RELAY_HEADER];
  if (typeof header === 'string') return header === '1';
  if (Array.isArray(header)) return header.includes('1');
  return false;
}

export function serviceBaseUrl(port: number, rawHost?: string): string {
  const trimmed = rawHost?.trim() ?? '';
  const host = trimmed === '' || trimmed === '0.0.0.0' || trimmed === '::' || trimmed === '[::]'
    ? '127.0.0.1'
    : trimmed.includes(':') && !trimmed.startsWith('[')
      ? `[${trimmed}]`
      : trimmed;
  return `http://${host}:${port}`;
}

export interface HttpEventRelayOptions {
  readonly targets: readonly string[];
  readonly apiToken?: string;
  readonly timeoutMs?: number;
}

/**
 * Cross-process EventBus transport over HTTP POST /api/events.
 * Preserves correlationId/causationId inside EventEnvelope, marks relayed
 * requests with `x-onecore-event-relay: 1` to prevent echo loops, and isolates
 * delivery errors so publishers are never blocked or crashed by unreachable peers.
 */
export function createHttpEventRelayTransport(options: HttpEventRelayOptions): EventTransport {
  const timeoutMs = options.timeoutMs ?? 1_500;
  return {
    async publish(event: EventEnvelope): Promise<void> {
      const headers = buildAuthHeaders(options.apiToken, {
        'content-type': 'application/json',
        'x-onecore-event-relay': '1',
      });
      const outcomes = await Promise.allSettled(options.targets.map(async (targetBaseUrl) => {
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), timeoutMs);
        try {
          const url = `${targetBaseUrl.replace(/\/$/, '')}/api/events`;
          const response = await fetch(url, {
            method: 'POST',
            headers,
            body: JSON.stringify(event),
            signal: controller.signal,
          });
          if (!response.ok) {
            throw new Error(`Event relay to ${targetBaseUrl} returned HTTP ${response.status}`);
          }
        } finally {
          clearTimeout(timer);
        }
      }));
      const failures = outcomes
        .filter((outcome): outcome is PromiseRejectedResult => outcome.status === 'rejected')
        .map(outcome => outcome.reason instanceof Error ? outcome.reason.message : String(outcome.reason));
      if (failures.length > 0) {
        throw new Error(`Event relay failed for ${failures.length}/${outcomes.length} target(s): ${failures.join('; ')}`);
      }
    },
  };
}
