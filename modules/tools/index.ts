import { randomUUID } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import type { PermissionCheckResult } from '../../contracts/permissions@1.js';
import type { ToolDefinition, ToolExecutionRequest, ToolExecutionResult } from '../../contracts/tools@1.js';
import type { HealthStatus, LifecycleAdapter, LifecycleContext, LifecycleResult } from '../../core/lifecycle/dependency-plan.js';

export type HostToolHandler = (input: Record<string, unknown>, context: {
  callerId: string;
  role?: string;
  projectId?: string;
  sessionId?: string;
}) => Promise<unknown> | unknown;

const BUILTIN_TOOLS: ToolDefinition[] = [
  {
    name: 'journal.record',
    description: 'Записать событие в персистентный журнал платформы (journal.record@1).',
    category: 'journal',
    riskLevel: 'low',
    requiredMode: 'chat',
    parameters: [
      { name: 'action', type: 'string', required: true, description: 'Код действия' },
      { name: 'severity', type: 'string', required: false, description: 'info | warning | error' },
      { name: 'payload', type: 'object', required: false, description: 'Данные события' },
    ],
    source: 'builtin',
    enabled: true,
    tags: ['audit', 'journal'],
  },
  {
    name: 'journal.query',
    description: 'Получить записи из журнала действий (journal.query@1).',
    category: 'journal',
    riskLevel: 'low',
    requiredMode: 'chat',
    parameters: [
      { name: 'limit', type: 'number', required: false, description: 'Максимум записей' },
      { name: 'moduleId', type: 'string', required: false, description: 'Фильтр по модулю' },
    ],
    source: 'builtin',
    enabled: true,
    tags: ['audit', 'read'],
  },
  {
    name: 'memory.search',
    description: 'Поиск по структурированной памяти (6 областей).',
    category: 'memory',
    riskLevel: 'low',
    requiredMode: 'chat',
    parameters: [
      { name: 'query', type: 'string', required: false, description: 'Поисковый запрос' },
      { name: 'projectId', type: 'string', required: false, description: 'Идентификатор проекта' },
    ],
    source: 'builtin',
    enabled: true,
    tags: ['memory', 'read'],
  },
  {
    name: 'memory.save',
    description: 'Сохранить факт в память указанного scope.',
    category: 'memory',
    riskLevel: 'medium',
    requiredMode: 'act',
    parameters: [
      { name: 'scope', type: 'string', required: true, description: 'global|agent|role|project|session|task' },
      { name: 'key', type: 'string', required: true, description: 'Ключ записи' },
      { name: 'content', type: 'string', required: true, description: 'Содержимое' },
    ],
    source: 'builtin',
    enabled: true,
    tags: ['memory', 'write'],
  },
  {
    name: 'knowledge.search',
    description: 'Поиск по утверждённой базе знаний.',
    category: 'knowledge',
    riskLevel: 'low',
    requiredMode: 'chat',
    parameters: [
      { name: 'query', type: 'string', required: false, description: 'Поисковый запрос' },
    ],
    source: 'builtin',
    enabled: true,
    tags: ['knowledge', 'read'],
  },
  {
    name: 'builder.projects.list',
    description: 'Список реальных проектов Builder / OneCore Studio.',
    category: 'builder',
    riskLevel: 'low',
    requiredMode: 'chat',
    parameters: [],
    source: 'host',
    enabled: true,
    tags: ['builder', 'read'],
  },
  {
    name: 'builder.project.create',
    description: 'Создать новый проект в MainProjectPlatform.',
    category: 'builder',
    riskLevel: 'medium',
    requiredMode: 'act',
    parameters: [
      { name: 'name', type: 'string', required: true, description: 'Название проекта' },
      { name: 'description', type: 'string', required: false, description: 'Описание проекта' },
    ],
    source: 'host',
    enabled: true,
    tags: ['builder', 'write'],
  },
  {
    name: 'builder.structure.get',
    description: 'Получить структуру блоков, сущностей и связей Builder.',
    category: 'builder',
    riskLevel: 'low',
    requiredMode: 'chat',
    parameters: [],
    source: 'host',
    enabled: true,
    tags: ['builder', 'structure', 'read'],
  },
  {
    name: 'builder.entity.create',
    description: 'Создать сущность или блок в структуре Builder.',
    category: 'builder',
    riskLevel: 'medium',
    requiredMode: 'act',
    parameters: [
      { name: 'name', type: 'string', required: true, description: 'Название сущности/блока' },
      { name: 'type', type: 'string', required: false, description: 'Тип сущности' },
      { name: 'description', type: 'string', required: false, description: 'Описание' },
    ],
    source: 'host',
    enabled: true,
    tags: ['builder', 'structure', 'write'],
  },
  {
    name: 'builder.project.delete',
    description: 'Удалить проект в Builder (высокий риск, требует Approval Ticket).',
    category: 'builder',
    riskLevel: 'critical',
    requiredMode: 'act',
    requiresApproval: true,
    parameters: [
      { name: 'projectId', type: 'string', required: true, description: 'ID проекта' },
    ],
    source: 'host',
    enabled: true,
    tags: ['builder', 'delete'],
  },
  {
    name: 'system.capabilities.list',
    description: 'Получить список активных capabilities платформы.',
    category: 'system',
    riskLevel: 'low',
    requiredMode: 'chat',
    parameters: [],
    source: 'builtin',
    enabled: true,
    tags: ['system', 'discovery'],
  },
];

