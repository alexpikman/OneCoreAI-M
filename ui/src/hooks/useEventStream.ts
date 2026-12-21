import { useEffect, useRef, useState } from 'react';
import {
  connectEventStream,
  type PlatformEventEnvelope,
  type StreamConnectionState,
} from '../api/events';

export interface EventStreamState {
  status: StreamConnectionState;
  lastError: string | null;
  lastEvent: PlatformEventEnvelope | null;
  recentEvents: PlatformEventEnvelope[];
}

export function useEventStream(
  reconnectKey: string,
  onEvent?: (event: PlatformEventEnvelope) => void,
): EventStreamState {
  const [status, setStatus] = useState<StreamConnectionState>('connecting');
  const [lastError, setLastError] = useState<string | null>(null);
  const [lastEvent, setLastEvent] = useState<PlatformEventEnvelope | null>(null);
  const [recentEvents, setRecentEvents] = useState<PlatformEventEnvelope[]>([]);
  const onEventRef = useRef(onEvent);

  useEffect(() => {
    onEventRef.current = onEvent;
  }, [onEvent]);

  useEffect(() => {
    const controller = new AbortController();
    void connectEventStream({
      signal: controller.signal,
      onStatusChange(nextStatus, err) {
        setStatus(nextStatus);
        setLastError(err ?? null);
      },
      onEvent(event) {
        setLastEvent(event);
        setRecentEvents((prev) => [event, ...prev].slice(0, 50));
        onEventRef.current?.(event);
      },
    });
    return () => {
      controller.abort();
    };
  }, [reconnectKey]);

  return { status, lastError, lastEvent, recentEvents };
}
