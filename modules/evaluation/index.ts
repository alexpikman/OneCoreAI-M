import { randomUUID } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import type { EvaluationReport, EvaluationSummary, ExecutionTraceRecord } from '../../contracts/evaluation@1.js';
import type { HealthStatus, LifecycleAdapter, LifecycleContext, LifecycleResult } from '../../core/lifecycle/dependency-plan.js';

interface EvaluationState {
  traces: ExecutionTraceRecord[];
  reports: EvaluationReport[];
}

export class EvaluationModule implements LifecycleAdapter {
  private ctx: LifecycleContext | undefined;
  private storagePath: string | undefined;
  private started = false;
  private state: EvaluationState = { traces: [], reports: [] };

  constructor(private readonly overrideStoragePath?: string) {}

  init(ctx: LifecycleContext): LifecycleResult {
    this.ctx = ctx;
    this.storagePath = this.overrideStoragePath ?? (typeof ctx.config?.storagePath === 'string' ? ctx.config.storagePath : undefined);
    this.load();
    const caps = ctx.capabilities;
    if (caps !== undefined) {
      caps.registerHandler('evaluation.record-trace@1', ctx.moduleId, (payload) => this.recordTrace(payload));
      caps.registerHandler('evaluation.run@1', ctx.moduleId, (payload) => this.runEvaluation(payload));
      caps.registerHandler('evaluation.list@1', ctx.moduleId, (payload) => this.listTraces(payload));
      caps.registerHandler('evaluation.summary@1', ctx.moduleId, () => this.summary());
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
    this.ctx?.capabilities?.markModuleUnavailable(this.ctx.moduleId, 'evaluation stopped');
    return { ok: true };
  }

  health(): HealthStatus {
    return { state: this.started ? 'healthy' : 'unavailable', checkedAt: new Date().toISOString(), detail: `traces=${this.state.traces.length}` };
  }

  private ensureRunning(): void {
    if (!this.started) throw new Error('Evaluation module is stopped');
  }

  private load(): void {
    if (this.storagePath === undefined || !existsSync(this.storagePath)) return;
    try {
      const parsed = JSON.parse(readFileSync(this.storagePath, 'utf8')) as Partial<EvaluationState>;
      if (Array.isArray(parsed.traces)) this.state.traces = parsed.traces.slice(-2000);
      if (Array.isArray(parsed.reports)) this.state.reports = parsed.reports.slice(-200);
    } catch {
      // Keep empty state.
    }
  }

  private persist(): void {
    if (this.storagePath === undefined) return;
    mkdirSync(dirname(this.storagePath), { recursive: true });
    const tmp = `${this.storagePath}.${process.pid}.${randomUUID()}.tmp`;
    writeFileSync(tmp, JSON.stringify(this.state, null, 2) + '\n', 'utf8');
    renameSync(tmp, this.storagePath);
  }

  private recordTrace(raw: unknown): ExecutionTraceRecord {
    this.ensureRunning();
    const rec = (typeof raw === 'object' && raw !== null ? raw : {}) as Partial<ExecutionTraceRecord>;
    const trace: ExecutionTraceRecord = {
      traceId: typeof rec.traceId === 'string' && rec.traceId.trim() ? rec.traceId.trim() : `tr_${randomUUID().slice(0, 12)}`,
      timestamp: typeof rec.timestamp === 'string' ? rec.timestamp : new Date().toISOString(),
      agentId: typeof rec.agentId === 'string' && rec.agentId.trim() ? rec.agentId.trim() : 'unknown',
      role: typeof rec.role === 'string' && rec.role.trim() ? rec.role.trim() : 'custom',
      latencyMs: typeof rec.latencyMs === 'number' && Number.isFinite(rec.latencyMs) ? Math.max(0, Math.round(rec.latencyMs)) : 0,
      inputTokens: typeof rec.inputTokens === 'number' && Number.isFinite(rec.inputTokens) ? Math.max(0, Math.round(rec.inputTokens)) : 0,
      outputTokens: typeof rec.outputTokens === 'number' && Number.isFinite(rec.outputTokens) ? Math.max(0, Math.round(rec.outputTokens)) : 0,
      toolCallsCount: typeof rec.toolCallsCount === 'number' && Number.isFinite(rec.toolCallsCount) ? Math.max(0, Math.round(rec.toolCallsCount)) : 0,
      blockedCallsCount: typeof rec.blockedCallsCount === 'number' && Number.isFinite(rec.blockedCallsCount) ? Math.max(0, Math.round(rec.blockedCallsCount)) : 0,
      ok: rec.ok !== false,
      ...(typeof rec.provider === 'string' ? { provider: rec.provider } : {}),
      ...(typeof rec.model === 'string' ? { model: rec.model } : {}),
      ...(typeof rec.operationId === 'string' ? { operationId: rec.operationId } : {}),
      ...(typeof rec.runId === 'string' ? { runId: rec.runId } : {}),
      ...(typeof rec.parentTraceId === 'string' ? { parentTraceId: rec.parentTraceId } : {}),
      ...(typeof rec.error === 'string' ? { error: rec.error.slice(0, 500) } : {}),
      ...(typeof rec.contextHash === 'string' ? { contextHash: rec.contextHash } : {}),
    };
    this.state.traces.push(trace);
    if (this.state.traces.length > 2000) this.state.traces.splice(0, this.state.traces.length - 2000);
    this.persist();
    return structuredClone(trace);
  }

  private runEvaluation(raw: unknown): EvaluationReport {
    this.ensureRunning();
    const rec = (typeof raw === 'object' && raw !== null ? raw : {}) as Record<string, unknown>;
    const subject = typeof rec.subject === 'string' && rec.subject.trim() ? rec.subject.trim() : 'platform-agents';
    const agentFilter = typeof rec.agentId === 'string' && rec.agentId.trim() ? rec.agentId.trim() : undefined;
    const pool = (agentFilter ? this.state.traces.filter(t => t.agentId === agentFilter) : this.state.traces).slice(-50);
    const total = pool.length;
    const okCount = pool.filter(t => t.ok).length;
    const blockedCount = pool.reduce((s, t) => s + t.blockedCallsCount, 0);
    const avgLatency = total > 0 ? Math.round(pool.reduce((s, t) => s + t.latencyMs, 0) / total) : 0;

    const reliability = total > 0 ? Math.round((okCount / total) * 100) : 100;
    const policyCompliance = total > 0 ? Math.max(0, 100 - Math.min(60, blockedCount * 15)) : 100;
    const efficiency = avgLatency <= 3000 ? 95 : avgLatency <= 10000 ? 75 : 55;
    const completeness = total > 0 ? Math.min(100, Math.round(70 + (okCount / total) * 30)) : 80;
    const overall = Math.round((reliability * 0.35) + (policyCompliance * 0.25) + (efficiency * 0.2) + (completeness * 0.2));

    const findings: string[] = [];
    const recommendations: string[] = [];
    if (total === 0) findings.push('Недостаточно трассировок для глубокой оценки — выполните запуск агента или оркестратора.');
    if (reliability < 90) {
      findings.push(`Надёжность ниже порога: ${reliability}% успешных запусков.`);
      recommendations.push('Проверьте доступность провайдера моделей и настройте fallback-маршруты в Model Router.');
    }
    if (blockedCount > 0) {
      findings.push(`Заблокировано обращений к инструментам: ${blockedCount}.`);
      recommendations.push('Сверьте allowlist агентов и политику режимов CHAT/PLAN/ACT.');
    }
    if (avgLatency > 8000) {
      findings.push(`Высокая средняя задержка: ${avgLatency} мс.`);
      recommendations.push('Переключите вспомогательные задачи (Dispatcher/Summarization) на профиль lightweight.');
    }
    if (recommendations.length === 0) recommendations.push('Метрики в норме. Продолжайте мониторинг новых сценариев.');

    const report: EvaluationReport = {
      reportId: `eval_${randomUUID().slice(0, 10)}`,
      createdAt: new Date().toISOString(),
      subject,
      traceIds: pool.map(t => t.traceId),
      scores: { completeness, policyCompliance, reliability, efficiency, overall },
      passed: overall >= 70,
      findings,
      recommendations,
    };
    this.state.reports.push(report);
    if (this.state.reports.length > 200) this.state.reports.shift();
    this.persist();
    void this.ctx?.events?.publish({
      eventId: randomUUID(),
      eventName: 'evaluation.completed',
      contractVersion: '1.0.0',
      timestamp: report.createdAt,
      sourceModuleId: this.ctx.moduleId,
      payload: { reportId: report.reportId, overall, passed: report.passed },
    }).catch(() => undefined);
    return structuredClone(report);
  }

  private listTraces(raw: unknown): ExecutionTraceRecord[] {
    this.ensureRunning();
    const rec = (typeof raw === 'object' && raw !== null ? raw : {}) as Record<string, unknown>;
    const limit = typeof rec.limit === 'number' && Number.isInteger(rec.limit) ? Math.min(300, Math.max(1, rec.limit)) : 100;
    return this.state.traces.slice(-limit).reverse().map(t => structuredClone(t));
  }

  private summary(): EvaluationSummary {
    this.ensureRunning();
    const traces = this.state.traces;
    const total = traces.length;
    const okCount = traces.filter(t => t.ok).length;
    const errCounts = new Map<string, number>();
    const agentAgg = new Map<string, { runs: number; errors: number; latencySum: number }>();

    for (const t of traces) {
      const a = agentAgg.get(t.agentId) ?? { runs: 0, errors: 0, latencySum: 0 };
      a.runs += 1;
      if (!t.ok) a.errors += 1;
      a.latencySum += t.latencyMs;
      agentAgg.set(t.agentId, a);
      if (t.error) {
        const key = t.error.slice(0, 100);
        errCounts.set(key, (errCounts.get(key) ?? 0) + 1);
      }
    }

    const recurringErrors = [...errCounts.entries()]
      .sort((a, b) => b[1] - a[1])
      .slice(0, 10)
      .map(([error, count]) => ({ error, count }));

    const recommendations: string[] = [];
    if (recurringErrors.length > 0) recommendations.push(`Повторяющаяся ошибка: «${recurringErrors[0]!.error}» (${recurringErrors[0]!.count} раз).`);
    const blocked = traces.reduce((s, t) => s + t.blockedCallsCount, 0);
    if (blocked > 0) recommendations.push('Обнаружены блокировки политик безопасности — проверьте Approval Tickets и режимы агентов.');
    if (recommendations.length === 0) recommendations.push('Критических повторяющихся ошибок не выявлено.');

    return {
      totalTraces: total,
      successRate: total > 0 ? Math.round((okCount / total) * 100) : 100,
      avgLatencyMs: total > 0 ? Math.round(traces.reduce((s, t) => s + t.latencyMs, 0) / total) : 0,
      totalInputTokens: traces.reduce((s, t) => s + t.inputTokens, 0),
      totalOutputTokens: traces.reduce((s, t) => s + t.outputTokens, 0),
      blockedCalls: blocked,
      recurringErrors,
      activeAgents: [...agentAgg.entries()].map(([agentId, d]) => ({
        agentId,
        runs: d.runs,
        errors: d.errors,
        avgLatencyMs: d.runs > 0 ? Math.round(d.latencySum / d.runs) : 0,
      })),
      recommendations,
      recentReports: this.state.reports.slice(-5).reverse().map(r => structuredClone(r)),
    };
  }
}

export function createEvaluationAdapter(storagePath?: string): EvaluationModule {
  return new EvaluationModule(storagePath);
}
