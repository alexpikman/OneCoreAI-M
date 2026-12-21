import type { IncomingMessage, ServerResponse } from 'node:http';
import { isAuthorizedRequest, sendJson } from './http-server.js';

export type MonitoredServiceId = 'main' | 'hub' | 'builder' | 'runtime' | 'preview-proxy';

export interface ProcessTelemetrySnapshot {
  readonly service: MonitoredServiceId;
  readonly pid: number;
  readonly port: number | null;
  readonly host: string | null;
  readonly targetPort?: number | null;
  readonly startedAt: string;
  readonly uptimeMs: number;
  readonly incomingRequests: number;
  readonly outgoingRequests: number;
  readonly errors: number;
  readonly outgoingErrors: number;
  readonly memoryRssBytes: number;
  readonly heapUsedBytes: number;
}

interface ResponseEvents {
  once(event: 'finish' | 'error', listener: () => void): unknown;
  removeListener(event: 'finish' | 'error', listener: () => void): unknown;
}

interface NodeMemoryUsageProcess {
  memoryUsage?: () => { rss: number; heapUsed: number };
}

export class ProcessTelemetryTracker {
  readonly service: MonitoredServiceId;
  readonly startedAt: string;
  private readonly startedAtMs: number;
  private incomingRequests = 0;
  private outgoingRequests = 0;
  private errors = 0;
  private outgoingErrors = 0;

  constructor(service: MonitoredServiceId) {
    this.service = service;
    this.startedAtMs = Date.now();
    this.startedAt = new Date(this.startedAtMs).toISOString();
  }

  trackIncoming(response: ServerResponse): void {
    this.incomingRequests += 1;
    let countedError = false;
    const emitter = response as unknown as ResponseEvents;
    const onFinish = (): void => {
      if (!countedError && response.statusCode >= 500) {
        countedError = true;
        this.errors += 1;
      }
      cleanup();
    };
    const onError = (): void => {
      if (!countedError) {
        countedError = true;
        this.errors += 1;
      }
      cleanup();
    };
    const cleanup = (): void => {
      emitter.removeListener('finish', onFinish);
      emitter.removeListener('error', onError);
    };
    emitter.once('finish', onFinish);
    emitter.once('error', onError);
  }

  recordDirectIncomingError(): void {
    this.errors += 1;
  }

  recordOutgoing(ok: boolean): void {
    this.outgoingRequests += 1;
    if (!ok) {
      this.outgoingErrors += 1;
    }
  }

  snapshot(port: number | null, options: { host?: string | null; targetPort?: number | null } = {}): ProcessTelemetrySnapshot {
    const runtimeProc = process as unknown as NodeMemoryUsageProcess;
    const mem = typeof runtimeProc.memoryUsage === 'function' ? runtimeProc.memoryUsage() : { rss: 0, heapUsed: 0 };
    return {
      service: this.service,
      pid: process.pid,
      port,
      host: options.host ?? null,
      ...(options.targetPort !== undefined ? { targetPort: options.targetPort } : {}),
      startedAt: this.startedAt,
      uptimeMs: Math.max(0, Date.now() - this.startedAtMs),
      incomingRequests: this.incomingRequests,
      outgoingRequests: this.outgoingRequests,
      errors: this.errors,
      outgoingErrors: this.outgoingErrors,
      memoryRssBytes: mem.rss,
      heapUsedBytes: mem.heapUsed,
    };
  }
}

export function handleProcessTelemetryRoute(
  request: IncomingMessage,
  response: ServerResponse,
  path: string,
  tracker: ProcessTelemetryTracker,
  port: number,
  apiToken?: string,
  host?: string,
): boolean {
  if ((request.method ?? 'GET') !== 'GET' || path !== '/process') {
    return false;
  }
  if (!isAuthorizedRequest(request, apiToken)) {
    return false;
  }
  sendJson(response, 200, tracker.snapshot(port, { host: host ?? '127.0.0.1' }));
  return true;
}