export class ToolsModule implements LifecycleAdapter {
  private ctx: LifecycleContext | undefined;
  private storagePath: string | undefined;
  private started = false;
  private tools = new Map<string, ToolDefinition>();
  private hostHandlers = new Map<string, HostToolHandler>();

  constructor(private readonly overrideStoragePath?: string) {
    for (const def of BUILTIN_TOOLS) {
      this.tools.set(def.name, structuredClone(def));
    }
  }

  registerHostHandler(toolName: string, handler: HostToolHandler, definition?: ToolDefinition): void {
    this.hostHandlers.set(toolName, handler);
    if (definition !== undefined) {
      this.tools.set(definition.name, structuredClone(definition));
    }
  }

  init(ctx: LifecycleContext): LifecycleResult {
    this.ctx = ctx;
    this.storagePath = this.overrideStoragePath ?? (typeof ctx.config?.storagePath === 'string' ? ctx.config.storagePath : undefined);
    this.loadCustomTools();
    const caps = ctx.capabilities;
    if (caps !== undefined) {
      caps.registerHandler('tools.list@1', ctx.moduleId, (payload) => this.list(payload));
      caps.registerHandler('tools.register@1', ctx.moduleId, (payload) => this.register(payload));
      caps.registerHandler('tools.execute@1', ctx.moduleId, async (payload) => this.execute(payload));
      caps.registerHandler('tools.discover@1', ctx.moduleId, (payload) => this.discover(payload));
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
    this.ctx?.capabilities?.markModuleUnavailable(this.ctx.moduleId, 'tools stopped');
    return { ok: true };
  }

  health(): HealthStatus {
    return {
      state: this.started ? 'healthy' : 'unavailable',
      checkedAt: new Date().toISOString(),
      detail: `tools=${this.tools.size}, hostHandlers=${this.hostHandlers.size}`,
    };
  }

  private ensureRunning(): void {
    if (!this.started) throw new Error('Tools module is stopped');
  }

  private loadCustomTools(): void {
    if (this.storagePath === undefined || !existsSync(this.storagePath)) return;
    try {
      const parsed = JSON.parse(readFileSync(this.storagePath, 'utf8')) as { tools?: ToolDefinition[] };
      if (Array.isArray(parsed.tools)) {
        for (const t of parsed.tools) {
          if (t && typeof t.name === 'string' && !this.tools.has(t.name)) {
            this.tools.set(t.name, t);
          }
        }
      }
    } catch {
      // Ignore corrupt custom tool store.
    }
  }

  private persistCustomTools(): void {
    if (this.storagePath === undefined) return;
    const custom = [...this.tools.values()].filter(t => t.source === 'dynamic' || t.source === 'mcp');
    mkdirSync(dirname(this.storagePath), { recursive: true });
    const tmp = `${this.storagePath}.${process.pid}.${randomUUID()}.tmp`;
    writeFileSync(tmp, JSON.stringify({ version: 1, tools: custom }, null, 2) + '\n', 'utf8');
    renameSync(tmp, this.storagePath);
  }

  private list(raw: unknown): ToolDefinition[] {
    this.ensureRunning();
    const rec = (typeof raw === 'object' && raw !== null ? raw : {}) as Record<string, unknown>;
    const category = typeof rec.category === 'string' ? rec.category : undefined;
    const onlyEnabled = rec.enabledOnly === true;
    return [...this.tools.values()]
      .filter(t => (category === undefined || t.category === category) && (!onlyEnabled || t.enabled))
      .map(t => structuredClone(t));
  }

  private discover(raw: unknown): ToolDefinition[] {
    this.ensureRunning();
    const rec = (typeof raw === 'object' && raw !== null ? raw : {}) as Record<string, unknown>;
    const q = typeof rec.query === 'string' ? rec.query.trim().toLowerCase() : '';
    const allowedNames = Array.isArray(rec.allowedNames) ? new Set(rec.allowedNames.filter((x): x is string => typeof x === 'string')) : undefined;
    return [...this.tools.values()]
      .filter(t => t.enabled)
      .filter(t => allowedNames === undefined || allowedNames.has('*') || allowedNames.has(t.name))
      .filter(t => !q || `${t.name} ${t.description} ${t.category} ${(t.tags ?? []).join(' ')}`.toLowerCase().includes(q))
      .map(t => structuredClone(t));
  }

  private register(raw: unknown): ToolDefinition {
    this.ensureRunning();
    if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) {
      throw new TypeError('tool definition must be an object');
    }
    const rec = raw as Record<string, unknown>;
    const name = typeof rec.name === 'string' ? rec.name.trim() : '';
    if (!name || !/^[a-zA-Z0-9._-]+$/.test(name)) {
      throw new TypeError('tool name must be non-empty alphanumeric/._-');
    }
    const def: ToolDefinition = {
      name,
      description: typeof rec.description === 'string' ? rec.description.trim().slice(0, 500) : name,
      category: typeof rec.category === 'string' ? (rec.category as ToolDefinition['category']) : 'custom',
      riskLevel: typeof rec.riskLevel === 'string' && ['low', 'medium', 'high', 'critical'].includes(rec.riskLevel)
        ? (rec.riskLevel as ToolDefinition['riskLevel'])
        : 'medium',
      requiredMode: typeof rec.requiredMode === 'string' && ['chat', 'plan', 'act'].includes(rec.requiredMode)
        ? (rec.requiredMode as ToolDefinition['requiredMode'])
        : 'act',
      parameters: Array.isArray(rec.parameters) ? rec.parameters : [],
      source: rec.source === 'mcp' ? 'mcp' : 'dynamic',
      enabled: rec.enabled !== false,
      ...(typeof rec.requiresApproval === 'boolean' ? { requiresApproval: rec.requiresApproval } : {}),
      ...(Array.isArray(rec.tags) ? { tags: rec.tags.filter((x): x is string => typeof x === 'string') } : {}),
    };
    this.tools.set(def.name, def);
    this.persistCustomTools();
    return structuredClone(def);
  }

