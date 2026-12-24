import { randomUUID } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import type {
  ApprovalStatus,
  ApprovalTicket,
  ExecutionMode,
  PermissionAuditEntry,
  PermissionCheckRequest,
  PermissionCheckResult,
  PermissionPolicy,
  PermissionSubjectKind,
  RiskLevel,
} from '../../contracts/permissions@1.js';
import type { HealthStatus, LifecycleAdapter, LifecycleContext, LifecycleResult } from '../../core/lifecycle/dependency-plan.js';

interface PermissionState {
  policy: PermissionPolicy;
  tickets: ApprovalTicket[];
  audit: PermissionAuditEntry[];
}

const RISK_ORDER: Record<RiskLevel, number> = { low: 0, medium: 1, high: 2, critical: 3 };
const VALID_RISKS = new Set<RiskLevel>(['low', 'medium', 'high', 'critical']);
const VALID_MODES = new Set<ExecutionMode>(['chat', 'plan', 'act']);
const VALID_SUBJECT_KINDS = new Set<PermissionSubjectKind>(['user', 'agent', 'role', 'system']);

const DEFAULT_POLICY: PermissionPolicy = {
  version: 1,
  defaultMode: 'chat',
  allowSelfGrant: false,
  requireApprovalForRisk: ['high', 'critical'],
  blockedActionsInChatMode: ['write', 'delete', 'execute', 'deploy', 'modify_project', 'grant_permission', 'create_agent'],
  blockedActionsInPlanMode: ['delete', 'deploy', 'grant_permission'],
  roleDenylist: {
    dispatcher: ['finalize_user_task', 'grant_permission', 'delete_project'],
    researcher: ['write', 'delete', 'deploy', 'grant_permission'],
    analyst: ['delete', 'deploy', 'grant_permission'],
    reviewer: ['delete', 'deploy', 'grant_permission'],
  },
  projectOverrides: {},
  updatedAt: new Date().toISOString(),
};

function normalizeRisk(value: unknown, fallback: RiskLevel = 'low'): RiskLevel {
  return typeof value === 'string' && VALID_RISKS.has(value as RiskLevel) ? (value as RiskLevel) : fallback;
}

function normalizeMode(value: unknown, fallback: ExecutionMode = 'chat'): ExecutionMode {
  return typeof value === 'string' && VALID_MODES.has(value as ExecutionMode) ? (value as ExecutionMode) : fallback;
}

function matchesAction(pattern: string, action: string, toolName?: string): boolean {
  const p = pattern.toLowerCase();
  const a = action.toLowerCase();
  const t = (toolName ?? '').toLowerCase();
  return a === p || a.startsWith(p + '.') || a.includes(p) || (t.length > 0 && (t === p || t.includes(p)));
}

export class PermissionsModule implements LifecycleAdapter {
  private ctx: LifecycleContext | undefined;
  private storagePath: string | undefined;
  private started = false;
  private state: PermissionState = {
    policy: structuredClone(DEFAULT_POLICY),
    tickets: [],
    audit: [],
  };

  constructor(private readonly overrideStoragePath?: string) {}

  init(ctx: LifecycleContext): LifecycleResult {
    this.ctx = ctx;
    this.storagePath = this.overrideStoragePath ?? (typeof ctx.config?.storagePath === 'string' ? ctx.config.storagePath : undefined);
    this.load();
    const caps = ctx.capabilities;
    if (caps !== undefined) {
      caps.registerHandler('permissions.check@1', ctx.moduleId, async (payload) => this.check(payload));
      caps.registerHandler('permissions.approval.request@1', ctx.moduleId, async (payload) => this.requestApproval(payload));
      caps.registerHandler('permissions.approval.decide@1', ctx.moduleId, async (payload) => this.decideApproval(payload));
      caps.registerHandler('permissions.approval.consume@1', ctx.moduleId, async (payload) => this.consumeTicket(payload));
      caps.registerHandler('permissions.approval.list@1', ctx.moduleId, async (payload) => this.listTickets(payload));
      caps.registerHandler('permissions.policy.get@1', ctx.moduleId, () => structuredClone(this.state.policy));
      caps.registerHandler('permissions.policy.set@1', ctx.moduleId, async (payload) => this.setPolicy(payload));
      caps.registerHandler('permissions.audit@1', ctx.moduleId, (payload) => this.queryAudit(payload));
    }
    return { ok: true };
  }

