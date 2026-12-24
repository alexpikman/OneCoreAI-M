import { randomUUID } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import type { AgentExecuteResult, AgentRecord } from '../../contracts/agents@1.js';
import type { OrchestrationPlanInput, OrchestrationRun, OrchestrationStep } from '../../contracts/orchestrator@1.js';
import type { TaskOperationRecord } from '../../contracts/tasks@1.js';
import type { HealthStatus, LifecycleAdapter, LifecycleContext, LifecycleResult } from '../../core/lifecycle/dependency-plan.js';

export class OrchestratorModule implements LifecycleAdapter {
  private ctx: LifecycleContext | undefined;
  private storagePath: string | undefined;
  private started = false;
  private runs = new Map<string, OrchestrationRun>();
  private cancelledRuns = new Set<string>();

  constructor(private readonly overrideStoragePath?: string) {}

  init(ctx: LifecycleContext): LifecycleResult {
    this.ctx = ctx;
    this.storagePath = this.overrideStoragePath ?? (typeof ctx.config?.storagePath === 'string' ? ctx.config.storagePath : undefined);
    this.load();
    const caps = ctx.capabilities;
    if (caps !== undefined) {
      caps.registerHandler('orchestrator.plan@1', ctx.moduleId, async (payload) => this.plan(payload));
      caps.registerHandler('orchestrator.run@1', ctx.moduleId, async (payload) => this.run(payload));
      caps.registerHandler('orchestrator.cancel@1', ctx.moduleId, async (payload) => this.cancel(payload));
      caps.registerHandler('orchestrator.status@1', ctx.moduleId, (payload) => this.status(payload));
      caps.registerHandler('orchestrator.runs@1', ctx.moduleId, () => [...this.runs.values()].slice().reverse().map(r => structuredClone(r)));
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
    this.ctx?.capabilities?.markModuleUnavailable(this.ctx.moduleId, 'orchestrator stopped');
    return { ok: true };
  }

  health(): HealthStatus {
    return { state: this.started ? 'healthy' : 'unavailable', checkedAt: new Date().toISOString(), detail: `runs=${this.runs.size}` };
  }

  private ensureRunning(): void {
    if (!this.started) throw new Error('Orchestrator module is stopped');
  }

  private load(): void {
    if (this.storagePath === undefined || !existsSync(this.storagePath)) return;
    try {
      const parsed = JSON.parse(readFileSync(this.storagePath, 'utf8')) as { runs?: OrchestrationRun[] };
      if (Array.isArray(parsed.runs)) {
        for (const r of parsed.runs) {
          if (r && typeof r.runId === 'string') this.runs.set(r.runId, r);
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
    writeFileSync(tmp, JSON.stringify({ version: 1, runs: [...this.runs.values()].slice(-200) }, null, 2) + '\n', 'utf8');
    renameSync(tmp, this.storagePath);
  }

  private buildDefaultSteps(goal: string): OrchestrationStep[] {
    const lower = goal.toLowerCase();
    const needsBuilder = lower.includes('проект') || lower.includes('builder') || lower.includes('studio') || lower.includes('блок') || lower.includes('сущност');
    const steps: OrchestrationStep[] = [
      {
        stepId: 'dispatch',
        title: 'Маршрутизация и классификация задачи',
        instruction: `Определи тип задачи, риски и необходимые роли для цели: ${goal}`,
        agentId: 'dispatcher',
        role: 'dispatcher',
        dependsOn: [],
        acceptanceCriteria: ['Задача классифицирована', 'Указаны ключевые шаги'],
        status: 'pending',
        attempts: 0,
        maxAttempts: 2,
      },
      {
        stepId: 'research',
        title: 'Сбор контекста и ограничений',
        instruction: `Собери релевантные факты, архитектуру и ограничения по цели: ${goal}`,
        agentId: 'researcher',
        role: 'researcher',
        dependsOn: ['dispatch'],
        acceptanceCriteria: ['Собраны факты и ограничения'],
        status: 'pending',
        attempts: 0,
        maxAttempts: 2,
      },
      {
        stepId: 'architect',
        title: 'Проектирование решения',
        instruction: `Спроектируй решение с учётом контрактов и инвариантов платформы для цели: ${goal}`,
        agentId: needsBuilder ? 'builder-interface' : 'architect',
        role: needsBuilder ? 'builder_interface' : 'architect',
        dependsOn: ['research'],
        acceptanceCriteria: ['Определены границы, шаги и риски'],
        status: 'pending',
        attempts: 0,
        maxAttempts: 2,
      },
      {
        stepId: 'qa',
        title: 'Проверка критериев качества и приёмки',
        instruction: `Проверь полноту, безопасность и критерии приёмки решения для цели: ${goal}`,
        agentId: 'qa',
        role: 'qa',
        dependsOn: ['architect'],
        acceptanceCriteria: ['Риски и дефекты зафиксированы'],
        status: 'pending',
        attempts: 0,
        maxAttempts: 2,
      },
      {
        stepId: 'manager-final',
        title: 'Итоговое решение Manager',
        instruction: `Сформируй итоговое решение пользователю по результатам всех шагов для цели: ${goal}`,
        agentId: 'manager',
        role: 'manager',
        dependsOn: ['qa'],
        acceptanceCriteria: ['Итоговое решение принято владельцем задачи (Manager)'],
        status: 'pending',
        attempts: 0,
        maxAttempts: 2,
      },
    ];
    return steps;
  }

  private async plan(raw: unknown): Promise<OrchestrationRun> {
    this.ensureRunning();
    const input = (typeof raw === 'object' && raw !== null ? raw : {}) as Partial<OrchestrationPlanInput>;
    const goal = typeof input.goal === 'string' ? input.goal.trim() : '';
    if (!goal) throw new TypeError('orchestrator.plan requires non-empty goal');

    const managerAgentId = typeof input.managerAgentId === 'string' && input.managerAgentId.trim() ? input.managerAgentId.trim() : 'manager';
    const dispatcherAgentId = typeof input.dispatcherAgentId === 'string' && input.dispatcherAgentId.trim() ? input.dispatcherAgentId.trim() : 'dispatcher';

    // Hard invariant: Manager must be allowed to finalize; Dispatcher cannot be used as finalizer.
    const mgrRes = await this.ctx?.capabilities?.invoke<unknown, AgentRecord | null>('agents.get@1', { agentId: managerAgentId });
    if (mgrRes?.ok && mgrRes.value && (!mgrRes.value.capabilities.canFinalizeUserTask || mgrRes.value.role === 'dispatcher')) {
      throw new Error(`Агент "${managerAgentId}" не имеет права финализировать задачу пользователя (требуется роль Manager).`);
    }

    const steps: OrchestrationStep[] = Array.isArray(input.customSteps) && input.customSteps.length > 0
      ? input.customSteps.map((s, i) => ({
          stepId: s.stepId?.trim() || `step-${i + 1}`,
          title: s.title,
          instruction: s.instruction,
          agentId: s.agentId,
          role: s.agentId,
          dependsOn: Array.isArray(s.dependsOn) ? s.dependsOn : [],
          acceptanceCriteria: Array.isArray(s.acceptanceCriteria) ? s.acceptanceCriteria : ['Шаг выполнен'],
          status: 'pending',
          attempts: 0,
          maxAttempts: 2,
        }))
      : this.buildDefaultSteps(goal);

    const now = new Date().toISOString();
    const run: OrchestrationRun = {
      runId: `run_${randomUUID().slice(0, 12)}`,
      goal,
      managerAgentId,
      dispatcherAgentId,
      ...(typeof input.projectId === 'string' && input.projectId.trim() ? { projectId: input.projectId.trim() } : {}),
      ...(typeof input.sessionId === 'string' && input.sessionId.trim() ? { sessionId: input.sessionId.trim() } : {}),
      mode: input.mode ?? 'plan',
      maxConcurrency: typeof input.maxConcurrency === 'number' && Number.isInteger(input.maxConcurrency) ? Math.max(1, Math.min(4, input.maxConcurrency)) : 2,
      status: 'planned',
      steps,
      createdAt: now,
      updatedAt: now,
    };

    // Create backing Task operations
    for (const step of run.steps) {
      const taskRes = await this.ctx?.capabilities?.invoke<unknown, TaskOperationRecord>('tasks.create@1', {
        title: `[${run.runId}] ${step.title}`,
        description: step.instruction,
        assigneeAgentId: step.agentId,
        ...(run.projectId !== undefined ? { projectId: run.projectId } : {}),
        ...(run.sessionId !== undefined ? { sessionId: run.sessionId } : {}),
        acceptanceCriteria: step.acceptanceCriteria,
        metadata: { runId: run.runId, stepId: step.stepId },
      });
      if (taskRes?.ok) step.operationId = taskRes.value.operationId;
    }

    this.runs.set(run.runId, run);
    this.persist();
    void this.ctx?.events?.publish({
      eventId: randomUUID(),
      eventName: 'orchestrator.planned',
      contractVersion: '1.0.0',
      timestamp: now,
      sourceModuleId: this.ctx.moduleId,
      payload: { runId: run.runId, stepsCount: run.steps.length, managerAgentId },
    }).catch(() => undefined);
    return structuredClone(run);
  }

  private async run(raw: unknown): Promise<OrchestrationRun> {
    this.ensureRunning();
    const rec = (typeof raw === 'object' && raw !== null ? raw : {}) as Record<string, unknown>;
    let run: OrchestrationRun;
    if (typeof rec.runId === 'string' && this.runs.has(rec.runId.trim())) {
      run = this.runs.get(rec.runId.trim())!;
    } else {
      run = await this.plan(raw);
      run = this.runs.get(run.runId)!;
    }

    this.cancelledRuns.delete(run.runId);
    run.status = 'running';
    run.updatedAt = new Date().toISOString();
    this.persist();

    const stepOutputs = new Map<string, string>();
    const executeStep = async (step: OrchestrationStep): Promise<void> => {
      if (this.cancelledRuns.has(run.runId)) {
        step.status = 'cancelled';
        return;
      }
      step.status = 'running';
      step.startedAt = new Date().toISOString();
      step.attempts += 1;
      if (step.operationId) {
        await this.ctx?.capabilities?.invoke('tasks.update@1', { operationId: step.operationId, status: 'running', progress: 20 });
      }
      const prevResults = step.dependsOn
        .filter(id => stepOutputs.has(id))
        .map(id => ({ label: id, content: stepOutputs.get(id)! }));
      const execRes = await this.ctx?.capabilities?.invoke<unknown, AgentExecuteResult>('agents.execute@1', {
        agentId: step.agentId,
        message: step.instruction,
        mode: run.mode,
        ...(run.projectId !== undefined ? { projectId: run.projectId } : {}),
        ...(run.sessionId !== undefined ? { sessionId: run.sessionId } : {}),
        ...(step.operationId !== undefined ? { taskId: step.operationId } : {}),
        previousResults: prevResults,
        correlationId: run.runId,
      }, { timeoutMs: 45000 });

      step.finishedAt = new Date().toISOString();
      if (execRes?.ok && execRes.value.ok) {
        step.status = 'completed';
        step.output = execRes.value.reply;
        stepOutputs.set(step.stepId, execRes.value.reply);
        if (step.operationId) {
          await this.ctx?.capabilities?.invoke('tasks.update@1', { operationId: step.operationId, status: 'completed', progress: 100, result: { preview: execRes.value.reply.slice(0, 400) } });
        }
      } else {
        const errMsg = execRes?.ok ? (execRes.value.error ?? 'Agent execution returned error') : (execRes?.error.message ?? 'agents.execute unavailable');
        step.status = 'failed';
        step.error = errMsg;
        if (step.operationId) {
          await this.ctx?.capabilities?.invoke('tasks.update@1', { operationId: step.operationId, status: 'failed', error: errMsg });
        }
      }
    };

    // Execute DAG rounds respecting dependencies & maxConcurrency
    while (true) {
      if (this.cancelledRuns.has(run.runId)) {
        for (const s of run.steps) if (s.status === 'pending') s.status = 'cancelled';
        run.status = 'cancelled';
        break;
      }
      const pending = run.steps.filter(s => s.status === 'pending');
      if (pending.length === 0) break;
      const ready = pending.filter(s => s.dependsOn.every(depId => run.steps.find(x => x.stepId === depId)?.status === 'completed'));
      const blockedByFail = pending.filter(s => s.dependsOn.some(depId => {
        const st = run.steps.find(x => x.stepId === depId)?.status;
        return st === 'failed' || st === 'cancelled' || st === 'skipped';
      }));
      for (const b of blockedByFail) b.status = 'skipped';
      if (ready.length === 0) break;

      const batch = ready.slice(0, run.maxConcurrency);
      await Promise.all(batch.map(s => executeStep(s)));
      run.updatedAt = new Date().toISOString();
      this.persist();
    }

    const now = new Date().toISOString();
    run.finishedAt = now;
    run.updatedAt = now;
    if (run.status !== 'cancelled') {
      const anyFailed = run.steps.some(s => s.status === 'failed');
      const finalStep = run.steps.find(s => s.agentId === run.managerAgentId && s.status === 'completed')
        ?? [...run.steps].reverse().find(s => s.status === 'completed');
      run.status = anyFailed ? 'failed' : 'completed';
      if (finalStep?.output) {
        run.finalDecision = finalStep.output;
        run.finalizedByAgentId = run.managerAgentId;
      }
    }
    this.persist();

    void this.ctx?.capabilities?.invoke('journal.record@1', {
      timestamp: now,
      moduleId: 'orchestrator',
      action: `orchestrator.${run.status}`,
      severity: run.status === 'failed' ? 'error' : 'info',
      correlationId: run.runId,
      payload: { runId: run.runId, goal: run.goal, status: run.status, steps: run.steps.length, finalizedBy: run.finalizedByAgentId },
    }, { timeoutMs: 2000 }).catch(() => undefined);

    void this.ctx?.events?.publish({
      eventId: randomUUID(),
      eventName: run.status === 'cancelled' ? 'orchestrator.cancelled' : 'orchestrator.completed',
      contractVersion: '1.0.0',
      timestamp: now,
      sourceModuleId: this.ctx.moduleId,
      payload: { runId: run.runId, status: run.status, finalizedByAgentId: run.finalizedByAgentId },
    }).catch(() => undefined);

    return structuredClone(run);
  }

  private async cancel(raw: unknown): Promise<OrchestrationRun> {
    this.ensureRunning();
    const runId = typeof raw === 'string' ? raw.trim() : typeof (raw as { runId?: unknown })?.runId === 'string' ? String((raw as { runId: string }).runId).trim() : '';
    const run = this.runs.get(runId);
    if (!run) throw new Error(`Orchestration run not found: ${runId}`);
    this.cancelledRuns.add(runId);
    run.status = 'cancelled';
    const now = new Date().toISOString();
    run.finishedAt = now;
    run.updatedAt = now;
    for (const step of run.steps) {
      if (step.status === 'pending' || step.status === 'running') {
        step.status = 'cancelled';
        if (step.operationId) {
          await this.ctx?.capabilities?.invoke('tasks.cancel@1', { operationId: step.operationId });
        }
      }
    }
    this.persist();
    return structuredClone(run);
  }

  private status(raw: unknown): OrchestrationRun | null {
    this.ensureRunning();
    const runId = typeof raw === 'string' ? raw.trim() : typeof (raw as { runId?: unknown })?.runId === 'string' ? String((raw as { runId: string }).runId).trim() : '';
    const run = this.runs.get(runId);
    return run ? structuredClone(run) : null;
  }
}

export function createOrchestratorAdapter(storagePath?: string): OrchestratorModule {
  return new OrchestratorModule(storagePath);
}
