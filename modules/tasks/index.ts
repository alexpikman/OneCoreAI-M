import { randomUUID } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import type { TaskCreateInput, TaskOperationRecord, TaskPriority, TaskStatus } from '../../contracts/tasks@1.js';
import type { HealthStatus, LifecycleAdapter, LifecycleContext, LifecycleResult } from '../../core/lifecycle/dependency-plan.js';

const PRIORITY_WEIGHT: Record<TaskPriority, number> = { urgent: 0, high: 1, normal: 2, low: 3 };
const VALID_STATUSES = new Set<TaskStatus>(['queued', 'running', 'waiting_approval', 'paused', 'completed', 'failed', 'cancelled']);
const VALID_PRIORITIES = new Set<TaskPriority>(['low', 'normal', 'high', 'urgent']);

export class TasksModule implements LifecycleAdapter {
  private ctx: LifecycleContext | undefined;
  private storagePath: string | undefined;
  private started = false;
  private tasks = new Map<string, TaskOperationRecord>();
  private hubSyncHook: ((task: TaskOperationRecord) => Promise<void>) | undefined;

  constructor(private readonly overrideStoragePath?: string) {}

  setHubSyncHook(hook: (task: TaskOperationRecord) => Promise<void>): void {
    this.hubSyncHook = hook;
  }

  init(ctx: LifecycleContext): LifecycleResult {
    this.ctx = ctx;
    this.storagePath = this.overrideStoragePath ?? (typeof ctx.config?.storagePath === 'string' ? ctx.config.storagePath : undefined);
    this.load();
    const caps = ctx.capabilities;
    if (caps !== undefined) {
      caps.registerHandler('tasks.create@1', ctx.moduleId, async (payload) => this.create(payload));
      caps.registerHandler('tasks.list@1', ctx.moduleId, (payload) => this.list(payload));
      caps.registerHandler('tasks.get@1', ctx.moduleId, (payload) => this.get(payload));
      caps.registerHandler('tasks.update@1', ctx.moduleId, async (payload) => this.update(payload));
      caps.registerHandler('tasks.cancel@1', ctx.moduleId, async (payload) => this.cancel(payload));
      caps.registerHandler('tasks.retry@1', ctx.moduleId, async (payload) => this.retry(payload));
      caps.registerHandler('tasks.checkpoint@1', ctx.moduleId, async (payload) => this.checkpoint(payload));
    }
    return { ok: true };
  }

  start(): LifecycleResult {
    this.started = true;
    this.ctx?.capabilities?.markModuleActive(this.ctx.moduleId);
    return { ok: true };
  }

  stop(): LifecycleResult {
    this.started = false;
    this.ctx?.capabilities?.markModuleUnavailable(this.ctx.moduleId, 'tasks stopped');
    return { ok: true };
  }

  health(): HealthStatus {
    return { state: this.started ? 'healthy' : 'unavailable', checkedAt: new Date().toISOString(), detail: `tasks=${this.tasks.size}` };
  }

  private ensureRunning(): void {
    if (!this.started) throw new Error('Tasks module is stopped');
  }

  private load(): void {
    if (this.storagePath === undefined || !existsSync(this.storagePath)) return;
    try {
      const parsed = JSON.parse(readFileSync(this.storagePath, 'utf8')) as { tasks?: TaskOperationRecord[] };
      if (Array.isArray(parsed.tasks)) {
        for (const t of parsed.tasks) {
          if (t && typeof t.operationId === 'string') this.tasks.set(t.operationId, t);
        }
      }
    } catch {
      // Keep empty map.
    }
  }

  private persist(): void {
    if (this.storagePath === undefined) return;
    mkdirSync(dirname(this.storagePath), { recursive: true });
    const tmp = `${this.storagePath}.${process.pid}.${randomUUID()}.tmp`;
    writeFileSync(tmp, JSON.stringify({ version: 1, tasks: [...this.tasks.values()].slice(-1000) }, null, 2) + '\n', 'utf8');
    renameSync(tmp, this.storagePath);
  }