  start(): LifecycleResult {
    this.started = true;
    this.ctx?.capabilities?.markModuleActive(this.ctx.moduleId);
    this.ctx?.state?.set('ticketCount', this.state.tickets.length);
    return { ok: true };
  }

  stop(): LifecycleResult {
    this.started = false;
    this.ctx?.capabilities?.markModuleUnavailable(this.ctx.moduleId, 'permissions stopped');
    return { ok: true };
  }

  health(): HealthStatus {
    return {
      state: this.started ? 'healthy' : 'unavailable',
      checkedAt: new Date().toISOString(),
      detail: `tickets=${this.state.tickets.length}, audit=${this.state.audit.length}`,
    };
  }

  private ensureRunning(): void {
    if (!this.started) throw new Error('Permissions module is stopped');
  }

  private load(): void {
    if (this.storagePath === undefined || !existsSync(this.storagePath)) return;
    try {
      const parsed = JSON.parse(readFileSync(this.storagePath, 'utf8')) as Partial<PermissionState>;
      if (parsed.policy && parsed.policy.version === 1) {
        this.state.policy = {
          ...structuredClone(DEFAULT_POLICY),
          ...parsed.policy,
          allowSelfGrant: false,
        };
      }
      if (Array.isArray(parsed.tickets)) this.state.tickets = parsed.tickets.slice(-1000);
      if (Array.isArray(parsed.audit)) this.state.audit = parsed.audit.slice(-2000);
    } catch {
      // Keep default safe deny-by-policy state if file is unreadable.
    }
  }

  private persist(): void {
    if (this.storagePath === undefined) return;
    mkdirSync(dirname(this.storagePath), { recursive: true });
    const tmp = `${this.storagePath}.${process.pid}.${randomUUID()}.tmp`;
    writeFileSync(tmp, JSON.stringify(this.state, null, 2) + '\n', 'utf8');
    renameSync(tmp, this.storagePath);
  }

  private expireTickets(): void {
    const now = Date.now();
    for (const ticket of this.state.tickets) {
      if ((ticket.status === 'pending' || ticket.status === 'approved') && Date.parse(ticket.expiresAt) <= now) {
        ticket.status = 'expired';
      }
    }
  }

  private appendAudit(entry: Omit<PermissionAuditEntry, 'auditId' | 'timestamp'>): PermissionAuditEntry {
    const full: PermissionAuditEntry = {
      auditId: randomUUID(),
      timestamp: new Date().toISOString(),
      ...entry,
    };
    this.state.audit.push(full);
    if (this.state.audit.length > 2000) {
      this.state.audit.splice(0, this.state.audit.length - 2000);
    }
    this.persist();
    void this.ctx?.capabilities?.invoke('journal.record@1', {
      timestamp: full.timestamp,
      moduleId: 'permissions',
      action: `permission.${full.decision}`,
      severity: full.decision === 'deny' ? 'warning' : 'info',
      payload: full,
    }, { timeoutMs: 2000 }).catch(() => undefined);
    return full;
  }

  private publishEvent(eventName: string, payload: unknown): void {
    if (this.ctx?.events === undefined) return;
    void this.ctx.events.publish({
      eventId: randomUUID(),
      eventName,
      contractVersion: '1.0.0',
      timestamp: new Date().toISOString(),
      sourceModuleId: this.ctx.moduleId,
      payload,
    }).catch(() => undefined);
  }

