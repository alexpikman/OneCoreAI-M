import { randomUUID } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import type { KnowledgeCategory, KnowledgeDocument, KnowledgeSearchInput, KnowledgeStatus, KnowledgeUpsertInput } from '../../contracts/knowledge@1.js';
import type { HealthStatus, LifecycleAdapter, LifecycleContext, LifecycleResult } from '../../core/lifecycle/dependency-plan.js';

const VALID_CATEGORIES = new Set<KnowledgeCategory>(['policy', 'architecture', 'procedure', 'protocol', 'role_instruction', 'reference']);
const VALID_STATUSES = new Set<KnowledgeStatus>(['draft', 'approved', 'deprecated']);

function seedDocuments(): KnowledgeDocument[] {
  const now = new Date().toISOString();
  return [
    {
      docId: 'know-arch-invariants',
      slug: 'architecture-invariants',
      title: 'Архитектурные инварианты OneCoreAI-M',
      category: 'architecture',
      content: 'Ядро (core/) остаётся доменно-нейтральным. Модули взаимодействуют только через CapabilityRegistry и EventBus. Запрещено создавать дублирующие реестры, шины событий, HUB или журналы. Все вызовы моделей проходят через единый Context Builder и Model Router.',
      version: 1,
      status: 'approved',
      tags: ['architecture', 'invariants', 'core'],
      roles: ['*'],
      provenance: 'OneCoreAI-M Core Specification',
      approvedBy: 'system',
      approvedAt: now,
      createdAt: now,
      updatedAt: now,
    },
    {
      docId: 'know-security-policy',
      slug: 'approval-tickets-policy',
      title: 'Протокол безопасности и Approval Tickets',
      category: 'protocol',
      content: 'Агенты не могут самостоятельно выдавать себе разрешения или подтверждать собственные Approval Tickets. Операции высокого и критического риска требуют одноразовый серверный Approval Ticket, подтверждённый пользователем. Ключи провайдеров хранятся исключительно в переменных окружения сервера.',
      version: 1,
      status: 'approved',
      tags: ['security', 'permissions', 'approval'],
      roles: ['*'],
      provenance: 'Security Policy v1',
      approvedBy: 'system',
      approvedAt: now,
      createdAt: now,
      updatedAt: now,
    },
  ];
}

export class KnowledgeModule implements LifecycleAdapter {
  private ctx: LifecycleContext | undefined;
  private storagePath: string | undefined;
  private started = false;
  private docs: KnowledgeDocument[] = seedDocuments();

  constructor(private readonly overrideStoragePath?: string) {}

