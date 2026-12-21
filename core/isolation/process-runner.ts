import { fork } from 'node:child_process';
import type { ChildProcess } from 'node:child_process';
import type { HealthStatus, LifecycleAdapter, LifecycleContext, LifecycleResult } from '../lifecycle/dependency-plan.js';
import type { IsolatedRequestMessage, IsolatedResponseMessage } from './worker-runner.js';

export interface ProcessAdapterOptions {
  readonly entryPath: string;
  readonly requestTimeoutMs?: number;
  readonly stopTimeoutMs?: number;
  readonly onCrash?: (moduleId: string, error: string) => void;
  readonly onWarn?: (message: string) => void;
}

interface PendingIpcCall {
  resolve: (value: IsolatedResponseMessage) => void;
  reject: (error: Error) => void;
  timer: ReturnType<typeof setTimeout>;
}

/**
 * Lifecycle adapter proxy that runs an isolated module inside a dedicated
 * child process over Node IPC. Crashes stay contained inside the child process
 * and never bring down the host process.
 */
export class ProcessIsolatedAdapter implements LifecycleAdapter {
  private readonly entryPath: string;
  private readonly requestTimeoutMs: number;
  private readonly stopTimeoutMs: number;
  private readonly onCrash: ((moduleId: string, error: string) => void) | undefined;
  private readonly onWarn: ((message: string) => void) | undefined;

  private child: ChildProcess | undefined;
  private moduleId = 'isolated.process';
  private nextId = 1;
  private readonly pending = new Map<number, PendingIpcCall>();
  private crashed = false;
  private lastError: string | undefined;
  private lastContext: LifecycleContext | undefined;

  constructor(options: ProcessAdapterOptions) {
    this.entryPath = options.entryPath;
    this.requestTimeoutMs = options.requestTimeoutMs ?? 5_000;
    this.stopTimeoutMs = options.stopTimeoutMs ?? 5_000;
    this.onCrash = options.onCrash;
    this.onWarn = options.onWarn;
  }

  getPid(): number | undefined {
    return this.child?.pid;
  }

  async init(ctx: LifecycleContext): Promise<LifecycleResult> {
    this.moduleId = ctx.moduleId;
    this.lastContext = ctx;
    this.spawnChild();
    const res = await this.sendRequest({ op: 'init', moduleId: ctx.moduleId, payload: ctx.config ?? {} });
    return res.ok ? { ok: true } : { ok: false, error: res.error ?? 'child process init failed' };
  }

  async start(): Promise<LifecycleResult> {
    if (this.child === undefined) return { ok: false, error: 'child process not initialized' };
    const res = await this.sendRequest({ op: 'start' });
    return res.ok ? { ok: true } : { ok: false, error: res.error ?? 'child process start failed' };
  }

  async stop(): Promise<LifecycleResult> {
    const active = this.child;
    if (active === undefined) return { ok: true };
    try {
      await this.sendRequest({ op: 'stop' }).catch(() => undefined);
    } finally {
      this.rejectAll(new Error('child process stopped'));
      this.child = undefined;
      await this.terminateWithEscalation(active);
    }
    return { ok: true };
  }

  private async terminateWithEscalation(active: ChildProcess): Promise<void> {
    if (active.exitCode !== null && active.exitCode !== undefined) return;
    if (active.signalCode !== null && active.signalCode !== undefined) return;

    await new Promise<void>((resolveExit) => {
      let settled = false;
      const finish = (): void => {
        if (settled) return;
        settled = true;
        clearTimeout(killTimer);
        active.removeListener('exit', finish);
        resolveExit();
      };
      const killTimer = setTimeout(() => {
        const message = `[ProcessIsolatedAdapter] ${this.moduleId} (pid=${active.pid ?? 'unknown'}) ignored SIGTERM after ${this.stopTimeoutMs}ms; sending SIGKILL`;
        if (this.onWarn !== undefined) this.onWarn(message);
        else console.warn(message);
        try {
          active.kill('SIGKILL');
        } catch {
          finish();
        }
      }, this.stopTimeoutMs);
      active.once('exit', finish);
      try {
        active.kill('SIGTERM');
      } catch {
        finish();
      }
    });
  }

  async health(): Promise<HealthStatus> {
    if (this.child === undefined || this.crashed) {
      return {
        state: 'unhealthy',
        checkedAt: new Date().toISOString(),
        detail: this.lastError ?? 'child process is not running',
      };
    }
    try {
      const res = await this.sendRequest({ op: 'health' });
      if (!res.ok) {
        return { state: 'unhealthy', checkedAt: new Date().toISOString(), detail: res.error ?? 'child process unhealthy' };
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
        detail: error instanceof Error ? error.message : 'child process health failed',
      };
    }
  }

  async invoke(address: string, payload: unknown): Promise<IsolatedResponseMessage> {
    if (this.child === undefined || this.crashed) {
      return { id: 0, ok: false, error: this.lastError ?? 'child process unavailable' };
    }
    return this.sendRequest({ op: 'invoke', address, payload });
  }

  async recover(): Promise<LifecycleResult> {
    await this.stop();
    this.crashed = false;
    this.lastError = undefined;
    if (this.lastContext === undefined) {
      return { ok: false, error: 'missing lifecycle context for child process recovery' };
    }
    const initRes = await this.init(this.lastContext);
    if (!initRes.ok) return initRes;
    return this.start();
  }

  private spawnChild(): void {
    const child = fork(this.entryPath, [], { execArgv: [], silent: true });
    this.crashed = false;
    this.lastError = undefined;
    this.child = child;

    child.on('message', (raw) => {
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

    child.on('error', (error) => {
      if (this.child !== child) return;
      this.handleCrash(error.message);
    });

    child.on('exit', (code, signal) => {
      if (this.child !== child) return;
      if (code !== 0 || signal !== null) {
        this.handleCrash(`child process exited (code=${code ?? 'null'}, signal=${signal ?? 'null'})`);
      }
    });
  }

  private handleCrash(message: string): void {
    this.crashed = true;
    this.lastError = message;
    this.child = undefined;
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
    const child = this.child;
    if (child === undefined) {
      return Promise.reject(new Error('child process is not running'));
    }
    const id = this.nextId;
    this.nextId += 1;
    return new Promise<IsolatedResponseMessage>((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pending.delete(id);
        reject(new Error(`child process request ${request.op} timed out after ${this.requestTimeoutMs}ms`));
      }, this.requestTimeoutMs);
      this.pending.set(id, { resolve, reject, timer });
      child.send({ ...request, id });
    });
  }
}