  private async check(raw: unknown): Promise<PermissionCheckResult> {
    this.ensureRunning();
    this.expireTickets();
    const rec = (typeof raw === 'object' && raw !== null ? raw : {}) as Partial<PermissionCheckRequest>;
    const subjectId = typeof rec.subjectId === 'string' && rec.subjectId.trim() ? rec.subjectId.trim() : 'anonymous';
    const subjectKind: PermissionSubjectKind = typeof rec.subjectKind === 'string' && VALID_SUBJECT_KINDS.has(rec.subjectKind)
      ? rec.subjectKind
      : 'agent';
    const mode = normalizeMode(rec.mode, this.state.policy.defaultMode);
    const action = typeof rec.action === 'string' && rec.action.trim() ? rec.action.trim() : 'unknown';
    const riskLevel = normalizeRisk(rec.riskLevel, 'low');
    const role = typeof rec.role === 'string' && rec.role.trim() ? rec.role.trim().toLowerCase() : undefined;
    const projectId = typeof rec.projectId === 'string' && rec.projectId.trim() ? rec.projectId.trim() : undefined;
    const toolName = typeof rec.toolName === 'string' && rec.toolName.trim() ? rec.toolName.trim() : undefined;
    const resource = typeof rec.resource === 'string' && rec.resource.trim() ? rec.resource.trim() : undefined;

    const auditBase = {
      subjectId,
      subjectKind,
      ...(role !== undefined ? { role } : {}),
      ...(projectId !== undefined ? { projectId } : {}),
      mode,
      action,
      ...(toolName !== undefined ? { toolName } : {}),
      ...(resource !== undefined ? { resource } : {}),
      riskLevel,
    };

    // Hard invariant: agents cannot self-grant permissions or alter policy.
    if (subjectKind === 'agent' && (action === 'grant_permission' || action === 'permissions.policy.set' || (Array.isArray(rec.requestedPermissions) && rec.requestedPermissions.length > 0))) {
      this.appendAudit({ ...auditBase, decision: 'deny', reason: 'Агент не может самостоятельно выдавать себе разрешения.' });
      this.publishEvent('permissions.denied', { ...auditBase, reason: 'self_grant_forbidden' });
      return { allowed: false, requiresApproval: false, riskLevel, matchedRule: 'no_self_grant', reason: 'Агенты не могут самостоятельно выдавать себе разрешения.' };
    }

    // Role denylist check
    if (role !== undefined) {
      const deniedList = this.state.policy.roleDenylist[role] ?? [];
      const blockedByRole = deniedList.find(pattern => matchesAction(pattern, action, toolName));
      if (blockedByRole !== undefined) {
        this.appendAudit({ ...auditBase, decision: 'deny', reason: `Роль "${role}" запрещает действие "${blockedByRole}".` });
        this.publishEvent('permissions.denied', { ...auditBase, reason: 'role_denylist', matchedRule: blockedByRole });
        return { allowed: false, requiresApproval: false, riskLevel, matchedRule: `role:${role}:${blockedByRole}`, reason: `Действие запрещено для роли "${role}".` };
      }
    }

    // Project overrides
    const projectOverride = projectId !== undefined ? this.state.policy.projectOverrides[projectId] : undefined;
    if (projectOverride !== undefined && toolName !== undefined) {
      if (projectOverride.deniedTools?.includes(toolName)) {
        this.appendAudit({ ...auditBase, decision: 'deny', reason: `Инструмент "${toolName}" запрещён в проекте.` });
        return { allowed: false, requiresApproval: false, riskLevel, matchedRule: `project_deny:${toolName}`, reason: `Инструмент "${toolName}" запрещён политикой проекта.` };
      }
      if (projectOverride.allowedTools && projectOverride.allowedTools.length > 0 && !projectOverride.allowedTools.includes(toolName)) {
        this.appendAudit({ ...auditBase, decision: 'deny', reason: `Инструмент "${toolName}" не входит в allowlist проекта.` });
        return { allowed: false, requiresApproval: false, riskLevel, matchedRule: `project_allowlist:${toolName}`, reason: `Инструмент "${toolName}" не разрешён в проекте.` };
      }
    }

    // CHAT / PLAN mode restrictions
    if (mode === 'chat') {
      const matched = this.state.policy.blockedActionsInChatMode.find(p => matchesAction(p, action, toolName));
      if (matched !== undefined) {
        this.appendAudit({ ...auditBase, decision: 'deny', reason: `Режим CHAT запрещает "${matched}". Переключитесь в ACT или PLAN.` });
        return { allowed: false, requiresApproval: false, riskLevel, matchedRule: `mode:chat:${matched}`, reason: `В режиме CHAT действие "${action}" запрещено. Используйте режим ACT.` };
      }
    }
    if (mode === 'plan') {
      const matched = this.state.policy.blockedActionsInPlanMode.find(p => matchesAction(p, action, toolName));
      if (matched !== undefined) {
        this.appendAudit({ ...auditBase, decision: 'deny', reason: `Режим PLAN запрещает "${matched}".` });
        return { allowed: false, requiresApproval: false, riskLevel, matchedRule: `mode:plan:${matched}`, reason: `В режиме PLAN действие "${action}" запрещено.` };
      }
    }

    // Risk-level approval ticket check
    const maxWithoutApproval = projectOverride?.maxRiskWithoutApproval;
    const requiresByPolicy = this.state.policy.requireApprovalForRisk.includes(riskLevel);
    const requiresByProject = maxWithoutApproval !== undefined && RISK_ORDER[riskLevel] > RISK_ORDER[maxWithoutApproval];
    if (requiresByPolicy || requiresByProject) {
      const ticketId = typeof rec.approvalTicketId === 'string' && rec.approvalTicketId.trim() ? rec.approvalTicketId.trim() : undefined;
      if (ticketId !== undefined) {
        const ticket = this.state.tickets.find(t => t.ticketId === ticketId);
        if (
          ticket !== undefined &&
          ticket.status === 'approved' &&
          ticket.action === action &&
          (ticket.toolName === undefined || ticket.toolName === toolName) &&
          (ticket.projectId === undefined || ticket.projectId === projectId) &&
          ticket.requesterId === subjectId
        ) {
          this.appendAudit({ ...auditBase, decision: 'allow', ticketId, reason: 'Разрешено по действующему Approval Ticket.' });
          return { allowed: true, requiresApproval: false, riskLevel, matchedRule: 'approval_ticket', reason: 'Approval Ticket подтверждён.' };
        }
      }
      this.appendAudit({ ...auditBase, decision: 'approval_required', reason: `Требуется одноразовый Approval Ticket для уровня риска ${riskLevel}.` });
      return {
        allowed: false,
        requiresApproval: true,
        riskLevel,
        matchedRule: `risk:${riskLevel}`,
        reason: `Операция уровня риска "${riskLevel}" требует подтверждения (Approval Ticket).`,
      };
    }

    this.appendAudit({ ...auditBase, decision: 'allow', reason: 'Разрешено политикой безопасности.' });
    return { allowed: true, requiresApproval: false, riskLevel, reason: 'Разрешено.' };
  }