  private emit(eventName: string, task: TaskOperationRecord): void {
    if (this.hubSyncHook !== undefined && task.sessionId !== undefined) {
      void this.hubSyncHook(structuredClone(task)).catch(() => undefined);
    }
    void this.ctx?.events?.publish({
      eventId: randomUUID(),
      eventName,
      contractVersion: '1.0.0',
      timestamp: new Date().toISOString(),
      sourceModuleId: this.ctx.moduleId,
      payload: { operationId: task.operationId, parentOperationId: task.parentOperationId, status: task.status, progress: task.progress },
    }).catch(() => undefined);
  }

  private async create(raw: unknown): Promise<TaskOperationRecord> {
    this.ensureRunning();
    const rec = (typeof raw === 'object' && raw !== null ? raw : {}) as Partial<TaskCreateInput>;
    const title = typeof rec.title === 'string' ? rec.title.trim().slice(0, 160) : '';
    if (!title) throw new TypeError('tasks.create requires title');
    const now = new Date().toISOString();
    const task: TaskOperationRecord = {
      operationId: `op_${randomUUID().slice(0, 12)}`,
      ...(typeof rec.parentOperationId === 'string' && rec.parentOperationId.trim() ? { parentOperationId: rec.parentOperationId.trim() } : {}),
      title,
      description: typeof rec.description === 'string' ? rec.description.trim().slice(0, 4000) : '',
      status: 'queued',
      priority: typeof rec.priority === 'string' && VALID_PRIORITIES.has(rec.priority) ? rec.priority : 'normal',
      ...(typeof rec.assigneeAgentId === 'string' && rec.assigneeAgentId.trim() ? { assigneeAgentId: rec.assigneeAgentId.trim() } : {}),
      ...(typeof rec.projectId === 'string' && rec.projectId.trim() ? { projectId: rec.projectId.trim() } : {}),
      ...(typeof rec.sessionId === 'string' && rec.sessionId.trim() ? { sessionId: rec.sessionId.trim() } : {}),
      dependencies: Array.isArray(rec.dependencies) ? rec.dependencies.filter((x): x is string => typeof x === 'string') : [],
      progress: 0,
      attempts: 0,
      maxAttempts: typeof rec.maxAttempts === 'number' && Number.isInteger(rec.maxAttempts) ? Math.max(1, Math.min(10, rec.maxAttempts)) : 3,
      acceptanceCriteria: Array.isArray(rec.acceptanceCriteria) ? rec.acceptanceCriteria.filter((x): x is string => typeof x === 'string') : [],
      checkpoints: [],
      metadata: typeof rec.metadata === 'object' && rec.metadata !== null && !Array.isArray(rec.metadata) ? rec.metadata : {},
      createdAt: now,
      updatedAt: now,
    };
    this.tasks.set(task.operationId, task);
    this.persist();
    this.emit('tasks.created', task);
    return structuredClone(task);
  }

  private list(raw: unknown): TaskOperationRecord[] {
    this.ensureRunning();
    const rec = (typeof raw === 'object' && raw !== null ? raw : {}) as Record<string, unknown>;
    const status = typeof rec.status === 'string' && VALID_STATUSES.has(rec.status as TaskStatus) ? (rec.status as TaskStatus) : undefined;
    const projectId = typeof rec.projectId === 'string' && rec.projectId.trim() ? rec.projectId.trim() : undefined;
    return [...this.tasks.values()]
      .filter(t => (status === undefined || t.status === status) && (projectId === undefined || t.projectId === projectId))
      .sort((a, b) => PRIORITY_WEIGHT[a.priority] - PRIORITY_WEIGHT[b.priority] || Date.parse(b.createdAt) - Date.parse(a.createdAt))
      .map(t => structuredClone(t));
  }

  private get(raw: unknown): TaskOperationRecord | null {
    this.ensureRunning();
    const id = typeof raw === 'string' ? raw.trim() : typeof (raw as { operationId?: unknown })?.operationId === 'string' ? String((raw as { operationId: string }).operationId).trim() : '';
    const found = this.tasks.get(id);
    return found ? structuredClone(found) : null;
  }