  private validateInput(def: ToolDefinition, input: Record<string, unknown>): string | null {
    for (const p of def.parameters) {
      if (p.required && !(p.name in input)) {
        return `Missing required parameter: ${p.name}`;
      }
      if (p.name in input && input[p.name] !== undefined && input[p.name] !== null) {
        const val = input[p.name];
        if (p.type === 'array' && !Array.isArray(val)) return `Parameter "${p.name}" must be an array`;
        if (p.type === 'object' && (typeof val !== 'object' || Array.isArray(val))) return `Parameter "${p.name}" must be an object`;
        if ((p.type === 'string' || p.type === 'number' || p.type === 'boolean') && typeof val !== p.type) {
          return `Parameter "${p.name}" must be of type ${p.type}`;
        }
      }
    }
    return null;
  }

  private async execute(raw: unknown): Promise<ToolExecutionResult> {
    this.ensureRunning();
    const executionId = `tex_${randomUUID().slice(0, 12)}`;
    const started = performance.now();
    const req = (typeof raw === 'object' && raw !== null ? raw : {}) as Partial<ToolExecutionRequest>;
    const toolName = typeof req.toolName === 'string' ? req.toolName.trim() : '';
    const input = typeof req.input === 'object' && req.input !== null && !Array.isArray(req.input)
      ? (req.input as Record<string, unknown>)
      : {};
    const callerId = typeof req.callerId === 'string' && req.callerId.trim() ? req.callerId.trim() : 'anonymous';
    const callerKind = req.callerKind ?? 'agent';
    const mode = req.mode ?? 'chat';

    const def = this.tools.get(toolName);
    if (!def || !def.enabled) {
      return {
        ok: false,
        toolName,
        executionId,
        latencyMs: Math.round(performance.now() - started),
        error: def ? `Tool "${toolName}" is disabled` : `Unknown tool: "${toolName}"`,
        timestamp: new Date().toISOString(),
      };
    }

    const validationError = this.validateInput(def, input);
    if (validationError !== null) {
      return {
        ok: false,
        toolName,
        executionId,
        latencyMs: Math.round(performance.now() - started),
        error: validationError,
        timestamp: new Date().toISOString(),
      };
    }

    // Mandatory server-side permission & approval check via permissions module
    const permCheck = await this.ctx?.capabilities?.invoke<unknown, PermissionCheckResult>('permissions.check@1', {
      subjectId: callerId,
      subjectKind: callerKind,
      ...(req.role !== undefined ? { role: req.role } : {}),
      ...(req.projectId !== undefined ? { projectId: req.projectId } : {}),
      mode,
      action: def.riskLevel === 'critical' || toolName.includes('delete') ? 'delete' : def.requiredMode === 'act' ? 'write' : 'read',
      toolName,
      riskLevel: def.requiresApproval ? 'critical' : def.riskLevel,
      ...(req.approvalTicketId !== undefined ? { approvalTicketId: req.approvalTicketId } : {}),
    }, { timeoutMs: 3000 });

    if (permCheck !== undefined && (!permCheck.ok || !permCheck.value.allowed)) {
      const val = permCheck.ok ? permCheck.value : undefined;
      void this.ctx?.events?.publish({
        eventId: randomUUID(),
        eventName: 'tools.blocked',
        contractVersion: '1.0.0',
        timestamp: new Date().toISOString(),
        sourceModuleId: this.ctx.moduleId,
        payload: { executionId, toolName, callerId, reason: val?.reason ?? 'permission check failed' },
      }).catch(() => undefined);
      return {
        ok: false,
        toolName,
        executionId,
        latencyMs: Math.round(performance.now() - started),
        blockedByPermission: true,
        requiresApproval: val?.requiresApproval ?? false,
        error: val?.reason ?? 'Permission check unavailable',
        timestamp: new Date().toISOString(),
      };
    }

    let ticketConsumed = false;
    if (req.approvalTicketId !== undefined && (def.requiresApproval || def.riskLevel === 'high' || def.riskLevel === 'critical')) {
      const consumed = await this.ctx?.capabilities?.invoke<unknown, { consumed: boolean; reason?: string }>('permissions.approval.consume@1', {
        ticketId: req.approvalTicketId,
        callerId,
        action: def.riskLevel === 'critical' || toolName.includes('delete') ? 'delete' : def.requiredMode === 'act' ? 'write' : 'read',
        toolName,
        ...(req.projectId !== undefined ? { projectId: req.projectId } : {}),
      }, { timeoutMs: 3000 });
      if (!consumed || !consumed.ok || !consumed.value.consumed) {
        return {
          ok: false,
          toolName,
          executionId,
          latencyMs: Math.round(performance.now() - started),
          blockedByPermission: true,
          requiresApproval: true,
          error: consumed?.ok ? (consumed.value.reason ?? 'Approval ticket could not be consumed') : 'Approval ticket consumption failed',
          timestamp: new Date().toISOString(),
        };
      }
      ticketConsumed = true;
    }

    try {
      let output: unknown;
      const hostHandler = this.hostHandlers.get(toolName);
      if (hostHandler !== undefined) {
        output = await hostHandler(input, {
          callerId,
          ...(req.role !== undefined ? { role: req.role } : {}),
          ...(req.projectId !== undefined ? { projectId: req.projectId } : {}),
          ...(req.sessionId !== undefined ? { sessionId: req.sessionId } : {}),
        });
      } else if (toolName === 'journal.record') {
        const res = await this.ctx?.capabilities?.invoke('journal.record@1', {
          timestamp: new Date().toISOString(),
          moduleId: callerId,
          action: String(input.action ?? 'tool.note'),
          severity: input.severity === 'warning' || input.severity === 'error' ? input.severity : 'info',
          payload: input.payload ?? {},
        });
        if (!res?.ok) throw new Error(res?.error.message ?? 'journal.record unavailable');
        output = res.value;
      } else if (toolName === 'journal.query') {
        const res = await this.ctx?.capabilities?.invoke('journal.query@1', {
          ...(typeof input.limit === 'number' ? { limit: input.limit } : { limit: 25 }),
          ...(typeof input.moduleId === 'string' ? { moduleId: input.moduleId } : {}),
        });
        if (!res?.ok) throw new Error(res?.error.message ?? 'journal.query unavailable');
        output = res.value;
      } else if (toolName === 'memory.search') {
        const res = await this.ctx?.capabilities?.invoke('memory.search@1', input);
        if (!res?.ok) throw new Error(res?.error.message ?? 'memory.search unavailable');
        output = res.value;
      } else if (toolName === 'memory.save') {
        const res = await this.ctx?.capabilities?.invoke('memory.save@1', { ...input, source: callerId });
        if (!res?.ok) throw new Error(res?.error.message ?? 'memory.save unavailable');
        output = res.value;
      } else if (toolName === 'knowledge.search') {
        const res = await this.ctx?.capabilities?.invoke('knowledge.search@1', input);
        if (!res?.ok) throw new Error(res?.error.message ?? 'knowledge.search unavailable');
        output = res.value;
      } else if (toolName === 'system.capabilities.list') {
        output = this.ctx?.capabilities?.list() ?? [];
      } else {
        throw new Error(`No execution adapter registered for tool "${toolName}"`);
      }

      const result: ToolExecutionResult = {
        ok: true,
        toolName,
        executionId,
        latencyMs: Math.round(performance.now() - started),
        output,
        ticketConsumed,
        timestamp: new Date().toISOString(),
      };
      this.logExecution(result, callerId, req.correlationId);
      return result;
    } catch (error) {
      const result: ToolExecutionResult = {
        ok: false,
        toolName,
        executionId,
        latencyMs: Math.round(performance.now() - started),
        error: error instanceof Error ? error.message : String(error),
        ticketConsumed,
        timestamp: new Date().toISOString(),
      };
      this.logExecution(result, callerId, req.correlationId);
      return result;
    }
  }