  private async requestApproval(raw: unknown): Promise<ApprovalTicket> {
    this.ensureRunning();
    this.expireTickets();
    const rec = (typeof raw === 'object' && raw !== null ? raw : {}) as Record<string, unknown>;
    const requesterId = typeof rec.requesterId === 'string' && rec.requesterId.trim() ? rec.requesterId.trim() : 'agent:unknown';
    const requesterKind: PermissionSubjectKind = typeof rec.requesterKind === 'string' && VALID_SUBJECT_KINDS.has(rec.requesterKind as PermissionSubjectKind)
      ? (rec.requesterKind as PermissionSubjectKind)
      : 'agent';
    const action = typeof rec.action === 'string' && rec.action.trim() ? rec.action.trim() : '';
    if (!action) throw new TypeError('approval request requires non-empty action');
    const riskLevel = normalizeRisk(rec.riskLevel, 'high');
    const ttlSeconds = typeof rec.ttlSeconds === 'number' && Number.isFinite(rec.ttlSeconds)
      ? Math.max(30, Math.min(86400, Math.round(rec.ttlSeconds)))
      : 900;
    const now = Date.now();
    const ticket: ApprovalTicket = {
      ticketId: `tkt_${randomUUID().slice(0, 12)}`,
      requesterId,
      requesterKind,
      action,
      ...(typeof rec.toolName === 'string' && rec.toolName.trim() ? { toolName: rec.toolName.trim() } : {}),
      ...(typeof rec.resource === 'string' && rec.resource.trim() ? { resource: rec.resource.trim() } : {}),
      ...(typeof rec.projectId === 'string' && rec.projectId.trim() ? { projectId: rec.projectId.trim() } : {}),
      riskLevel,
      reason: typeof rec.reason === 'string' && rec.reason.trim() ? rec.reason.trim().slice(0, 500) : 'Запрос подтверждения опасной операции',
      status: 'pending',
      createdAt: new Date(now).toISOString(),
      expiresAt: new Date(now + ttlSeconds * 1000).toISOString(),
      singleUse: true,
    };
    this.state.tickets.push(ticket);
    if (this.state.tickets.length > 1000) this.state.tickets.splice(0, this.state.tickets.length - 1000);
    this.appendAudit({
      subjectId: requesterId,
      subjectKind: requesterKind,
      ...(ticket.projectId !== undefined ? { projectId: ticket.projectId } : {}),
      mode: 'act',
      action,
      ...(ticket.toolName !== undefined ? { toolName: ticket.toolName } : {}),
      ...(ticket.resource !== undefined ? { resource: ticket.resource } : {}),
      riskLevel,
      decision: 'ticket_issued',
      reason: ticket.reason,
      ticketId: ticket.ticketId,
    });
    this.publishEvent('permissions.approval.requested', ticket);
    return structuredClone(ticket);
  }

