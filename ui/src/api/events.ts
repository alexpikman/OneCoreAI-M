import { getApiToken } from './client';

export interface PlatformEventEnvelope {
  eventId: string;
  eventName: string;
  contractVersion: string;
  timestamp: string;
  sourceModuleId: string;
  correlationId?: string;
  causationId?: string;
  payload: unknown;
}

export type StreamConnectionState = 'connecting' | 'connected' | 'lost';

export interface SubscribeEventsOptions {
  onEvent: (event: PlatformEventEnvelope) => void;
  onStatusChange: (status: StreamConnectionState, error?: string) => void;
  signal: AbortSignal;
}

function parseSseBlock(block: string): { eventName: string; data: string } | null {
  let eventName = 'message';
  const dataLines: string[] = [];

  for (const rawLine of block.split(/\r?\n/)) {
    if (rawLine.startsWith(':') || rawLine.length === 0) continue;
    const colonIdx = rawLine.indexOf(':');
    const field = colonIdx === -1 ? rawLine : rawLine.slice(0, colonIdx);
    const value = colonIdx === -1 ? '' : rawLine.slice(colonIdx + 1).replace(/^ /, '');
    if (field === 'event') eventName = value;
    else if (field === 'data') dataLines.push(value);
  }

  if (dataLines.length === 0) return null;
  return { eventName, data: dataLines.join('\n') };
}

export async function connectEventStream(options: SubscribeEventsOptions): Promise<void> {
  let retryDelayMs = 1000;

  while (!options.signal.aborted) {
    options.onStatusChange('connecting');
    try {
      const headers: Record<string, string> = { accept: 'text/event-stream' };
      const token = getApiToken();
      if (token.length > 0) {
        headers.authorization = `Bearer ${token}`;
      }

      const response = await fetch('/api/events/stream', {
        headers,
        cache: 'no-store',
        signal: options.signal,
      });

      if (!response.ok || !response.body) {
        const message = response.status === 401 ? 'Требуется токен доступа' : `HTTP ${response.status}`;
        options.onStatusChange('lost', message);
        // If unauthorized, wait longer before retrying so the user can enter the token.
        await new Promise((resolve) => setTimeout(resolve, response.status === 401 ? 5000 : retryDelayMs));
        retryDelayMs = Math.min(8000, retryDelayMs * 2);
        continue;
      }

      retryDelayMs = 1000;
      options.onStatusChange('connected');

      const reader = response.body.getReader();
      const decoder = new TextDecoder();
      let buffer = '';

      while (!options.signal.aborted) {
        const { value, done } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });

        let boundary = buffer.indexOf('\n\n');
        while (boundary !== -1) {
          const block = buffer.slice(0, boundary);
          buffer = buffer.slice(boundary + 2);
          const parsed = parseSseBlock(block);
          if (parsed && parsed.eventName !== 'connected') {
            try {
              const payload = JSON.parse(parsed.data) as PlatformEventEnvelope;
              if (payload && typeof payload.eventName === 'string') {
                options.onEvent(payload);
              }
            } catch {
              // Ignore malformed JSON frames.
            }
          }
          boundary = buffer.indexOf('\n\n');
        }
      }

      if (!options.signal.aborted) {
        options.onStatusChange('lost', 'Соединение закрыто сервером');
      }
    } catch (error) {
      if (options.signal.aborted) break;
      options.onStatusChange('lost', error instanceof Error ? error.message : 'Сбой подключения');
    }

    if (!options.signal.aborted) {
      await new Promise((resolve) => setTimeout(resolve, retryDelayMs));
      retryDelayMs = Math.min(8000, retryDelayMs * 2);
    }
  }
}
