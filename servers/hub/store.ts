import { randomUUID } from 'node:crypto';
import { closeSync, existsSync, mkdirSync, openSync, readFileSync, renameSync, unlinkSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import type {
  HubCheckpoint,
  HubMessage,
  HubMessageRole,
  HubRecoverySnapshot,
  HubRequestRecord,
  HubSession,
  HubStoreFile,
  HubTaskState,
  HubTaskStatus,
} from './types.js';

export interface CreateSessionInput {
  sessionId?: string;
  agentId: string;
  modelId: string;
  goal?: string;
  conversationContext?: HubMessage[];
}

export interface AppendMessageInput {
  role: HubMessageRole;
  content: string;
  metadata?: Record<string, unknown>;
}

export interface UpdateTaskInput {
  goal?: string;
  status?: HubTaskStatus;
  step?: string;
  appendIntermediateResult?: unknown;
  metadata?: Record<string, unknown>;
}

export interface CreateRequestInput {
  requestId?: string;
  modelId?: string;
  input: unknown;
  idempotencyKey?: string;
}

export interface CompleteRequestInput {
  status: 'completed' | 'failed' | 'interrupted';
  partialOutput?: string;
  result?: unknown;
  error?: string;
}

/**
 * Persistent session/checkpoint store for HUB.
 * Uses synchronous disk I/O with unique temporary files and atomic rename;
 * suitable for the current single-process scale (migrate to async I/O when volume grows).
 * Acquires an exclusive lockfile per storagePath and refuses a second live instance.
 */
export class HubSessionStore {
  private readonly sessions = new Map<string, HubSession>();
  private readonly storagePath: string | undefined;
  private readonly lockPath: string | undefined;
  private lockAcquired = false;
  private checkpointSeq = 0;

  constructor(storagePath?: string) {
    this.storagePath = storagePath;
    this.lockPath = storagePath !== undefined ? `${storagePath}.lock` : undefined;
    if (this.storagePath !== undefined) {
      this.acquireLock(this.storagePath);
      try {
        this.loadFromDisk(this.storagePath);
      } catch (error) {
        this.releaseLock();
        throw error;
      }
    }
  }

  close(): void {
    this.releaseLock();
  }

  getStoragePath(): string | undefined {
    return this.storagePath;
  }

  createSession(input: CreateSessionInput): HubSession {
    if (input.agentId.trim().length === 0) throw new TypeError('agentId is required');
    if (input.modelId.trim().length === 0) throw new TypeError('modelId is required');
    const sessionId = input.sessionId && input.sessionId.trim().length > 0
      ? input.sessionId.trim()
      : `sess_${randomUUID()}`;
    if (this.sessions.has(sessionId)) {
      throw new Error(`Session already exists: ${sessionId}`);
    }
    const now = new Date().toISOString();
    const session: HubSession = {
      sessionId,
      agentId: input.agentId.trim(),
      modelId: input.modelId.trim(),
      conversationContext: input.conversationContext ? [...input.conversationContext] : [],
      taskState: {
        goal: input.goal ?? '',
        status: 'idle',
        intermediateResults: [],
        updatedAt: now,
      },
      requestState: [],
      recoveryState: {
        status: 'active',
        lastHeartbeatAt: now,
        interruptedRequestIds: [],
        resumeCursor: input.conversationContext?.length ?? 0,
      },
      createdAt: now,
      updatedAt: now,
    };
    this.sessions.set(sessionId, session);
    this.persist();
    return session;
  }

  getSession(sessionId: string): HubSession | undefined {
    return this.sessions.get(sessionId);
  }

  listSessions(filter: { agentId?: string; recoveryStatus?: string } = {}): HubSession[] {
    return [...this.sessions.values()].filter(session => {
      if (filter.agentId !== undefined && session.agentId !== filter.agentId) return false;
      if (filter.recoveryStatus !== undefined && session.recoveryState.status !== filter.recoveryStatus) return false;
      return true;
    });
  }

  countRecoverable(): number {
    let count = 0;
    for (const session of this.sessions.values()) {
      if (session.recoveryState.status === 'recoverable') count += 1;
    }
    return count;
  }

  appendMessage(sessionId: string, input: AppendMessageInput): HubSession {
    const current = this.requireSession(sessionId);
    const now = new Date().toISOString();
    const message: HubMessage = {
      id: `msg_${randomUUID()}`,
      role: input.role,
      content: input.content,
      timestamp: now,
      ...(input.metadata !== undefined ? { metadata: input.metadata } : {}),
    };
    const conversationContext = [...current.conversationContext, message];
    const updated: HubSession = {
      ...current,
      conversationContext,
      recoveryState: {
        ...current.recoveryState,
        lastHeartbeatAt: now,
        resumeCursor: conversationContext.length,
      },
      updatedAt: now,
    };
    this.sessions.set(sessionId, updated);
    this.persist();
    return updated;
  }

  updateTask(sessionId: string, input: UpdateTaskInput): HubSession {
    const current = this.requireSession(sessionId);
    const now = new Date().toISOString();
    const taskState: HubTaskState = {
      goal: input.goal ?? current.taskState.goal,
      status: input.status ?? current.taskState.status,
      ...(input.step !== undefined
        ? { step: input.step }
        : current.taskState.step !== undefined
          ? { step: current.taskState.step }
          : {}),
      intermediateResults: input.appendIntermediateResult !== undefined
        ? [...current.taskState.intermediateResults, input.appendIntermediateResult]
        : current.taskState.intermediateResults,
      updatedAt: now,
      ...(input.metadata !== undefined
        ? { metadata: input.metadata }
        : current.taskState.metadata !== undefined
          ? { metadata: current.taskState.metadata }
          : {}),
    };
    const updated: HubSession = {
      ...current,
      taskState,
      recoveryState: {
        ...current.recoveryState,
        lastHeartbeatAt: now,
      },
      updatedAt: now,
    };
    this.sessions.set(sessionId, updated);
    this.persist();
    return updated;
  }

  recordRequest(sessionId: string, input: CreateRequestInput): { session: HubSession; request: HubRequestRecord } {
    const current = this.requireSession(sessionId);
    if (input.idempotencyKey !== undefined) {
      const existing = current.requestState.find(item => item.idempotencyKey === input.idempotencyKey);
      if (existing !== undefined) {
        return { session: current, request: existing };
      }
    }
    const now = new Date().toISOString();
    const request: HubRequestRecord = {
      requestId: input.requestId && input.requestId.trim().length > 0 ? input.requestId.trim() : `req_${randomUUID()}`,
      modelId: input.modelId ?? current.modelId,
      status: 'pending',
      input: input.input,
      ...(input.idempotencyKey !== undefined ? { idempotencyKey: input.idempotencyKey } : {}),
      createdAt: now,
      updatedAt: now,
    };
    const updated: HubSession = {
      ...current,
      requestState: [...current.requestState, request],
      recoveryState: {
        ...current.recoveryState,
        lastHeartbeatAt: now,
      },
      updatedAt: now,
    };
    this.sessions.set(sessionId, updated);
    this.persist();
    return { session: updated, request };
  }

  updateRequest(sessionId: string, requestId: string, input: CompleteRequestInput): HubSession {
    const current = this.requireSession(sessionId);
    const now = new Date().toISOString();
    let found = false;
    const requestState = current.requestState.map((item): HubRequestRecord => {
      if (item.requestId !== requestId) return item;
      found = true;
      return {
        ...item,
        status: input.status,
        ...(input.partialOutput !== undefined ? { partialOutput: input.partialOutput } : {}),
        ...(input.result !== undefined ? { result: input.result } : {}),
        ...(input.error !== undefined ? { error: input.error } : {}),
        updatedAt: now,
      };
    });
    if (!found) throw new Error(`Request not found: ${requestId}`);

    const interruptedRequestIds = requestState
      .filter(item => item.status === 'interrupted')
      .map(item => item.requestId);
    const recoveryStatus = interruptedRequestIds.length > 0 ? 'recoverable' : current.recoveryState.status;

    const updated: HubSession = {
      ...current,
      requestState,
      recoveryState: {
        ...current.recoveryState,
        status: recoveryStatus,
        lastHeartbeatAt: now,
        interruptedRequestIds,
        ...(input.error !== undefined ? { lastError: input.error } : {}),
      },
      updatedAt: now,
    };
    this.sessions.set(sessionId, updated);
    this.persist();
    return updated;
  }

  createCheckpoint(sessionId: string, summary?: string): HubSession {
    const current = this.requireSession(sessionId);
    const now = new Date().toISOString();
    this.checkpointSeq += 1;
    const lastRequest = current.requestState[current.requestState.length - 1];
    const checkpoint: HubCheckpoint = {
      checkpointId: `chk_${randomUUID()}`,
      sequence: this.checkpointSeq,
      createdAt: now,
      ...(summary !== undefined ? { summary } : {}),
      conversationLength: current.conversationContext.length,
      taskState: structuredClone(current.taskState),
      ...(lastRequest !== undefined ? { lastRequestId: lastRequest.requestId } : {}),
    };
    const updated: HubSession = {
      ...current,
      checkpoint,
      recoveryState: {
        ...current.recoveryState,
        lastHeartbeatAt: now,
        resumeCursor: current.conversationContext.length,
      },
      updatedAt: now,
    };
    this.sessions.set(sessionId, updated);
    this.persist();
    return updated;
  }

  recoverSession(sessionId: string): HubRecoverySnapshot {
    const current = this.requireSession(sessionId);
    const now = new Date().toISOString();
    const interruptedRequests = current.requestState.filter(item => item.status === 'interrupted');
    const restoredTaskState = current.checkpoint?.taskState ?? current.taskState;

    const updated: HubSession = {
      ...current,
      taskState: restoredTaskState,
      recoveryState: {
        status: 'recovered',
        lastHeartbeatAt: now,
        interruptedRequestIds: interruptedRequests.map(item => item.requestId),
        recoveredAt: now,
        resumeCursor: current.checkpoint?.conversationLength ?? current.conversationContext.length,
        ...(current.recoveryState.lastError !== undefined ? { lastError: current.recoveryState.lastError } : {}),
      },
      updatedAt: now,
    };
    this.sessions.set(sessionId, updated);
    this.persist();

    return {
      session: updated,
      resumeFromCheckpoint: current.checkpoint ?? null,
      interruptedRequests,
      conversationContext: updated.conversationContext,
      taskState: updated.taskState,
    };
  }

  deleteSession(sessionId: string): boolean {
    const deleted = this.sessions.delete(sessionId);
    if (deleted) this.persist();
    return deleted;
  }

  private requireSession(sessionId: string): HubSession {
    const session = this.sessions.get(sessionId);
    if (session === undefined) throw new Error(`Session not found: ${sessionId}`);
    return session;
  }

  private loadFromDisk(path: string): void {
    if (!existsSync(path)) return;
    const raw = readFileSync(path, 'utf8');
    const parsed = JSON.parse(raw) as HubStoreFile;
    if (!parsed || parsed.version !== 1 || !Array.isArray(parsed.sessions)) {
      throw new Error(`Unsupported HUB store format at ${path}`);
    }
    const now = new Date().toISOString();
    let migrated = false;

    for (const stored of parsed.sessions) {
      if (stored.checkpoint && stored.checkpoint.sequence > this.checkpointSeq) {
        this.checkpointSeq = stored.checkpoint.sequence;
      }
      // Any request that was still in-flight when the previous process stopped becomes interrupted/recoverable.
      let hadPending = false;
      const requestState = stored.requestState.map((item: HubRequestRecord): HubRequestRecord => {
        if (item.status !== 'pending') return item;
        hadPending = true;
        return {
          ...item,
          status: 'interrupted',
          error: item.error ?? 'process restarted while request was in flight',
          updatedAt: now,
        };
      });
      if (hadPending) migrated = true;
      const interruptedIds = requestState
        .filter((item: HubRequestRecord) => item.status === 'interrupted')
        .map((item: HubRequestRecord) => item.requestId);
      const shouldMarkRecoverable = hadPending || stored.recoveryState.status === 'active' || stored.recoveryState.status === 'recoverable';
      const restored: HubSession = {
        ...stored,
        requestState,
        recoveryState: {
          ...stored.recoveryState,
          status: shouldMarkRecoverable ? 'recoverable' : stored.recoveryState.status,
          interruptedRequestIds: interruptedIds,
          lastHeartbeatAt: stored.recoveryState.lastHeartbeatAt,
        },
      };
      this.sessions.set(restored.sessionId, restored);
    }

    if (migrated) this.persist();
  }

  private acquireLock(storagePath: string): void {
    const lockPath = this.lockPath;
    if (lockPath === undefined) return;
    mkdirSync(dirname(storagePath), { recursive: true });
    for (let attempt = 0; attempt < 2; attempt += 1) {
      let descriptor: number | undefined;
      try {
        descriptor = openSync(lockPath, 'wx');
        writeFileSync(descriptor, String(process.pid), 'utf8');
        this.lockAcquired = true;
        return;
      } catch (error) {
        const code = (error as { code?: unknown } | null)?.code;
        if (code !== 'EEXIST') throw error;
        let lockPid = 'unknown';
        try { lockPid = readFileSync(lockPath, 'utf8').trim() || 'unknown'; } catch {}
        if (/^\d+$/.test(lockPid) && !isPidAlive(Number(lockPid))) {
          try { unlinkSync(lockPath); } catch {}
          continue;
        }
        throw new Error(`HUB storage is already locked by PID ${lockPid}: ${storagePath}`);
      } finally {
        if (descriptor !== undefined) {
          try { closeSync(descriptor); } catch {}
        }
      }
    }
    throw new Error(`Unable to acquire HUB storage lock: ${lockPath}`);
  }

  private releaseLock(): void {
    if (!this.lockAcquired || this.lockPath === undefined) return;
    this.lockAcquired = false;
    try { unlinkSync(this.lockPath); } catch {}
  }

  private persist(): void {
    if (this.storagePath === undefined) return;
    mkdirSync(dirname(this.storagePath), { recursive: true });
    const payload: HubStoreFile = {
      version: 1,
      savedAt: new Date().toISOString(),
      sessions: [...this.sessions.values()],
    };
    const temporary = `${this.storagePath}.${process.pid}.${randomUUID()}.tmp`;
    writeFileSync(temporary, JSON.stringify(payload, null, 2) + '\n', 'utf8');
    renameSync(temporary, this.storagePath);
  }
}

function isPidAlive(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    const code = (error as { code?: unknown } | null)?.code;
    return code !== 'ESRCH';
  }
}