  private async decideApproval(raw: unknown): Promise<ApprovalTicket> {
    this.ensureRunning();
    this.expireTickets();
    const rec = (typeof raw === 'object' && raw !== null ? raw : {}) as Record<string, unknown>;
    const ticketId = typeof rec.ticketId === 'string' ? rec.ticketId.trim() : '';
    const decidedBy = typeof rec.decidedBy === 'string' && rec.decidedBy.trim() ? rec.decidedBy.trim() : 'user';
    const deciderKind = typeof rec.deciderKind === 'string' ? rec.deciderKind.trim() : 'user';
    const approve = rec.decision === 'approve' || rec.approve === true;
    const ticket = this.state.tickets.find(t => t.ticketId === ticketId);
    if (!ticket) throw new Error(`Approval ticket not found: ${ticketId}`);
    if (deciderKind === 'agent' || decidedBy === ticket.requesterId) {
      throw new Error('Агент не может подтверждать собственный Approval Ticket.');
    }
    if (ticket.status !== 'pending') {
      throw new Error(`Approval ticket ${ticketId} cannot be decided from status "${ticket.status}"`);
    }
    ticket.status = approve ? 'approved' : 'rejected';
    ticket.decidedAt = new Date().toISOString();
    ticket.decidedBy = decidedBy;
    if (typeof rec.note === 'string' && rec.note.trim()) ticket.decisionNote = rec.note.trim().slice(0, 300);
    this.appendAudit({
      subjectId: ticket.requesterId,
      subjectKind: ticket.requesterKind,
      ...(ticket.projectId !== undefined ? { projectId: ticket.projectId } : {}),
      mode: 'act',
      action: ticket.action,
      ...(ticket.toolName !== undefined ? { toolName: ticket.toolName } : {}),
      riskLevel: ticket.riskLevel,
      decision: approve ? 'ticket_approved' : 'ticket_rejected',
      reason: ticket.decisionNote ?? (approve ? `Одобрено: ${decidedBy}` : `Отклонено: ${decidedBy}`),
      ticketId: ticket.ticketId,
    });
    this.publishEvent('permissions.approval.decided', ticket);
    return structuredClone(ticket);
  }

  private async consumeTicket(raw: unknown): Promise<{ consumed: boolean; reason?: string; ticket?: ApprovalTicket }> {
    this.ensureRunning();
    this.expireTickets();
    const rec = (typeof raw === 'object' && raw !== null ? raw : {}) as Record<string, unknown>;
    const ticketId = typeof rec.ticketId === 'string' ? rec.ticketId.trim() : '';
    const action = typeof rec.action === 'string' ? rec.action.trim() : '';
    const callerId = typeof rec.callerId === 'string' ? rec.callerId.trim() : '';
    const toolName = typeof rec.toolName === 'string' && rec.toolName.trim() ? rec.toolName.trim() : undefined;
    const projectId = typeof rec.projectId === 'string' && rec.projectId.trim() ? rec.projectId.trim() : undefined;

    const ticket = this.state.tickets.find(t => t.ticketId === ticketId);
    if (!ticket) return { consumed: false, reason: 'Ticket not found' };
    if (ticket.status !== 'approved') return { consumed: false, reason: `Ticket status is "${ticket.status}"` };
    if (callerId && ticket.requesterId !== callerId) return { consumed: false, reason: 'Ticket requester mismatch' };
    if (action && ticket.action !== action) return { consumed: false, reason: 'Ticket action mismatch' };
    if (ticket.toolName !== undefined && toolName !== ticket.toolName) return { consumed: false, reason: 'Ticket tool mismatch' };
    if (ticket.projectId !== undefined && projectId !== ticket.projectId) return { consumed: false, reason: 'Ticket project mismatch' };

    ticket.status = 'consumed';
    ticket.consumedAt = new Date().toISOString();
    this.appendAudit({
      subjectId: ticket.requesterId,
      subjectKind: ticket.requesterKind,
      ...(ticket.projectId !== undefined ? { projectId: ticket.projectId } : {}),
      mode: 'act',
      action: ticket.action,
      ...(ticket.toolName !== undefined ? { toolName: ticket.toolName } : {}),
      riskLevel: ticket.riskLevel,
      decision: 'ticket_consumed',
      reason: 'Одноразовый Approval Ticket погашен.',
      ticketId: ticket.ticketId,
    });
    return { consumed: true, ticket: structuredClone(ticket) };
  }

