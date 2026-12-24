import { randomUUID } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import type { ScheduleCreateInput, ScheduledJobRecord, ScheduleKind } from '../../contracts/scheduler@1.js';
import type { TaskOperationRecord } from '../../contracts/tasks@1.js';
import type { HealthStatus, LifecycleAdapter, LifecycleContext, LifecycleResult } from '../../core/lifecycle/dependency-plan.js';

const VALID_KINDS = new Set<ScheduleKind>(['interval', 'delay', 'event']);

export class SchedulerModule implements LifecycleAdapter {
  private ctx: LifecycleContext | undefined;
  private storagePath: string | undefined;
  private started = false;
  private jobs = new Map<string, ScheduledJobRecord>();
  private tickTimer: ReturnType<typeof setInterval> | undefined;
  private unsubscribeEvents: (() => void) | undefined;

  constructor(private readonly overrideStoragePath?: string) {}

  init(ctx: LifecycleContext): LifecycleResult {
    this.ctx = ctx;
    this.storagePath = this.overrideStoragePath ?? (typeof ctx.config?.storagePath === 'string' ? ctx.config.storagePath : undefined);
    this.load();
    const caps = ctx.capabilities;
    if (caps !== undefined) {
      caps.registerHandler('scheduler.create@1', ctx.moduleId, (payload) => this.create(payload));
      caps.registerHandler('scheduler.list@1', ctx.moduleId, () => [...this.jobs.values()].map(j => structuredClone(j)));
      caps.registerHandler('scheduler.pause@1', ctx.moduleId, (payload) => this.setStatus(payload, 'paused'));
      caps.registerHandler('scheduler.resume@1', ctx.moduleId, (payload) => this.setStatus(payload, 'active'));
      caps.registerHandler('scheduler.delete@1', ctx.moduleId, (payload) => this.remove(payload));
      caps.registerHandler('scheduler.trigger@1', ctx.moduleId, async (payload) => this.trigger(payload));
    }
    return { ok: true };
  }

  start(): LifecycleResult {
    this.started = true;
    this.ctx?.capabilities?.markModuleActive(this.ctx.moduleId);
    this.tickTimer = setInterval(() => {
      void this.tick();
    }, 5000);
    if (typeof this.tickTimer === 'object' && this.tickTimer !== null && 'unref' in this.tickTimer && typeof (this.tickTimer as { unref?: () => void }).unref === 'function') {
      (this.tickTimer as { unref: () => void }).unref();
    }
    if (this.ctx?.events !== undefined) {
      this.unsubscribeEvents = this.ctx.events.observe((env) => {
        if (!this.started) return;
        for (const job of this.jobs.values()) {
          if (job.status === 'active' && job.kind === 'event' && job.eventPattern && env.eventName.includes(job.eventPattern)) {
            void this.dispatchJob(job.jobId).catch(() => undefined);
          }
        }
      });
    }
    return { ok: true };
  }

  stop(): LifecycleResult {
    this.started = false;
    if (this.tickTimer !== undefined) {
      clearInterval(this.tickTimer);
      this.tickTimer = undefined;
    }
    this.unsubscribeEvents?.();
    this.unsubscribeEvents = undefined;
    this.ctx?.capabilities?.markModuleUnavailable(this.ctx.moduleId, 'scheduler stopped');
    return { ok: true };
  }

  health(): HealthStatus {
    return { state: this.started ? 'healthy' : 'unavailable', checkedAt: new Date().toISOString(), detail: `jobs=${this.jobs.size}` };
  }

  private ensureRunning(): void {
    if (!this.started) throw new Error('Scheduler module is stopped');
  }

  private load(): void {
    if (this.storagePath === undefined || !existsSync(this.storagePath)) return;
    try {
      const parsed = JSON.parse(readFileSync(this.storagePath, 'utf8')) as { jobs?: ScheduledJobRecord[] };
      if (Array.isArray(parsed.jobs)) {
        for (const j of parsed.jobs) if (j && typeof j.jobId === 'string') this.jobs.set(j.jobId, j);
      }
    } catch {
      // Keep empty map.
    }
  }

  private persist(): void {
    if (this.storagePath === undefined) return;
    mkdirSync(dirname(this.storagePath), { recursive: true });
    const tmp = `${this.storagePath}.${process.pid}.${randomUUID()}.tmp`;
    writeFileSync(tmp, JSON.stringify({ version: 1, jobs: [...this.jobs.values()] }, null, 2) + '\n', 'utf8');
    renameSync(tmp, this.storagePath);
  }