  private logExecution(result: ToolExecutionResult, callerId: string, correlationId?: string): void {
    void this.ctx?.capabilities?.invoke('journal.record@1', {
      timestamp: result.timestamp,
      moduleId: 'tools',
      action: result.ok ? 'tool.executed' : 'tool.failed',
      severity: result.ok ? 'info' : 'warning',
      ...(correlationId !== undefined ? { correlationId } : {}),
      payload: {
        executionId: result.executionId,
        toolName: result.toolName,
        callerId,
        ok: result.ok,
        latencyMs: result.latencyMs,
        ticketConsumed: result.ticketConsumed ?? false,
        ...(result.error !== undefined ? { error: result.error } : {}),
      },
    }, { timeoutMs: 2000 }).catch(() => undefined);

    void this.ctx?.events?.publish({
      eventId: randomUUID(),
      eventName: 'tools.executed',
      contractVersion: '1.0.0',
      timestamp: result.timestamp,
      sourceModuleId: this.ctx.moduleId,
      payload: { executionId: result.executionId, toolName: result.toolName, callerId, ok: result.ok, latencyMs: result.latencyMs },
    }).catch(() => undefined);
  }
}

export function createToolsAdapter(storagePath?: string): ToolsModule {
  return new ToolsModule(storagePath);
}