  private listTickets(raw: unknown): ApprovalTicket[] {
    this.ensureRunning();
    this.expireTickets();
    const rec = (typeof raw === 'object' && raw !== null ? raw : {}) as Record<string, unknown>;
    const status = typeof rec.status === 'string' ? (rec.status as ApprovalStatus) : undefined;
    const filtered = status !== undefined ? this.state.tickets.filter(t => t.status === status) : this.state.tickets;
    return filtered.slice().reverse().map(t => structuredClone(t));
  }

  private async setPolicy(raw: unknown): Promise<PermissionPolicy> {
    this.ensureRunning();
    if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) {
      throw new TypeError('policy patch must be an object');
    }
    const patch = raw as Record<string, unknown>;
    const callerKind = typeof patch.callerKind === 'string' ? patch.callerKind : 'user';
    if (callerKind === 'agent') {
      throw new Error('Агент не может изменять политику безопасности.');
    }
    if (typeof patch.defaultMode === 'string' && VALID_MODES.has(patch.defaultMode as ExecutionMode)) {
      this.state.policy.defaultMode = patch.defaultMode as ExecutionMode;
    }
    if (Array.isArray(patch.requireApprovalForRisk)) {
      this.state.policy.requireApprovalForRisk = patch.requireApprovalForRisk.filter(
        (r): r is RiskLevel => typeof r === 'string' && VALID_RISKS.has(r as RiskLevel),
      );
    }
    if (Array.isArray(patch.blockedActionsInChatMode)) {
      this.state.policy.blockedActionsInChatMode = patch.blockedActionsInChatMode
        .filter((x): x is string => typeof x === 'string' && x.trim().length > 0)
        .map(x => x.trim());
    }
    if (Array.isArray(patch.blockedActionsInPlanMode)) {
      this.state.policy.blockedActionsInPlanMode = patch.blockedActionsInPlanMode
        .filter((x): x is string => typeof x === 'string' && x.trim().length > 0)
        .map(x => x.trim());
    }
    if (typeof patch.roleDenylist === 'object' && patch.roleDenylist !== null && !Array.isArray(patch.roleDenylist)) {
      const next: Record<string, string[]> = {};
      for (const [role, list] of Object.entries(patch.roleDenylist as Record<string, unknown>)) {
        if (Array.isArray(list)) {
          next[role.toLowerCase()] = list.filter((x): x is string => typeof x === 'string' && x.trim().length > 0);
        }
      }
      this.state.policy.roleDenylist = next;
    }
    this.state.policy.allowSelfGrant = false;
    this.state.policy.updatedAt = new Date().toISOString();
    this.appendAudit({
      subjectId: typeof patch.updatedBy === 'string' ? patch.updatedBy : 'user',
      subjectKind: 'user',
      mode: this.state.policy.defaultMode,
      action: 'permissions.policy.set',
      riskLevel: 'high',
      decision: 'policy_updated',
      reason: 'Политика безопасности обновлена.',
    });
    return structuredClone(this.state.policy);
  }

  private queryAudit(raw: unknown): PermissionAuditEntry[] {
    this.ensureRunning();
    const rec = (typeof raw === 'object' && raw !== null ? raw : {}) as Record<string, unknown>;
    const limit = typeof rec.limit === 'number' && Number.isInteger(rec.limit) ? Math.min(500, Math.max(1, rec.limit)) : 100;
    const subjectId = typeof rec.subjectId === 'string' && rec.subjectId.trim() ? rec.subjectId.trim() : undefined;
    const list = subjectId !== undefined ? this.state.audit.filter(a => a.subjectId === subjectId) : this.state.audit;
    return list.slice(-limit).reverse().map(a => structuredClone(a));
  }
}

export function createPermissionsAdapter(storagePath?: string): PermissionsModule {
  return new PermissionsModule(storagePath);
}
