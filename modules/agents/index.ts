import { randomUUID } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import type { AgentExecuteRequest, AgentExecuteResult, AgentLifecycleState, AgentRecord, AgentRole } from '../../contracts/agents@1.js';
import type { ContextBuildOutput } from '../../contracts/context@1.js';
import type { ModelChatResponse, ModelTaskKind } from '../../contracts/models@1.js';
import type { ExecutionMode, PermissionCheckResult } from '../../contracts/permissions@1.js';
import type { ToolExecutionResult } from '../../contracts/tools@1.js';
import type { HealthStatus, LifecycleAdapter, LifecycleContext, LifecycleResult } from '../../core/lifecycle/dependency-plan.js';

const VALID_ROLES = new Set<AgentRole>(['manager', 'dispatcher', 'researcher', 'analyst', 'architect', 'developer', 'reviewer', 'qa', 'builder_interface', 'custom']);
const VALID_STATES = new Set<AgentLifecycleState>(['idle', 'active', 'busy', 'paused', 'stopped', 'error']);
const VALID_MODES = new Set<ExecutionMode>(['chat', 'plan', 'act']);

function defaultAgents(): AgentRecord[] {
  const now = new Date().toISOString();
  const base = (
    agentId: string,
    name: string,
    role: AgentRole,
    description: string,
    systemPrompt: string,
    profile: AgentRecord['profile'],
    mode: ExecutionMode,
    allowedTools: string[],
    allowedTaskKinds: ModelTaskKind[],
    canCreateSubAgents: boolean,
    canFinalizeUserTask: boolean,
  ): AgentRecord => ({
    agentId,
    name,
    role,
    description,
    systemPrompt,
    profile,
    mode,
    temperature: role === 'developer' || role === 'qa' || role === 'reviewer' ? 0.2 : 0.4,
    maxTokens: profile === 'strong' ? 4096 : 2048,
    state: 'idle',
    capabilities: { allowedTools, allowedSkills: ['*'], allowedTaskKinds, canCreateSubAgents, canFinalizeUserTask, maxConcurrency: 2 },
    assignedProjects: [],
    assignedTasks: [],
    createdBy: 'system',
    createdAt: now,
    updatedAt: now,
    runCount: 0,
    errorCount: 0,
  });

  return [
    base('manager', 'Manager', 'manager', 'Владелец итогового решения по задачам пользователя.', 'Ты — Manager в OneCoreAI-M. Формулируй критерии приёмки, проверяй результаты исполнителей и принимай итоговое решение.', 'strong', 'act', ['journal.query', 'knowledge.search', 'memory.search', 'memory.save', 'system.capabilities.list'], ['planning', 'analysis', 'chat'], true, true),
    base('dispatcher', 'Dispatcher', 'dispatcher', 'Маршрутизация и распределение задач между агентами (без права финализировать задачу пользователя).', 'Ты — Dispatcher. Классифицируй запросы, подбирай нужного исполнителя и передавай контекст. Никогда не объявляй итоговую задачу пользователя завершённой самостоятельно.', 'lightweight', 'plan', ['journal.query', 'knowledge.search', 'memory.search', 'system.capabilities.list'], ['routing', 'summarization'], false, false),
    base('researcher', 'Researcher', 'researcher', 'Сбор фактов, контекста и анализ существующих данных.', 'Ты — Researcher. Собирай факты из базы знаний, памяти и журнала; чётко отделяй факты от гипотез.', 'standard', 'chat', ['journal.query', 'knowledge.search', 'memory.search'], ['research', 'summarization'], false, false),
    base('analyst', 'Analyst', 'analyst', 'Анализ требований, рисков и метрик качества.', 'Ты — Analyst. Декомпозируй требования, выявляй риски, конфликты и зависимости.', 'standard', 'plan', ['journal.query', 'knowledge.search', 'memory.search'], ['analysis', 'planning'], false, false),
    base('architect', 'Architect', 'architect', 'Проектирование контрактов, границ модулей и архитектуры.', 'Ты — Architect. Проектируй строгие контракты, изоляцию модулей и отказоустойчивость без дублирования инфраструктуры.', 'strong', 'plan', ['journal.query', 'knowledge.search', 'memory.search', 'builder.projects.list', 'builder.structure.get'], ['planning', 'review'], true, false),
    base('developer', 'Developer', 'developer', 'Реализация модулей, API и интеграций.', 'Ты — Developer. Реализуй чистый, строгий TypeScript код в рамках заданных контрактов.', 'standard', 'act', ['journal.record', 'journal.query', 'memory.search', 'memory.save', 'knowledge.search', 'builder.structure.get', 'builder.entity.create'], ['coding', 'builder'], false, false),
    base('reviewer', 'Reviewer', 'reviewer', 'Проверка безопасности, архитектуры и соответствия контрактам.', 'Ты — Reviewer. Ищи дефекты, нарушения контрактов, риски безопасности и регрессии.', 'strong', 'plan', ['journal.query', 'knowledge.search', 'memory.search'], ['review', 'analysis'], false, false),
    base('qa', 'QA Engineer', 'qa', 'Верификация критериев приёмки и сценариев отказа.', 'Ты — QA. Проверяй выполнение всех критериев приёмки, граничные случаи и устойчивость к сбоям.', 'standard', 'plan', ['journal.query', 'knowledge.search', 'memory.search', 'system.capabilities.list'], ['qa', 'review'], false, false),
    base('builder-interface', 'BuilderProjectInterface Agent', 'builder_interface', 'Реальная работа с проектами, сущностями и структурой Builder / OneCore Studio.', 'Ты — BuilderProjectInterface Agent. Используй только реальные инструменты Builder для чтения и изменения проектов и структуры блоков.', 'standard', 'act', ['builder.projects.list', 'builder.project.create', 'builder.structure.get', 'builder.entity.create', 'builder.project.delete', 'journal.record', 'memory.search'], ['builder', 'coding'], false, false),
  ];
}

