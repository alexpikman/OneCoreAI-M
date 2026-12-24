import { randomUUID } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import type { MemoryEntry, MemoryPrivacy, MemorySaveInput, MemoryScope, MemorySearchInput } from '../../contracts/memory@1.js';
import type { HealthStatus, LifecycleAdapter, LifecycleContext, LifecycleResult } from '../../core/lifecycle/dependency-plan.js';

const VALID_SCOPES = new Set<MemoryScope>(['global', 'agent', 'role', 'project', 'session', 'task']);
const VALID_PRIVACY = new Set<MemoryPrivacy>(['private', 'team', 'global']);

export class MemoryModule implements LifecycleAdapter {
  private ctx: LifecycleContext | undefined;
  private storagePath: string | undefined;
  private started = false;
  private entries: MemoryEntry[] = [];

  constructor(private readonly overrideStoragePath?: string) {}

  init(ctx: LifecycleContext): LifecycleResult {
    this.ctx = ctx;
    this.storagePath = this.overrideStoragePath ?? (typeof ctx.config?.storagePath === 'string' ? ctx.config.storagePath : undefined);
    this.load();
    const caps = ctx.capabilities;
    if (caps !== undefined) {
      caps.registerHandler('memory.save@1', ctx.moduleId, (payload) => this.save(payload));
      caps.registerHandler('memory.search@1', ctx.moduleId, (payload) => this.search(payload));
      caps.registerHandler('memory.list@1', ctx.moduleId, (payload) => this.list(payload));
      caps.registerHandler('memory.update@1', ctx.moduleId, (payload) => this.update(payload));
      caps.registerHandler('memory.delete@1', ctx.moduleId, (payload) => this.remove(payload));
      caps.registerHandler('memory.promote@1', ctx.moduleId, (payload) => this.promote(payload));
      caps.registerHandler('memory.archive@1', ctx.moduleId, (payload) => this.archive(payload));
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
    this.ctx?.capabilities?.markModuleUnavailable(this.ctx.moduleId, 'memory stopped');
    return { ok: true };
  }

  health(): HealthStatus {
    return { state: this.started ? 'healthy' : 'unavailable', checkedAt: new Date().toISOString(), detail: `entries=${this.entries.length}` };
  }

  private ensureRunning(): void {
    if (!this.started) throw new Error('Memory module is stopped');
  }

  private load(): void {
    if (this.storagePath === undefined || !existsSync(this.storagePath)) return;
    try {
      const parsed = JSON.parse(readFileSync(this.storagePath, 'utf8')) as { entries?: MemoryEntry[] };
      if (Array.isArray(parsed.entries)) this.entries = parsed.entries;
    } catch {
      // Keep empty list.
    }
  }

  private persist(): void {
    if (this.storagePath === undefined) return;
    mkdirSync(dirname(this.storagePath), { recursive: true });
    const tmp = `${this.storagePath}.${process.pid}.${randomUUID()}.tmp`;
    writeFileSync(tmp, JSON.stringify({ version: 1, entries: this.entries }, null, 2) + '\n', 'utf8');
    renameSync(tmp, this.storagePath);
  }

  private purgeExpired(): void {
    const now = Date.now();
    this.entries = this.entries.filter(e => e.expiresAt === undefined || Date.parse(e.expiresAt) > now);
  }

  private save(raw: unknown): MemoryEntry {
    this.ensureRunning();
    this.purgeExpired();
    const rec = (typeof raw === 'object' && raw !== null ? raw : {}) as Partial<MemorySaveInput>;
    const scope: MemoryScope = typeof rec.scope === 'string' && VALID_SCOPES.has(rec.scope) ? rec.scope : 'session';
    const key = typeof rec.key === 'string' ? rec.key.trim().slice(0, 120) : '';
    const content = typeof rec.content === 'string' ? rec.content.trim().slice(0, 8000) : '';
    if (!key || !content) throw new TypeError('memory.save requires non-empty key and content');
    const now = Date.now();
    const entry: MemoryEntry = {
      memoryId: `mem_${randomUUID().slice(0, 12)}`,
      scope,
      ...(typeof rec.ownerId === 'string' && rec.ownerId.trim() ? { ownerId: rec.ownerId.trim() } : {}),
      ...(typeof rec.projectId === 'string' && rec.projectId.trim() ? { projectId: rec.projectId.trim() } : {}),
      ...(typeof rec.sessionId === 'string' && rec.sessionId.trim() ? { sessionId: rec.sessionId.trim() } : {}),
      ...(typeof rec.taskId === 'string' && rec.taskId.trim() ? { taskId: rec.taskId.trim() } : {}),
      ...(typeof rec.role === 'string' && rec.role.trim() ? { role: rec.role.trim() } : {}),
      ...(typeof rec.agentId === 'string' && rec.agentId.trim() ? { agentId: rec.agentId.trim() } : {}),
      key,
      content,
      tags: Array.isArray(rec.tags) ? rec.tags.filter((t): t is string => typeof t === 'string') : [],
      source: typeof rec.source === 'string' && rec.source.trim() ? rec.source.trim() : 'system',
      privacy: typeof rec.privacy === 'string' && VALID_PRIVACY.has(rec.privacy) ? rec.privacy : 'team',
      confidence: typeof rec.confidence === 'number' && Number.isFinite(rec.confidence) ? Math.max(0, Math.min(1, rec.confidence)) : 0.8,
      archived: false,
      createdAt: new Date(now).toISOString(),
      updatedAt: new Date(now).toISOString(),
      ...(typeof rec.ttlSeconds === 'number' && Number.isFinite(rec.ttlSeconds) && rec.ttlSeconds > 0
        ? { expiresAt: new Date(now + Math.round(rec.ttlSeconds) * 1000).toISOString() }
        : {}),
    };
    this.entries.push(entry);
    if (this.entries.length > 5000) this.entries.splice(0, this.entries.length - 5000);
    this.persist();
    void this.ctx?.events?.publish({
      eventId: randomUUID(),
      eventName: 'memory.saved',
      contractVersion: '1.0.0',
      timestamp: entry.createdAt,
      sourceModuleId: this.ctx.moduleId,
      payload: { memoryId: entry.memoryId, scope: entry.scope, key: entry.key },
    }).catch(() => undefined);
    return structuredClone(entry);
  }

  private search(raw: unknown): MemoryEntry[] {
    this.ensureRunning();
    this.purgeExpired();
    const q = (typeof raw === 'object' && raw !== null ? raw : {}) as MemorySearchInput;
    const text = typeof q.query === 'string' ? q.query.trim().toLowerCase() : '';
    const terms = text.split(/\s+/).filter(Boolean);
    const limit = typeof q.limit === 'number' && Number.isInteger(q.limit) ? Math.min(200, Math.max(1, q.limit)) : 30;
    const scopesSet = Array.isArray(q.scopes) && q.scopes.length > 0 ? new Set(q.scopes) : undefined;

    return this.entries
      .filter(e => q.includeArchived === true || !e.archived)
      .filter(e => scopesSet === undefined || scopesSet.has(e.scope))
      .filter(e => {
        if (e.scope === 'global') return true;
        if (e.scope === 'project') return q.projectId !== undefined && e.projectId === q.projectId;
        if (e.scope === 'session') return q.sessionId !== undefined && e.sessionId === q.sessionId;
        if (e.scope === 'task') return q.taskId !== undefined && e.taskId === q.taskId;
        if (e.scope === 'agent') return q.agentId === undefined || e.agentId === q.agentId;
        if (e.scope === 'role') return q.role === undefined || e.role === q.role;
        return false;
      })
      .filter(e => {
        if (terms.length === 0) return true;
        const hay = `${e.key} ${e.content} ${e.tags.join(' ')}`.toLowerCase();
        return terms.some(t => hay.includes(t));
      })
      .sort((a, b) => Date.parse(b.updatedAt) - Date.parse(a.updatedAt))
      .slice(0, limit)
      .map(e => structuredClone(e));
  }

  private list(raw: unknown): MemoryEntry[] {
    this.ensureRunning();
    this.purgeExpired();
    const rec = (typeof raw === 'object' && raw !== null ? raw : {}) as Record<string, unknown>;
    const scope = typeof rec.scope === 'string' && VALID_SCOPES.has(rec.scope as MemoryScope) ? (rec.scope as MemoryScope) : undefined;
    return this.entries
      .filter(e => scope === undefined || e.scope === scope)
      .slice()
      .reverse()
      .slice(0, 200)
      .map(e => structuredClone(e));
  }

  private update(raw: unknown): MemoryEntry {
    this.ensureRunning();
    const rec = (typeof raw === 'object' && raw !== null ? raw : {}) as Record<string, unknown>;
    const id = typeof rec.memoryId === 'string' ? rec.memoryId.trim() : '';
    const entry = this.entries.find(e => e.memoryId === id);
    if (!entry) throw new Error(`Memory entry not found: ${id}`);
    if (typeof rec.content === 'string' && rec.content.trim()) entry.content = rec.content.trim().slice(0, 8000);
    if (Array.isArray(rec.tags)) entry.tags = rec.tags.filter((t): t is string => typeof t === 'string');
    if (typeof rec.confidence === 'number' && Number.isFinite(rec.confidence)) entry.confidence = Math.max(0, Math.min(1, rec.confidence));
    entry.updatedAt = new Date().toISOString();
    this.persist();
    return structuredClone(entry);
  }

  private remove(raw: unknown): { deleted: boolean; memoryId: string } {
    this.ensureRunning();
    const id = typeof raw === 'string' ? raw.trim() : typeof (raw as { memoryId?: unknown })?.memoryId === 'string' ? String((raw as { memoryId: string }).memoryId).trim() : '';
    const idx = this.entries.findIndex(e => e.memoryId === id);
    if (idx < 0) throw new Error(`Memory entry not found: ${id}`);
    this.entries.splice(idx, 1);
    this.persist();
    return { deleted: true, memoryId: id };
  }

  private promote(raw: unknown): MemoryEntry {
    this.ensureRunning();
    const rec = (typeof raw === 'object' && raw !== null ? raw : {}) as Record<string, unknown>;
    const id = typeof rec.memoryId === 'string' ? rec.memoryId.trim() : '';
    const targetScope = typeof rec.targetScope === 'string' && VALID_SCOPES.has(rec.targetScope as MemoryScope) ? (rec.targetScope as MemoryScope) : 'project';
    const entry = this.entries.find(e => e.memoryId === id);
    if (!entry) throw new Error(`Memory entry not found: ${id}`);
    entry.promotedFrom = entry.scope;
    entry.scope = targetScope;
    if (typeof rec.projectId === 'string' && rec.projectId.trim()) entry.projectId = rec.projectId.trim();
    entry.updatedAt = new Date().toISOString();
    this.persist();
    void this.ctx?.events?.publish({
      eventId: randomUUID(),
      eventName: 'memory.promoted',
      contractVersion: '1.0.0',
      timestamp: entry.updatedAt,
      sourceModuleId: this.ctx.moduleId,
      payload: { memoryId: entry.memoryId, from: entry.promotedFrom, to: targetScope },
    }).catch(() => undefined);
    return structuredClone(entry);
  }

  private archive(raw: unknown): MemoryEntry {
    this.ensureRunning();
    const rec = (typeof raw === 'object' && raw !== null ? raw : {}) as Record<string, unknown>;
    const id = typeof rec.memoryId === 'string' ? rec.memoryId.trim() : '';
    const entry = this.entries.find(e => e.memoryId === id);
    if (!entry) throw new Error(`Memory entry not found: ${id}`);
    entry.archived = rec.archived !== false;
    entry.updatedAt = new Date().toISOString();
    this.persist();
    return structuredClone(entry);
  }
}

export function createMemoryAdapter(storagePath?: string): MemoryModule {
  return new MemoryModule(storagePath);
}