  private async update(raw: unknown): Promise<TaskOperationRecord> {
    this.ensureRunning();
    const rec = (typeof raw === 'object' && raw !== null ? raw : {}) as Record<string, unknown>;
    const id = typeof rec.operationId === 'string' ? rec.operationId.trim() : '';
    const task = this.tasks.get(id);
    if (!task) throw new Error(`Task not found: ${id}`);
    const now = new Date().toISOString();
    if (typeof rec.status === 'string' && VALID_STATUSES.has(rec.status as TaskStatus)) {
      task.status = rec.status as TaskStatus;
      if (task.status === 'running' && task.startedAt === undefined) {
        task.startedAt = now;
        task.attempts += 1;
      }
      if (task.status === 'completed' || task.status === 'failed' || task.status === 'cancelled') {
        task.finishedAt = now;
      }
    }
    if (typeof rec.progress === 'number' && Number.isFinite(rec.progress)) {
      task.progress = Math.max(0, Math.min(100, Math.round(rec.progress)));
    }
    if ('result' in rec) task.result = rec.result;
    if (typeof rec.error === 'string') task.error = rec.error.slice(0, 2000);
    if (typeof rec.assigneeAgentId === 'string' && rec.assigneeAgentId.trim()) task.assigneeAgentId = rec.assigneeAgentId.trim();
    task.updatedAt = now;
    this.persist();
    this.emit('tasks.updated', task);
    return structuredClone(task);
  }

  private async cancel(raw: unknown): Promise<TaskOperationRecord> {
    this.ensureRunning();
    const id = typeof raw === 'string' ? raw.trim() : typeof (raw as { operationId?: unknown })?.operationId === 'string' ? String((raw as { operationId: string }).operationId).trim() : '';
    const task = this.tasks.get(id);
    if (!task) throw new Error(`Task not found: ${id}`);
    const now = new Date().toISOString();
    task.status = 'cancelled';
    task.finishedAt = now;
    task.updatedAt = now;
    // Cancel child operations in chain
    for (const child of this.tasks.values()) {
      if (child.parentOperationId === id && (child.status === 'queued' || child.status === 'running' || child.status === 'paused')) {
        child.status = 'cancelled';
        child.finishedAt = now;
        child.updatedAt = now;
      }
    }
    this.persist();
    this.emit('tasks.updated', task);
    return structuredClone(task);
  }

  private async retry(raw: unknown): Promise<TaskOperationRecord> {
    this.ensureRunning();
    const id = typeof raw === 'string' ? raw.trim() : typeof (raw as { operationId?: unknown })?.operationId === 'string' ? String((raw as { operationId: string }).operationId).trim() : '';
    const task = this.tasks.get(id);
    if (!task) throw new Error(`Task not found: ${id}`);
    if (task.attempts >= task.maxAttempts) {
      throw new Error(`Достигнут лимит попыток (${task.maxAttempts}) для задачи ${id}.`);
    }
    task.status = 'queued';
    delete task.error;
    delete task.finishedAt;
    task.updatedAt = new Date().toISOString();
    this.persist();
    this.emit('tasks.updated', task);
    return structuredClone(task);
  }

  private async checkpoint(raw: unknown): Promise<TaskOperationRecord> {
    this.ensureRunning();
    const rec = (typeof raw === 'object' && raw !== null ? raw : {}) as Record<string, unknown>;
    const id = typeof rec.operationId === 'string' ? rec.operationId.trim() : '';
    const task = this.tasks.get(id);
    if (!task) throw new Error(`Task not found: ${id}`);
    const progress = typeof rec.progress === 'number' && Number.isFinite(rec.progress) ? Math.max(0, Math.min(100, Math.round(rec.progress))) : task.progress;
    task.progress = progress;
    task.checkpoints.push({
      checkpointId: `chk_${randomUUID().slice(0, 8)}`,
      timestamp: new Date().toISOString(),
      progress,
      note: typeof rec.note === 'string' && rec.note.trim() ? rec.note.trim().slice(0, 300) : 'Checkpoint',
      ...(typeof rec.snapshot === 'object' && rec.snapshot !== null && !Array.isArray(rec.snapshot) ? { snapshot: rec.snapshot as Record<string, unknown> } : {}),
    });
    if (task.checkpoints.length > 50) task.checkpoints.shift();
    task.updatedAt = new Date().toISOString();
    this.persist();
    this.emit('tasks.checkpoint', task);
    return structuredClone(task);
  }
}

export function createTasksAdapter(storagePath?: string): TasksModule {
  return new TasksModule(storagePath);
}
