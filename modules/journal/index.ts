import { randomUUID } from 'node:crypto';
import type { JournalFilter, JournalQueryResult, JournalQueryV1 } from '../../contracts/journal_query@1.js';
import type { JournalEntry, JournalRecordV1, JournalSeverity, RecordResult } from '../../contracts/journal_record@1.js';
import type { HealthStatus, LifecycleAdapter, LifecycleContext, LifecycleResult } from '../../core/lifecycle/dependency-plan.js';
import { resolveJournalConfig } from './config.js';
import type { JournalConfig } from './config.js';
import { JournalStore } from './store.js';

const VALID_SEVERITIES = new Set<JournalSeverity>(['info', 'warning', 'error']);

function normalizeJournalEntry(payload: unknown): JournalEntry {
  if (typeof payload !== 'object' || payload === null || Array.isArray(payload)) {
    throw new TypeError('journal.record payload must be an object');
  }
  const record = payload as Record<string, unknown>;
  const moduleId = typeof record.moduleId === 'string' && record.moduleId.trim().length > 0
    ? record.moduleId.trim()
    : '';
  const action = typeof record.action === 'string' && record.action.trim().length > 0
    ? record.action.trim()
    : '';
  if (!moduleId || !action) {
    throw new TypeError('journal.record requires non-empty moduleId and action');
  }
  const severity = typeof record.severity === 'string' && VALID_SEVERITIES.has(record.severity as JournalSeverity)
    ? (record.severity as JournalSeverity)
    : 'info';
  const timestamp = typeof record.timestamp === 'string' && !Number.isNaN(Date.parse(record.timestamp))
    ? record.timestamp
    : new Date().toISOString();

  return {
    timestamp,
    moduleId,
    action,
    ...(typeof record.correlationId === 'string' ? { correlationId: record.correlationId } : {}),
    ...(typeof record.causationId === 'string' ? { causationId: record.causationId } : {}),
    payload: 'payload' in record ? record.payload : null,
    severity,
  };
}

function normalizeJournalFilter(payload: unknown): JournalFilter {
  if (payload === undefined || payload === null) return {};
  if (typeof payload !== 'object' || Array.isArray(payload)) {
    throw new TypeError('journal.query payload must be an object or null');
  }
  const record = payload as Record<string, unknown>;
  return {
    ...(typeof record.moduleId === 'string' && record.moduleId.trim().length > 0 ? { moduleId: record.moduleId.trim() } : {}),
    ...(typeof record.action === 'string' && record.action.trim().length > 0 ? { action: record.action.trim() } : {}),
    ...(typeof record.correlationId === 'string' && record.correlationId.trim().length > 0 ? { correlationId: record.correlationId.trim() } : {}),
    ...(typeof record.from === 'string' && record.from.trim().length > 0 ? { from: record.from.trim() } : {}),
    ...(typeof record.to === 'string' && record.to.trim().length > 0 ? { to: record.to.trim() } : {}),
    ...(typeof record.severity === 'string' && VALID_SEVERITIES.has(record.severity as JournalSeverity)
      ? { severity: record.severity as JournalSeverity }
      : {}),
    ...(typeof record.limit === 'number' && Number.isInteger(record.limit) && record.limit > 0 ? { limit: record.limit } : {}),
    ...(typeof record.offset === 'number' && Number.isInteger(record.offset) && record.offset >= 0 ? { offset: record.offset } : {}),
  };
}

export class JournalModule implements LifecycleAdapter, JournalRecordV1, JournalQueryV1 {
  private ctx: LifecycleContext | undefined;
  private store: JournalStore | undefined;
  private config: JournalConfig = resolveJournalConfig(undefined);
  private started = false;
  private readonly overrideConfig: Partial<JournalConfig> | undefined;

  constructor(config?: Partial<JournalConfig>) {
    this.overrideConfig = config;
  }

  init(ctx: LifecycleContext): LifecycleResult {
    try {
      this.ctx = ctx;
      this.config = resolveJournalConfig(this.overrideConfig ?? ctx.config);
      this.store = new JournalStore({
        ...(this.config.storagePath !== undefined ? { storagePath: this.config.storagePath } : {}),
        maxEntries: this.config.maxEntries,
        rotateKeepEntries: this.config.rotateKeepEntries,
      });
      ctx.capabilities?.registerHandler('journal.record@1', ctx.moduleId, async (payload) => {
        if (!this.started) throw new Error('Journal module is stopped');
        return this.record(normalizeJournalEntry(payload));
      });
      ctx.capabilities?.registerHandler('journal.query@1', ctx.moduleId, async (payload) => {
        if (!this.started) throw new Error('Journal module is stopped');
        return this.query(normalizeJournalFilter(payload));
      });
      return { ok: true };
    } catch (error) {
      return { ok: false, error: error instanceof Error ? error.message : 'journal init failed' };
    }
  }

  start(): LifecycleResult {
    if (this.store === undefined) {
      return { ok: false, error: 'journal not initialized' };
    }
    this.started = true;
    this.ctx?.state?.set('startedAt', new Date().toISOString());
    this.ctx?.state?.set('entriesCount', this.store.count());
    this.ctx?.capabilities?.markModuleActive(this.ctx.moduleId);
    return { ok: true };
  }

  stop(): LifecycleResult {
    this.started = false;
    this.store?.close();
    this.store = undefined;
    if (this.ctx !== undefined) {
      this.ctx.capabilities?.markModuleUnavailable(this.ctx.moduleId, 'journal stopped');
    }
    return { ok: true };
  }

  health(): HealthStatus {
    if (!this.started || this.store === undefined) {
      return {
        state: 'unavailable',
        checkedAt: new Date().toISOString(),
        detail: 'journal is not running',
      };
    }
    return {
      state: 'healthy',
      checkedAt: new Date().toISOString(),
      detail: `entries=${this.store.count()}`,
    };
  }

  async record(entry: JournalEntry): Promise<RecordResult> {
    if (!this.started || this.store === undefined) {
      throw new Error('Journal module is not running');
    }
    const stored = this.store.append(entry);
    this.ctx?.state?.set('entriesCount', this.store.count());
    if (this.ctx?.events !== undefined) {
      await this.ctx.events.publish({
        eventId: randomUUID(),
        eventName: 'journal.entry.recorded',
        contractVersion: '1.0.0',
        timestamp: new Date().toISOString(),
        sourceModuleId: this.ctx.moduleId,
        ...(stored.correlationId !== undefined ? { correlationId: stored.correlationId } : {}),
        ...(stored.causationId !== undefined ? { causationId: stored.causationId } : {}),
        payload: {
          recordId: stored.recordId,
          moduleId: stored.moduleId,
          action: stored.action,
          severity: stored.severity,
        },
      });
    }
    return { recordId: stored.recordId, stored: true };
  }

  async query(filter: JournalFilter): Promise<JournalQueryResult> {
    if (!this.started || this.store === undefined) {
      throw new Error('Journal module is not running');
    }
    return this.store.query(filter);
  }
}

export function createJournalAdapter(config?: Partial<JournalConfig>): JournalModule {
  return new JournalModule(config);
}