function taskKindForRole(role: AgentRole): ModelTaskKind {
  switch (role) {
    case 'manager': return 'planning';
    case 'dispatcher': return 'routing';
    case 'researcher': return 'research';
    case 'analyst': return 'analysis';
    case 'architect': return 'planning';
    case 'developer': return 'coding';
    case 'reviewer': return 'review';
    case 'qa': return 'qa';
    case 'builder_interface': return 'builder';
    default: return 'chat';
  }
}

export class AgentsModule implements LifecycleAdapter {
  private ctx: LifecycleContext | undefined;
  private storagePath: string | undefined;
  private started = false;
  private agents = new Map<string, AgentRecord>();

  constructor(private readonly overrideStoragePath?: string) {
    for (const a of defaultAgents()) this.agents.set(a.agentId, a);
  }

  init(ctx: LifecycleContext): LifecycleResult {
    this.ctx = ctx;
    this.storagePath = this.overrideStoragePath ?? (typeof ctx.config?.storagePath === 'string' ? ctx.config.storagePath : undefined);
    this.load();
    const caps = ctx.capabilities;
    if (caps !== undefined) {
      caps.registerHandler('agents.list@1', ctx.moduleId, () => this.list());
      caps.registerHandler('agents.get@1', ctx.moduleId, (payload) => this.get(payload));
      caps.registerHandler('agents.create@1', ctx.moduleId, async (payload) => this.create(payload));
      caps.registerHandler('agents.update@1', ctx.moduleId, (payload) => this.update(payload));
      caps.registerHandler('agents.delete@1', ctx.moduleId, (payload) => this.remove(payload));
      caps.registerHandler('agents.lifecycle@1', ctx.moduleId, (payload) => this.setState(payload));
      caps.registerHandler('agents.assign@1', ctx.moduleId, (payload) => this.assign(payload));
      caps.registerHandler('agents.execute@1', ctx.moduleId, async (payload) => this.execute(payload));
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
    this.ctx?.capabilities?.markModuleUnavailable(this.ctx.moduleId, 'agents stopped');
    return { ok: true };
  }

  health(): HealthStatus {
    return {
      state: this.started ? 'healthy' : 'unavailable',
      checkedAt: new Date().toISOString(),
      detail: `agents=${this.agents.size}`,
    };
  }

  private ensureRunning(): void {
    if (!this.started) throw new Error('Agents module is stopped');
  }

  private load(): void {
    if (this.storagePath === undefined || !existsSync(this.storagePath)) return;
    try {
      const parsed = JSON.parse(readFileSync(this.storagePath, 'utf8')) as { agents?: AgentRecord[] };
      if (Array.isArray(parsed.agents)) {
        for (const a of parsed.agents) {
          if (a && typeof a.agentId === 'string') {
            // Merge defaults while keeping custom agents and edits
            this.agents.set(a.agentId, a);
          }
        }
      }
    } catch {
      // Keep default seeded agents.
    }
  }

  private persist(): void {
    if (this.storagePath === undefined) return;
    mkdirSync(dirname(this.storagePath), { recursive: true });
    const tmp = `${this.storagePath}.${process.pid}.${randomUUID()}.tmp`;
    writeFileSync(tmp, JSON.stringify({ version: 1, agents: [...this.agents.values()] }, null, 2) + '\n', 'utf8');
    renameSync(tmp, this.storagePath);
  }

  private publish(eventName: string, payload: unknown): void {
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

  private list(): AgentRecord[] {
    this.ensureRunning();
    return [...this.agents.values()].map(a => structuredClone(a));
  }

  private get(raw: unknown): AgentRecord | null {
    this.ensureRunning();
    const id = typeof raw === 'string' ? raw : typeof (raw as { agentId?: unknown })?.agentId === 'string' ? String((raw as { agentId: string }).agentId) : '';
    const found = this.agents.get(id.trim());
    return found ? structuredClone(found) : null;
  }

  private async create(raw: unknown): Promise<AgentRecord> {
    this.ensureRunning();
    if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) throw new TypeError('agent payload must be an object');
    const rec = raw as Record<string, unknown>;
    const createdBy = typeof rec.createdBy === 'string' && rec.createdBy.trim() ? rec.createdBy.trim() : 'user';
    const creatorKind = rec.creatorKind === 'agent' ? 'agent' : 'user';

    // If an agent creates another agent, verify via permissions module (no self-elevation!)
    if (creatorKind === 'agent') {
      const creator = this.agents.get(createdBy);
      if (creator && !creator.capabilities.canCreateSubAgents) {
        throw new Error(`Агент "${createdBy}" не имеет права создавать подагентов.`);
      }
      const perm = await this.ctx?.capabilities?.invoke<unknown, PermissionCheckResult>('permissions.check@1', {
        subjectId: createdBy,
        subjectKind: 'agent',
        ...(creator ? { role: creator.role } : {}),
        mode: creator?.mode ?? 'act',
        action: 'create_agent',
        riskLevel: 'medium',
      });
      if (perm && (!perm.ok || !perm.value.allowed)) {
        throw new Error(perm.ok ? perm.value.reason : 'Permission denied for agent creation');
      }
    }

    const name = typeof rec.name === 'string' ? rec.name.trim().slice(0, 80) : '';
    if (!name) throw new TypeError('agent name is required');
    const rawId = typeof rec.agentId === 'string' && rec.agentId.trim()
      ? rec.agentId.trim()
      : `${name.toLowerCase().replace(/[^a-z0-9]+/g, '-')}-${randomUUID().slice(0, 6)}`;
    const agentId = rawId.replace(/[^a-zA-Z0-9._-]/g, '-').slice(0, 64);
    if (this.agents.has(agentId)) throw new Error(`Agent "${agentId}" already exists`);
    const role: AgentRole = typeof rec.role === 'string' && VALID_ROLES.has(rec.role as AgentRole) ? (rec.role as AgentRole) : 'custom';
    const requestedTools = Array.isArray(rec.allowedTools) ? rec.allowedTools.filter((x): x is string => typeof x === 'string') : ['knowledge.search', 'memory.search'];

    // Hard rule: agents can never grant a subagent more tools than they have themselves.
    const allowedTools = creatorKind === 'agent' && this.agents.has(createdBy)
      ? requestedTools.filter(t => this.agents.get(createdBy)!.capabilities.allowedTools.includes(t))
      : requestedTools;

    const now = new Date().toISOString();
    const agent: AgentRecord = {
      agentId,
      name,
      role,
      description: typeof rec.description === 'string' ? rec.description.trim().slice(0, 300) : '',
      systemPrompt: typeof rec.systemPrompt === 'string' ? rec.systemPrompt.slice(0, 8000) : `Ты — агент ${name} (роль: ${role}).`,
      profile: rec.profile === 'lightweight' || rec.profile === 'strong' ? rec.profile : 'standard',
      mode: typeof rec.mode === 'string' && VALID_MODES.has(rec.mode as ExecutionMode) ? (rec.mode as ExecutionMode) : 'chat',
      temperature: typeof rec.temperature === 'number' && Number.isFinite(rec.temperature) ? Math.max(0, Math.min(2, rec.temperature)) : 0.4,
      maxTokens: typeof rec.maxTokens === 'number' && Number.isFinite(rec.maxTokens) ? Math.round(Math.max(128, Math.min(32768, rec.maxTokens))) : 2048,
      state: 'idle',
      capabilities: {
        allowedTools,
        allowedSkills: Array.isArray(rec.allowedSkills) ? rec.allowedSkills.filter((x): x is string => typeof x === 'string') : ['*'],
        allowedTaskKinds: [taskKindForRole(role)],
        canCreateSubAgents: creatorKind === 'user' && rec.canCreateSubAgents === true,
        canFinalizeUserTask: creatorKind === 'user' && role === 'manager',
        maxConcurrency: 2,
      },
      assignedProjects: Array.isArray(rec.assignedProjects) ? rec.assignedProjects.filter((x): x is string => typeof x === 'string') : [],
      assignedTasks: [],
      createdBy,
      createdAt: now,
      updatedAt: now,
      runCount: 0,
      errorCount: 0,
      ...(typeof rec.preferredProvider === 'string' ? { preferredProvider: rec.preferredProvider as NonNullable<AgentRecord['preferredProvider']> } : {}),
      ...(typeof rec.preferredModel === 'string' && rec.preferredModel.trim() ? { preferredModel: rec.preferredModel.trim() } : {}),
    };
    this.agents.set(agentId, agent);
    this.persist();
    this.publish('agents.created', agent);
    void this.ctx?.capabilities?.invoke('journal.record@1', {
      timestamp: now,
      moduleId: 'agents',
      action: 'agent.created',
      severity: 'info',
      payload: { agentId, name, role, createdBy, creatorKind },
    }, { timeoutMs: 2000 }).catch(() => undefined);
    return structuredClone(agent);
  }

  private update(raw: unknown): AgentRecord {
    this.ensureRunning();
    const rec = (typeof raw === 'object' && raw !== null ? raw : {}) as Record<string, unknown>;
    const agentId = typeof rec.agentId === 'string' ? rec.agentId.trim() : '';
    const agent = this.agents.get(agentId);
    if (!agent) throw new Error(`Agent not found: ${agentId}`);
    if (typeof rec.name === 'string' && rec.name.trim()) agent.name = rec.name.trim().slice(0, 80);
    if (typeof rec.description === 'string') agent.description = rec.description.trim().slice(0, 300);
    if (typeof rec.systemPrompt === 'string') agent.systemPrompt = rec.systemPrompt.slice(0, 8000);
    if (rec.profile === 'lightweight' || rec.profile === 'standard' || rec.profile === 'strong') agent.profile = rec.profile;
    if (typeof rec.mode === 'string' && VALID_MODES.has(rec.mode as ExecutionMode)) agent.mode = rec.mode as ExecutionMode;
    if (typeof rec.temperature === 'number' && Number.isFinite(rec.temperature)) agent.temperature = Math.max(0, Math.min(2, rec.temperature));
    if (typeof rec.maxTokens === 'number' && Number.isFinite(rec.maxTokens)) agent.maxTokens = Math.round(Math.max(128, Math.min(32768, rec.maxTokens)));
    if (typeof rec.preferredProvider === 'string' && rec.preferredProvider.trim()) agent.preferredProvider = rec.preferredProvider.trim() as NonNullable<AgentRecord['preferredProvider']>;
    if (typeof rec.preferredModel === 'string' && rec.preferredModel.trim()) agent.preferredModel = rec.preferredModel.trim();
    if (Array.isArray(rec.allowedTools) && rec.callerKind !== 'agent') {
      agent.capabilities.allowedTools = rec.allowedTools.filter((x): x is string => typeof x === 'string');
    }
    agent.updatedAt = new Date().toISOString();
    this.persist();
    this.publish('agents.updated', agent);
    return structuredClone(agent);
  }

  private remove(raw: unknown): { deleted: boolean; agentId: string } {
    this.ensureRunning();
    const agentId = typeof raw === 'string' ? raw.trim() : typeof (raw as { agentId?: unknown })?.agentId === 'string' ? String((raw as { agentId: string }).agentId).trim() : '';
    const existing = this.agents.get(agentId);
    if (!existing) throw new Error(`Agent not found: ${agentId}`);
    if (existing.createdBy === 'system') throw new Error('Встроенных системных агентов нельзя удалять (можно перевести в paused/stopped).');
    this.agents.delete(agentId);
    this.persist();
    return { deleted: true, agentId };
  }

  private setState(raw: unknown): AgentRecord {
    this.ensureRunning();
    const rec = (typeof raw === 'object' && raw !== null ? raw : {}) as Record<string, unknown>;
    const agentId = typeof rec.agentId === 'string' ? rec.agentId.trim() : '';
    const state = typeof rec.state === 'string' && VALID_STATES.has(rec.state as AgentLifecycleState) ? (rec.state as AgentLifecycleState) : undefined;
    const agent = this.agents.get(agentId);
    if (!agent || state === undefined) throw new Error('Valid agentId and state are required');
    agent.state = state;
    agent.updatedAt = new Date().toISOString();
    this.persist();
    this.publish('agents.state.changed', { agentId, state });
    return structuredClone(agent);
  }

  private assign(raw: unknown): AgentRecord {
    this.ensureRunning();
    const rec = (typeof raw === 'object' && raw !== null ? raw : {}) as Record<string, unknown>;
    const agentId = typeof rec.agentId === 'string' ? rec.agentId.trim() : '';
    const agent = this.agents.get(agentId);
    if (!agent) throw new Error(`Agent not found: ${agentId}`);
    if (typeof rec.projectId === 'string' && rec.projectId.trim() && !agent.assignedProjects.includes(rec.projectId.trim())) {
      agent.assignedProjects.push(rec.projectId.trim());
    }
    if (typeof rec.taskId === 'string' && rec.taskId.trim() && !agent.assignedTasks.includes(rec.taskId.trim())) {
      agent.assignedTasks.push(rec.taskId.trim());
    }
    agent.updatedAt = new Date().toISOString();
    this.persist();
    return structuredClone(agent);
  }

  private async execute(raw: unknown): Promise<AgentExecuteResult> {
    this.ensureRunning();
    const started = performance.now();
    const traceId = `tr_${randomUUID().slice(0, 12)}`;
    const req = (typeof raw === 'object' && raw !== null ? raw : {}) as Partial<AgentExecuteRequest>;
    const agentId = typeof req.agentId === 'string' && req.agentId.trim() ? req.agentId.trim() : 'manager';
    const agent = this.agents.get(agentId);
    if (!agent) throw new Error(`Agent not found: ${agentId}`);
    if (agent.state === 'stopped' || agent.state === 'paused') {
      throw new Error(`Агент "${agent.name}" находится в состоянии "${agent.state}".`);
    }

    const mode = req.mode ?? agent.mode;
    agent.state = 'busy';
    agent.lastActiveAt = new Date().toISOString();
    this.publish('agents.state.changed', { agentId, state: 'busy' });

    const toolResults: AgentExecuteResult['toolResults'] = [];
    let blockedCalls = 0;

    try {
      // Optional explicit tool calls run strictly through unified Tools + Permissions
      if (Array.isArray(req.toolCalls)) {
        for (const call of req.toolCalls) {
          if (!agent.capabilities.allowedTools.includes('*') && !agent.capabilities.allowedTools.includes(call.toolName)) {
            blockedCalls += 1;
            toolResults.push({ toolName: call.toolName, ok: false, blockedByPermission: true, error: `Инструмент "${call.toolName}" не разрешён агенту "${agent.name}".` });
            continue;
          }
          const tRes = await this.ctx?.capabilities?.invoke<unknown, ToolExecutionResult>('tools.execute@1', {
            toolName: call.toolName,
            input: call.input ?? {},
            callerId: agent.agentId,
            callerKind: 'agent',
            role: agent.role,
            mode,
            ...(req.projectId !== undefined ? { projectId: req.projectId } : {}),
            ...(req.sessionId !== undefined ? { sessionId: req.sessionId } : {}),
            ...(call.approvalTicketId !== undefined ? { approvalTicketId: call.approvalTicketId } : {}),
            ...(req.correlationId !== undefined ? { correlationId: req.correlationId } : {}),
          }, { timeoutMs: 10000 });
          if (tRes && tRes.ok) {
            if (tRes.value.blockedByPermission) blockedCalls += 1;
            toolResults.push({
              toolName: call.toolName,
              ok: tRes.value.ok,
              ...(tRes.value.blockedByPermission !== undefined ? { blockedByPermission: tRes.value.blockedByPermission } : {}),
              ...(tRes.value.requiresApproval !== undefined ? { requiresApproval: tRes.value.requiresApproval } : {}),
              ...(tRes.value.error !== undefined ? { error: tRes.value.error } : {}),
              ...(tRes.value.output !== undefined ? { output: tRes.value.output } : {}),
            });
          } else {
            toolResults.push({ toolName: call.toolName, ok: false, error: tRes?.ok === false ? tRes.error.message : 'tools.execute unavailable' });
          }
        }
      }

      const previousResults = [
        ...(Array.isArray(req.previousResults) ? req.previousResults : []),
        ...toolResults.map(tr => ({
          label: `tool:${tr.toolName}`,
          content: tr.ok ? JSON.stringify(tr.output ?? {}).slice(0, 1200) : `ERROR: ${tr.error ?? 'failed'}`,
        })),
      ];

      // Step 1: Unified Context Builder
      const ctxRes = await this.ctx?.capabilities?.invoke<unknown, ContextBuildOutput>('context.build@1', {
        userMessage: typeof req.message === 'string' ? req.message : '',
        agentId: agent.agentId,
        agentName: agent.name,
        role: agent.role,
        systemPrompt: agent.systemPrompt,
        mode,
        profile: agent.profile,
        allowedToolNames: agent.capabilities.allowedTools,
        ...(req.projectId !== undefined ? { projectId: req.projectId } : {}),
        ...(req.sessionId !== undefined ? { sessionId: req.sessionId } : {}),
        ...(req.taskId !== undefined ? { taskId: req.taskId } : {}),
        ...(req.history !== undefined ? { history: req.history } : {}),
        ...(previousResults.length > 0 ? { previousResults } : {}),
        tokenBudget: Math.min(12000, agent.maxTokens * 2),
      }, { timeoutMs: 8000 });

      const builtContext = ctxRes?.ok ? ctxRes.value : undefined;

      // Step 2: Unified Model Provider & Router
      const chatRes = await this.ctx?.capabilities?.invoke<unknown, ModelChatResponse>('models.chat@1', {
        ...(agent.preferredProvider !== undefined ? { provider: agent.preferredProvider } : {}),
        ...(agent.preferredModel !== undefined ? { model: agent.preferredModel } : {}),
        profile: agent.profile,
        taskKind: taskKindForRole(agent.role),
        role: agent.role,
        agentId: agent.agentId,
        systemPrompt: builtContext?.systemPrompt ?? agent.systemPrompt,
        messages: builtContext?.messages ?? [{ role: 'user', content: String(req.message ?? '') }],
        temperature: agent.temperature,
        maxTokens: agent.maxTokens,
        ...(builtContext?.contextHash !== undefined ? { contextHash: builtContext.contextHash } : {}),
      }, { timeoutMs: 45000 });

      const latencyMs = Math.round(performance.now() - started);
      const modelOutput = chatRes?.ok ? chatRes.value : undefined;
      agent.runCount += 1;
      if (!modelOutput?.ok) agent.errorCount += 1;
      agent.state = 'active';
      agent.updatedAt = new Date().toISOString();
      this.persist();

      const result: AgentExecuteResult = {
        ok: modelOutput?.ok ?? false,
        agentId: agent.agentId,
        role: agent.role,
        reply: modelOutput?.reply ?? (chatRes && !chatRes.ok ? chatRes.error.message : 'Модуль моделей недоступен'),
        provider: modelOutput?.provider ?? 'gemini',
        model: modelOutput?.model ?? 'gemini-2.5-flash',
        configured: modelOutput?.configured ?? false,
        contextHash: builtContext?.contextHash ?? 'direct',
        estimatedTokens: builtContext?.estimatedTokens ?? (modelOutput?.estimatedInputTokens ?? 0),
        latencyMs,
        toolResults,
        traceId,
        ...(modelOutput?.error !== undefined ? { error: modelOutput.error } : {}),
      };

      void this.ctx?.capabilities?.invoke('evaluation.record-trace@1', {
        traceId,
        timestamp: new Date().toISOString(),
        agentId: agent.agentId,
        role: agent.role,
        provider: result.provider,
        model: result.model,
        ...(req.taskId !== undefined ? { operationId: req.taskId } : {}),
        latencyMs,
        inputTokens: modelOutput?.estimatedInputTokens ?? result.estimatedTokens,
        outputTokens: modelOutput?.estimatedOutputTokens ?? 0,
        toolCallsCount: toolResults.length,
        blockedCallsCount: blockedCalls,
        ok: result.ok,
        ...(result.error !== undefined ? { error: result.error } : {}),
        contextHash: result.contextHash,
      }, { timeoutMs: 2000 }).catch(() => undefined);

      void this.ctx?.capabilities?.invoke('journal.record@1', {
        timestamp: new Date().toISOString(),
        moduleId: 'agents',
        action: result.ok ? 'agent.executed' : 'agent.failed',
        severity: result.ok ? 'info' : 'error',
        ...(req.correlationId !== undefined ? { correlationId: req.correlationId } : {}),
        payload: { traceId, agentId: agent.agentId, role: agent.role, provider: result.provider, model: result.model, latencyMs, toolCalls: toolResults.length, contextHash: result.contextHash },
      }, { timeoutMs: 2000 }).catch(() => undefined);

      this.publish('agents.executed', { traceId, agentId: agent.agentId, role: agent.role, ok: result.ok, latencyMs });
      return result;
    } catch (error) {
      agent.errorCount += 1;
      agent.state = 'error';
      agent.updatedAt = new Date().toISOString();
      this.persist();
      throw error;
    }
  }
}

export function createAgentsAdapter(storagePath?: string): AgentsModule {
  return new AgentsModule(storagePath);
}