  init(ctx: LifecycleContext): LifecycleResult {
    this.ctx = ctx;
    this.storagePath = this.overrideStoragePath ?? (typeof ctx.config?.storagePath === 'string' ? ctx.config.storagePath : undefined);
    this.load();
    const caps = ctx.capabilities;
    if (caps !== undefined) {
      caps.registerHandler('knowledge.upsert@1', ctx.moduleId, (payload) => this.upsert(payload));
      caps.registerHandler('knowledge.get@1', ctx.moduleId, (payload) => this.get(payload));
      caps.registerHandler('knowledge.search@1', ctx.moduleId, (payload) => this.search(payload));
      caps.registerHandler('knowledge.list@1', ctx.moduleId, (payload) => this.list(payload));
      caps.registerHandler('knowledge.approve@1', ctx.moduleId, (payload) => this.approve(payload));
      caps.registerHandler('knowledge.delete@1', ctx.moduleId, (payload) => this.remove(payload));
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
    this.ctx?.capabilities?.markModuleUnavailable(this.ctx.moduleId, 'knowledge stopped');
    return { ok: true };
  }

  health(): HealthStatus {
    return { state: this.started ? 'healthy' : 'unavailable', checkedAt: new Date().toISOString(), detail: `docs=${this.docs.length}` };
  }

  private ensureRunning(): void {
    if (!this.started) throw new Error('Knowledge module is stopped');
  }

  private load(): void {
    if (this.storagePath === undefined || !existsSync(this.storagePath)) return;
    try {
      const parsed = JSON.parse(readFileSync(this.storagePath, 'utf8')) as { docs?: KnowledgeDocument[] };
      if (Array.isArray(parsed.docs) && parsed.docs.length > 0) this.docs = parsed.docs;
    } catch {
      // Keep seeded docs.
    }
  }

  private persist(): void {
    if (this.storagePath === undefined) return;
    mkdirSync(dirname(this.storagePath), { recursive: true });
    const tmp = `${this.storagePath}.${process.pid}.${randomUUID()}.tmp`;
    writeFileSync(tmp, JSON.stringify({ version: 1, docs: this.docs }, null, 2) + '\n', 'utf8');
    renameSync(tmp, this.storagePath);
  }

  private upsert(raw: unknown): KnowledgeDocument {
    this.ensureRunning();
    const rec = (typeof raw === 'object' && raw !== null ? raw : {}) as Partial<KnowledgeUpsertInput>;
    const slug = typeof rec.slug === 'string' ? rec.slug.trim().toLowerCase().replace(/[^a-z0-9._-]+/g, '-') : '';
    const title = typeof rec.title === 'string' ? rec.title.trim().slice(0, 160) : '';
    const content = typeof rec.content === 'string' ? rec.content.trim().slice(0, 32000) : '';
    if (!slug || !title || !content) throw new TypeError('knowledge.upsert requires slug, title, and content');
    const category: KnowledgeCategory = typeof rec.category === 'string' && VALID_CATEGORIES.has(rec.category) ? rec.category : 'reference';
    const status: KnowledgeStatus = typeof rec.status === 'string' && VALID_STATUSES.has(rec.status) ? rec.status : 'draft';
    const now = new Date().toISOString();
    const existing = this.docs.find(d => (rec.docId && d.docId === rec.docId) || d.slug === slug);
    if (existing) {
      existing.title = title;
      existing.content = content;
      existing.category = category;
      existing.version += 1;
      existing.status = status;
      existing.tags = Array.isArray(rec.tags) ? rec.tags.filter((x): x is string => typeof x === 'string') : existing.tags;
      existing.roles = Array.isArray(rec.roles) ? rec.roles.filter((x): x is string => typeof x === 'string') : existing.roles;
      existing.provenance = typeof rec.provenance === 'string' && rec.provenance.trim() ? rec.provenance.trim() : existing.provenance;
      if (typeof rec.projectId === 'string' && rec.projectId.trim()) existing.projectId = rec.projectId.trim();
      existing.updatedAt = now;
      this.persist();
      return structuredClone(existing);
    }
    const doc: KnowledgeDocument = {
      docId: `know_${randomUUID().slice(0, 12)}`,
      slug,
      title,
      category,
      content,
      version: 1,
      status,
      tags: Array.isArray(rec.tags) ? rec.tags.filter((x): x is string => typeof x === 'string') : [],
      roles: Array.isArray(rec.roles) && rec.roles.length > 0 ? rec.roles.filter((x): x is string => typeof x === 'string') : ['*'],
      ...(typeof rec.projectId === 'string' && rec.projectId.trim() ? { projectId: rec.projectId.trim() } : {}),
      provenance: typeof rec.provenance === 'string' && rec.provenance.trim() ? rec.provenance.trim() : 'manual',
      createdAt: now,
      updatedAt: now,
    };
    this.docs.push(doc);
    this.persist();
    void this.ctx?.events?.publish({
      eventId: randomUUID(),
      eventName: 'knowledge.updated',
      contractVersion: '1.0.0',
      timestamp: now,
      sourceModuleId: this.ctx.moduleId,
      payload: { docId: doc.docId, slug: doc.slug, version: doc.version },
    }).catch(() => undefined);
    return structuredClone(doc);
  }

  private get(raw: unknown): KnowledgeDocument | null {
    this.ensureRunning();
    const id = typeof raw === 'string' ? raw.trim() : typeof (raw as { docId?: unknown })?.docId === 'string' ? String((raw as { docId: string }).docId).trim() : '';
    const found = this.docs.find(d => d.docId === id || d.slug === id);
    return found ? structuredClone(found) : null;
  }

  private search(raw: unknown): KnowledgeDocument[] {
    this.ensureRunning();
    const q = (typeof raw === 'object' && raw !== null ? raw : {}) as KnowledgeSearchInput;
    const terms = typeof q.query === 'string' ? q.query.trim().toLowerCase().split(/\s+/).filter(Boolean) : [];
    const limit = typeof q.limit === 'number' && Number.isInteger(q.limit) ? Math.min(100, Math.max(1, q.limit)) : 20;
    return this.docs
      .filter(d => q.status === undefined || d.status === q.status)
      .filter(d => q.category === undefined || d.category === q.category)
      .filter(d => q.projectId === undefined || d.projectId === undefined || d.projectId === q.projectId)
      .filter(d => q.role === undefined || d.roles.includes('*') || d.roles.includes(q.role))
      .filter(d => {
        if (terms.length === 0) return true;
        const hay = `${d.title} ${d.content} ${d.tags.join(' ')} ${d.category}`.toLowerCase();
        return terms.some(t => hay.includes(t));
      })
      .slice(0, limit)
      .map(d => structuredClone(d));
  }

  private list(raw: unknown): KnowledgeDocument[] {
    this.ensureRunning();
    const rec = (typeof raw === 'object' && raw !== null ? raw : {}) as Record<string, unknown>;
    const status = typeof rec.status === 'string' && VALID_STATUSES.has(rec.status as KnowledgeStatus) ? (rec.status as KnowledgeStatus) : undefined;
    return this.docs.filter(d => status === undefined || d.status === status).map(d => structuredClone(d));
  }

  private approve(raw: unknown): KnowledgeDocument {
    this.ensureRunning();
    const rec = (typeof raw === 'object' && raw !== null ? raw : {}) as Record<string, unknown>;
    const id = typeof rec.docId === 'string' ? rec.docId.trim() : '';
    const doc = this.docs.find(d => d.docId === id || d.slug === id);
    if (!doc) throw new Error(`Knowledge document not found: ${id}`);
    if (rec.callerKind === 'agent') throw new Error('Агент не может утверждать документы базы знаний.');
    doc.status = 'approved';
    doc.approvedBy = typeof rec.approvedBy === 'string' && rec.approvedBy.trim() ? rec.approvedBy.trim() : 'user';
    doc.approvedAt = new Date().toISOString();
    doc.updatedAt = doc.approvedAt;
    this.persist();
    void this.ctx?.events?.publish({
      eventId: randomUUID(),
      eventName: 'knowledge.approved',
      contractVersion: '1.0.0',
      timestamp: doc.approvedAt,
      sourceModuleId: this.ctx.moduleId,
      payload: { docId: doc.docId, version: doc.version, approvedBy: doc.approvedBy },
    }).catch(() => undefined);
    return structuredClone(doc);
  }

  private remove(raw: unknown): { deleted: boolean; docId: string } {
    this.ensureRunning();
    const id = typeof raw === 'string' ? raw.trim() : typeof (raw as { docId?: unknown })?.docId === 'string' ? String((raw as { docId: string }).docId).trim() : '';
    const idx = this.docs.findIndex(d => d.docId === id);
    if (idx < 0) throw new Error(`Knowledge document not found: ${id}`);
    this.docs.splice(idx, 1);
    this.persist();
    return { deleted: true, docId: id };
  }
}

export function createKnowledgeAdapter(storagePath?: string): KnowledgeModule {
  return new KnowledgeModule(storagePath);
}
