import { Worker } from 'node:worker_threads';
import type { HealthStatus, LifecycleAdapter, LifecycleContext, LifecycleResult } from '../lifecycle/dependency-plan.js';

export interface IsolatedRequestMessage {
  readonly id: number;
  readonly op: 'init' | 'start' | 'stop' | 'health' | 'invoke';
  readonly moduleId?: string;
  readonly address?: string;
  readonly payload?: unknown;
}

export interface IsolatedResponseMessage {
  readonly id: number;
  readonly ok: boolean;
  readonly value?: unknown;
  readonly error?: string;
}

export interface WorkerAdapterOptions {
  readonly entryPath: string;
  readonly memoryMb: number;
  readonly evalSource?: boolean;
  readonly requestTimeoutMs?: number;
  readonly onCrash?: (moduleId: string, error: string) => void;
}

interface PendingCall {
  resolve: (value: IsolatedResponseMessage) => void;
  reject: (error: Error) => void;
  timer: ReturnType<typeof setTimeout>;
}

/**
 * Lifecycle adapter proxy that runs an isolated module inside a dedicated
 * `node:worker_threads` Worker with heap limits derived from `memoryMb`.
 * Crashes stay contained inside the worker and never bring down the host process.
 */
export class WorkerIsolatedAdapter implements LifecycleAdapter {
  private readonly entryPath: string;
  private readonly memoryMb: number;
  private readonly evalSource: boolean;
  private readonly requestTimeoutMs: number;
  private readonly onCrash: ((moduleId: string, error: string) => void) | undefined;

  private worker: Worker | undefined;
  private moduleId = 'isolated.worker';
  private nextId = 1;
  private readonly pending = new Map<number, PendingCall>();
  private crashed = false;
  private lastError: string | undefined;
  private lastContext: LifecycleContext | undefined;

  constructor(options: WorkerAdapterOptions) {
    this.entryPath = options.entryPath;
    this.memoryMb = Math.max(8, Math.floor(options.memoryMb));
    this.evalSource = options.evalSource ?? false;
    this.requestTimeoutMs = options.requestTimeoutMs ?? 5_000;
    this.onCrash = options.onCrash;
  }

  getThreadId(): number | undefined {
    return this.worker?.threadId;
  }

  getMemoryLimitMb(): number {
    return this.memoryMb;
  }

  async init(ctx: LifecycleContext): Promise<LifecycleResult> {
    this.moduleId = ctx.moduleId;
    this.lastContext = ctx;
    this.spawnWorker();
    const res = await this.sendRequest({ op: 'init', moduleId: ctx.moduleId, payload: ctx.config ?? {} });
    return res.ok ? { ok: true } : { ok: false, error: res.error ?? 'worker init failed' };
  }

  async start(): Promise<LifecycleResult> {
    if (this.worker === undefined) return { ok: false, error: 'worker not initialized' };
    const res = await this.sendRequest({ op: 'start' });
    return res.ok ? { ok: true } : { ok: false, error: res.error ?? 'worker start failed' };
  }

  async stop(): Promise<LifecycleResult> {
    const active = this.worker;
    if (active === undefined) return { ok: true };
    try {
      await this.sendRequest({ op: 'stop' }).catch(() => undefined);
    } finally {
      this.rejectAll(new Error('worker stopped'));
      this.worker = undefined;
      await active.terminate().catch(() => undefined);
    }
    return { ok: true };
  }

  async health(): Promise<HealthStatus> {
    if (this.worker === undefined || this.crashed) {
      return {
        state: 'unhealthy',
        checkedAt: new Date().toISOString(),
        detail: this.lastError ?? 'worker is not running',
      };
    }
    try {
      const res = await this.sendRequest({ op: 'health' });
      if (!res.ok) {
        return { state: 'unhealthy', checkedAt: new Date().toISOString(), detail: res.error ?? 'worker unhealthy' };
      }
      const value = res.value as Partial<HealthStatus> | undefined;
      return {
        state: value?.state ?? 'healthy',
        checkedAt: value?.checkedAt ?? new Date().toISOString(),
        ...(value?.detail !== undefined ? { detail: value.detail } : {}),
      };
    } catch (error) {
      return {
        state: 'unhealthy',
        checkedAt: new Date().toISOString(),
        detail: error instanceof Error ? error.message : 'worker health failed',
      };
    }
  }

  async invoke(address: string, payload: unknown): Promise<IsolatedResponseMessage> {
    if (this.worker === undefined || this.crashed) {
      return { id: 0, ok: false, error: this.lastError ?? 'worker unavailable' };
    }
    return this.sendRequest({ op: 'invoke', address, payload });
  }

  async recover(): Promise<LifecycleResult> {
    await this.stop();
    this.crashed = false;
    this.lastError = undefined;
    if (this.lastContext === undefined) {
      return { ok: false, error: 'missing lifecycle context for worker recovery' };
    }
    const initRes = await this.init(this.lastContext);
    if (!initRes.ok) return initRes;
    return this.start();
  }

  private spawnWorker(): void {
    const worker = new Worker(this.entryPath, {
      eval: this.evalSource,
      resourceLimits: {
        maxOldGenerationSizeMb: this.memoryMb,
        maxYoungGenerationSizeMb: Math.max(4, Math.min(32, Math.floor(this.memoryMb / 2))),
      },
    });
    this.crashed = false;
    this.lastError = undefined;
    this.worker = worker;

    worker.on('message', (raw) => {
      const msg = raw as Partial<IsolatedResponseMessage> | null;
      if (msg === null || typeof msg !== 'object' || typeof msg.id !== 'number') return;
      const entry = this.pending.get(msg.id);
      if (entry === undefined) return;
      clearTimeout(entry.timer);
      this.pending.delete(msg.id);
      entry.resolve({
        id: msg.id,
        ok: msg.ok === true,
        ...(msg.value !== undefined ? { value: msg.value } : {}),
        ...(typeof msg.error === 'string' ? { error: msg.error } : {}),
      });
    });

    worker.on('error', (error) => {
      if (this.worker !== worker) return;
      this.handleCrash(error.message);
    });

    worker.on('exit', (code) => {
      if (this.worker !== worker) return;
      if (code !== 0) {
        this.handleCrash(`worker exited with code ${code}`);
      }
    });
  }

  private handleCrash(message: string): void {
    this.crashed = true;
    this.lastError = message;
    this.worker = undefined;
    this.rejectAll(new Error(message));
    this.onCrash?.(this.moduleId, message);
  }

  private rejectAll(error: Error): void {
    for (const [id, pending] of this.pending.entries()) {
      clearTimeout(pending.timer);
      pending.reject(error);
      this.pending.delete(id);
    }
  }

  private sendRequest(request: Omit<IsolatedRequestMessage, 'id'>): Promise<IsolatedResponseMessage> {
    const worker = this.worker;
    if (worker === undefined) {
      return Promise.reject(new Error('worker is not running'));
    }
    const id = this.nextId;
    this.nextId += 1;
    return new Promise<IsolatedResponseMessage>((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pending.delete(id);
        reject(new Error(`worker request ${request.op} timed out after ${this.requestTimeoutMs}ms`));
      }, this.requestTimeoutMs);
      this.pending.set(id, { resolve, reject, timer });
      worker.postMessage({ ...request, id });
    });
  }
}