  private create(raw: unknown): ScheduledJobRecord {
    this.ensureRunning();
    const rec = (typeof raw === 'object' && raw !== null ? raw : {}) as Partial<ScheduleCreateInput>;
    const name = typeof rec.name === 'string' ? rec.name.trim().slice(0, 120) : '';
    const goal = typeof rec.goal === 'string' ? rec.goal.trim().slice(0, 2000) : '';
    const kind: ScheduleKind = typeof rec.kind === 'string' && VALID_KINDS.has(rec.kind) ? rec.kind : 'interval';
    if (!name || !goal) throw new TypeError('scheduler.create requires name and goal');
    const now = Date.now();
    const intervalMs = kind === 'interval' ? Math.max(10_000, Math.round(rec.intervalMs ?? 60_000)) : undefined;
    const delayMs = kind === 'delay' ? Math.max(5_000, Math.round(rec.delayMs ?? 30_000)) : undefined;
    const job: ScheduledJobRecord = {
      jobId: `job_${randomUUID().slice(0, 10)}`,
      name,
      description: typeof rec.description === 'string' ? rec.description.trim().slice(0, 400) : '',
      kind,
      targetType: rec.targetType === 'orchestrator' ? 'orchestrator' : 'task',
      goal,
      ...(typeof rec.agentId === 'string' && rec.agentId.trim() ? { agentId: rec.agentId.trim() } : {}),
      ...(typeof rec.projectId === 'string' && rec.projectId.trim() ? { projectId: rec.projectId.trim() } : {}),
      ...(intervalMs !== undefined ? { intervalMs, nextRunAt: new Date(now + intervalMs).toISOString() } : {}),
      ...(delayMs !== undefined ? { runAt: new Date(now + delayMs).toISOString(), nextRunAt: new Date(now + delayMs).toISOString() } : {}),
      ...(kind === 'event' && typeof rec.eventPattern === 'string' && rec.eventPattern.trim() ? { eventPattern: rec.eventPattern.trim() } : {}),
      maxRetries: typeof rec.maxRetries === 'number' && Number.isInteger(rec.maxRetries) ? Math.max(0, Math.min(5, rec.maxRetries)) : 2,
      retryCount: 0,
      status: 'active',
      runCount: 0,
      createdAt: new Date(now).toISOString(),
      updatedAt: new Date(now).toISOString(),
    };
    this.jobs.set(job.jobId, job);
    this.persist();
    return structuredClone(job);
  }

  private async tick(): Promise<void> {
    if (!this.started) return;
    const now = Date.now();
    for (const job of this.jobs.values()) {
      if (job.status !== 'active' || job.nextRunAt === undefined) continue;
      if (Date.parse(job.nextRunAt) <= now) {
        await this.dispatchJob(job.jobId).catch(() => undefined);
      }
    }
  }

  private async dispatchJob(jobId: string): Promise<ScheduledJobRecord> {
    const job = this.jobs.get(jobId);
    if (!job) throw new Error(`Job not found: ${jobId}`);
    const now = Date.now();
    job.lastRunAt = new Date(now).toISOString();
    job.runCount += 1;
    try {
      if (job.targetType === 'orchestrator') {
        const res = await this.ctx?.capabilities?.invoke<unknown, { runId: string }>('orchestrator.plan@1', {
          goal: job.goal,
          ...(job.projectId !== undefined ? { projectId: job.projectId } : {}),
        });
        if (!res?.ok) throw new Error(res?.error.message ?? 'orchestrator.plan unavailable');
        job.lastOperationId = res.value.runId;
      } else {
        const res = await this.ctx?.capabilities?.invoke<unknown, TaskOperationRecord>('tasks.create@1', {
          title: `[Schedule] ${job.name}`,
          description: job.goal,
          ...(job.agentId !== undefined ? { assigneeAgentId: job.agentId } : {}),
          ...(job.projectId !== undefined ? { projectId: job.projectId } : {}),
          metadata: { jobId: job.jobId },
        });
        if (!res?.ok) throw new Error(res?.error.message ?? 'tasks.create unavailable');
        job.lastOperationId = res.value.operationId;
      }
      job.retryCount = 0;
      delete job.lastError;
      if (job.kind === 'delay') {
        job.status = 'completed';
        delete job.nextRunAt;
      } else if (job.kind === 'interval' && job.intervalMs !== undefined) {
        job.nextRunAt = new Date(now + job.intervalMs).toISOString();
      }
    } catch (error) {
      job.retryCount += 1;
      job.lastError = error instanceof Error ? error.message : String(error);
      if (job.retryCount > job.maxRetries) job.status = 'error';
    }
    job.updatedAt = new Date(now).toISOString();
    this.persist();
    void this.ctx?.events?.publish({
      eventId: randomUUID(),
      eventName: 'scheduler.job.triggered',
      contractVersion: '1.0.0',
      timestamp: job.updatedAt,
      sourceModuleId: this.ctx.moduleId,
      payload: { jobId: job.jobId, lastOperationId: job.lastOperationId, status: job.status },
    }).catch(() => undefined);
    return structuredClone(job);
  }

  private async trigger(raw: unknown): Promise<ScheduledJobRecord> {
    this.ensureRunning();
    const id = typeof raw === 'string' ? raw.trim() : typeof (raw as { jobId?: unknown })?.jobId === 'string' ? String((raw as { jobId: string }).jobId).trim() : '';
    return this.dispatchJob(id);
  }

  private setStatus(raw: unknown, status: 'paused' | 'active'): ScheduledJobRecord {
    this.ensureRunning();
    const id = typeof raw === 'string' ? raw.trim() : typeof (raw as { jobId?: unknown })?.jobId === 'string' ? String((raw as { jobId: string }).jobId).trim() : '';
    const job = this.jobs.get(id);
    if (!job) throw new Error(`Job not found: ${id}`);
    job.status = status;
    job.updatedAt = new Date().toISOString();
    this.persist();
    return structuredClone(job);
  }

  private remove(raw: unknown): { deleted: boolean; jobId: string } {
    this.ensureRunning();
    const id = typeof raw === 'string' ? raw.trim() : typeof (raw as { jobId?: unknown })?.jobId === 'string' ? String((raw as { jobId: string }).jobId).trim() : '';
    if (!this.jobs.delete(id)) throw new Error(`Job not found: ${id}`);
    this.persist();
    return { deleted: true, jobId: id };
  }
}

export function createSchedulerAdapter(storagePath?: string): SchedulerModule {
  return new SchedulerModule(storagePath);
}
