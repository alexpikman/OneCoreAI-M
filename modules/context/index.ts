import { createHash, randomUUID } from 'node:crypto';
import type { ContextBuildOutput, ContextBuildRequest, ContextConflict, ContextLayerSummary } from '../../contracts/context@1.js';
import type { KnowledgeDocument } from '../../contracts/knowledge@1.js';
import type { MemoryEntry } from '../../contracts/memory@1.js';
import type { ModelMessage } from '../../contracts/models@1.js';
import type { SkillRecord } from '../../contracts/skills@1.js';
import type { ToolDefinition } from '../../contracts/tools@1.js';
import type { HealthStatus, LifecycleAdapter, LifecycleContext, LifecycleResult } from '../../core/lifecycle/dependency-plan.js';

function approxTokens(text: string): number {
  return Math.max(1, Math.ceil(text.length / 4));
}

function fingerprint(text: string): string {
  return createHash('sha256').update(text.trim().toLowerCase().replace(/\s+/g, ' ')).digest('hex').slice(0, 16);
}

export class ContextBuilderModule implements LifecycleAdapter {
  private ctx: LifecycleContext | undefined;
  private started = false;

  init(ctx: LifecycleContext): LifecycleResult {
    this.ctx = ctx;
    ctx.capabilities?.registerHandler('context.build@1', ctx.moduleId, async (payload) => this.build(payload));
    return { ok: true };
  }

  start(): LifecycleResult {
    this.started = true;
    this.ctx?.capabilities?.markModuleActive(this.ctx.moduleId);
    return { ok: true };
  }

  stop(): LifecycleResult {
    this.started = false;
    this.ctx?.capabilities?.markModuleUnavailable(this.ctx.moduleId, 'context stopped');
    return { ok: true };
  }

  health(): HealthStatus {
    return {
      state: this.started ? 'healthy' : 'unavailable',
      checkedAt: new Date().toISOString(),
      detail: 'unified server-side builder',
    };
  }

  private async build(raw: unknown): Promise<ContextBuildOutput> {
    if (!this.started) throw new Error('Context Builder module is stopped');
    const req = (typeof raw === 'object' && raw !== null ? raw : {}) as Partial<ContextBuildRequest>;
    const agentId = typeof req.agentId === 'string' && req.agentId.trim() ? req.agentId.trim() : 'default';
    const role = typeof req.role === 'string' && req.role.trim() ? req.role.trim() : 'custom';
    const userMessage = typeof req.userMessage === 'string' ? req.userMessage.trim() : '';
    const mode = req.mode ?? 'chat';
    const tokenBudget = typeof req.tokenBudget === 'number' && Number.isFinite(req.tokenBudget)
      ? Math.max(512, Math.min(32000, Math.round(req.tokenBudget)))
      : 6000;

    const layers: ContextLayerSummary[] = [];
    const conflicts: ContextConflict[] = [];
    const seenFingerprints = new Set<string>();
    let deduplicatedCount = 0;
    let remainingTokens = tokenBudget;
    const sections: string[] = [];

    const addSection = (layer: string, text: string): boolean => {
      const fp = fingerprint(text);
      if (seenFingerprints.has(fp)) {
        deduplicatedCount += 1;
        return false;
      }
      const tokens = approxTokens(text);
      if (tokens > remainingTokens) return false;
      seenFingerprints.add(fp);
      sections.push(text);
      remainingTokens -= tokens;
      return true;
    };

    // Layer 1: Identity & System Prompt
    const identityLines = [
      `[Агент] ${req.agentName ?? agentId} (id=${agentId}, role=${role})`,
      `[Режим] ${mode.toUpperCase()}${req.projectId ? ` | проект=${req.projectId}` : ''}${req.sessionId ? ` | сессия=${req.sessionId}` : ''}`,
      ...(req.systemPrompt?.trim() ? [req.systemPrompt.trim()] : []),
    ];
    const identityText = identityLines.join('\n');
    addSection('identity', identityText);
    layers.push({ layer: 'identity', itemsIncluded: 1, itemsDropped: 0, estimatedTokens: approxTokens(identityText) });

    // Layer 2: Allowed tools
    let allowedTools: string[] = [];
    if (this.ctx?.capabilities !== undefined) {
      const toolRes = await this.ctx.capabilities.invoke<unknown, ToolDefinition[]>('tools.discover@1', {
        ...(Array.isArray(req.allowedToolNames) && req.allowedToolNames.length > 0 ? { allowedNames: req.allowedToolNames } : {}),
      }, { timeoutMs: 2500 });
      if (toolRes.ok && Array.isArray(toolRes.value)) {
        allowedTools = toolRes.value.map(t => t.name);
        if (toolRes.value.length > 0) {
          const toolText = `[Доступные инструменты]\n${toolRes.value.map(t => `- ${t.name} (${t.riskLevel}, mode=${t.requiredMode}): ${t.description}`).join('\n')}`;
          const kept = addSection('tools', toolText);
          layers.push({ layer: 'tools', itemsIncluded: kept ? toolRes.value.length : 0, itemsDropped: kept ? 0 : toolRes.value.length, estimatedTokens: kept ? approxTokens(toolText) : 0 });
        }
      }
    }

    // Layer 3: Active skills (advisory only — never grant permissions)
    let activeSkills: string[] = [];
    if (req.includeSkills !== false && this.ctx?.capabilities !== undefined) {
      const skillRes = await this.ctx.capabilities.invoke<unknown, SkillRecord[]>('skills.resolve@1', { agentId, role }, { timeoutMs: 2500 });
      if (skillRes.ok && Array.isArray(skillRes.value) && skillRes.value.length > 0) {
        let included = 0;
        let dropped = 0;
        let usedTokens = 0;
        for (const s of skillRes.value) {
          const text = `[Навык: ${s.name} v${s.version} | trust=${s.trust}]\n${s.instructions.slice(0, 1200)}`;
          if (addSection('skills', text)) {
            activeSkills.push(s.skillId);
            included += 1;
            usedTokens += approxTokens(text);
          } else {
            dropped += 1;
          }
        }
        layers.push({ layer: 'skills', itemsIncluded: included, itemsDropped: dropped, estimatedTokens: usedTokens });
      }
    }

    // Layer 4: Approved Knowledge (strictly separated from Memory)
    let knowledgeCount = 0;
    if (req.includeKnowledge !== false && this.ctx?.capabilities !== undefined) {
      const knowRes = await this.ctx.capabilities.invoke<unknown, KnowledgeDocument[]>('knowledge.search@1', {
        query: userMessage,
        status: 'approved',
        role,
        ...(req.projectId !== undefined ? { projectId: req.projectId } : {}),
        limit: 6,
      }, { timeoutMs: 2500 });
      if (knowRes.ok && Array.isArray(knowRes.value) && knowRes.value.length > 0) {
        let included = 0;
        let dropped = 0;
        let usedTokens = 0;
        for (const doc of knowRes.value) {
          const text = `[База знаний: ${doc.title} v${doc.version} | ${doc.category}]\n${doc.content.slice(0, 1000)}`;
          if (addSection('knowledge', text)) {
            knowledgeCount += 1;
            included += 1;
            usedTokens += approxTokens(text);
          } else {
            dropped += 1;
          }
        }
        layers.push({ layer: 'knowledge', itemsIncluded: included, itemsDropped: dropped, estimatedTokens: usedTokens });
      }
    }

    // Layer 5: Scoped Memory (strict project isolation + conflict detection by key)
    let memoryCount = 0;
    if (req.includeMemory !== false && this.ctx?.capabilities !== undefined) {
      const memRes = await this.ctx.capabilities.invoke<unknown, MemoryEntry[]>('memory.search@1', {
        query: userMessage,
        agentId,
        role,
        ...(req.projectId !== undefined ? { projectId: req.projectId } : {}),
        ...(req.sessionId !== undefined ? { sessionId: req.sessionId } : {}),
        ...(req.taskId !== undefined ? { taskId: req.taskId } : {}),
        limit: 12,
      }, { timeoutMs: 2500 });
      if (memRes.ok && Array.isArray(memRes.value) && memRes.value.length > 0) {
        const byKey = new Map<string, MemoryEntry[]>();
        for (const entry of memRes.value) {
          // Strict project isolation: never inject memory from another project.
          if (entry.scope === 'project' && entry.projectId !== undefined && req.projectId !== undefined && entry.projectId !== req.projectId) {
            continue;
          }
          const group = byKey.get(entry.key) ?? [];
          group.push(entry);
          byKey.set(entry.key, group);
        }
        let included = 0;
        let dropped = 0;
        let usedTokens = 0;
        for (const [key, entries] of byKey.entries()) {
          if (entries.length > 1) {
            const uniqueVals = new Set(entries.map(e => e.content.trim()));
            if (uniqueVals.size > 1) {
              conflicts.push({
                key,
                sources: entries.map(e => `${e.scope}:${e.source}`),
                resolution: 'Использована самая свежая запись более узкого scope.',
              });
            }
          }
          const chosen = entries.slice().sort((a, b) => Date.parse(b.updatedAt) - Date.parse(a.updatedAt))[0]!;
          const text = `[Память | ${chosen.scope} | ${chosen.key}] ${chosen.content.slice(0, 600)}`;
          if (addSection('memory', text)) {
            memoryCount += 1;
            included += 1;
            usedTokens += approxTokens(text);
          } else {
            dropped += 1;
          }
        }
        layers.push({ layer: 'memory', itemsIncluded: included, itemsDropped: dropped, estimatedTokens: usedTokens });
      }
    }

    // Layer 6: Previous step results (for subagents/orchestrator)
    if (Array.isArray(req.previousResults) && req.previousResults.length > 0) {
      let included = 0;
      let dropped = 0;
      let usedTokens = 0;
      for (const prev of req.previousResults) {
        const text = `[Результат шага: ${prev.label}]\n${prev.content.slice(0, 1200)}`;
        if (addSection('previous_results', text)) {
          included += 1;
          usedTokens += approxTokens(text);
        } else {
          dropped += 1;
        }
      }
      layers.push({ layer: 'previous_results', itemsIncluded: included, itemsDropped: dropped, estimatedTokens: usedTokens });
    }

    // Layer 7: History + Current user message
    const rawHistory = Array.isArray(req.history) ? req.history : [];
    const messages: ModelMessage[] = [];
    let histDropped = 0;
    let histTokens = 0;
    const msgReserve = Math.min(remainingTokens, Math.max(256, approxTokens(userMessage) + 64));
    let histBudget = Math.max(0, remainingTokens - msgReserve);

    for (let i = rawHistory.length - 1; i >= 0; i -= 1) {
      const m = rawHistory[i]!;
      if (m.role !== 'user' && m.role !== 'assistant') continue;
      const t = approxTokens(m.content);
      if (t > histBudget) {
        histDropped += 1;
        continue;
      }
      messages.unshift({ role: m.role, content: m.content });
      histBudget -= t;
      histTokens += t;
    }
    if (userMessage && (messages.length === 0 || messages[messages.length - 1]?.content !== userMessage)) {
      messages.push({ role: 'user', content: userMessage });
    }
    layers.push({ layer: 'history', itemsIncluded: messages.length, itemsDropped: histDropped, estimatedTokens: histTokens + approxTokens(userMessage) });

    const systemPrompt = sections.join('\n\n');
    const estimatedTokens = approxTokens(systemPrompt) + messages.reduce((sum, m) => sum + approxTokens(m.content), 0);
    const contextHash = createHash('sha256').update(JSON.stringify({ agentId, role, mode, systemPrompt, messages })).digest('hex').slice(0, 16);

    void this.ctx?.events?.publish({
      eventId: randomUUID(),
      eventName: 'context.built',
      contractVersion: '1.0.0',
      timestamp: new Date().toISOString(),
      sourceModuleId: this.ctx.moduleId,
      payload: { contextHash, agentId, role, estimatedTokens, deduplicatedCount, conflictsCount: conflicts.length },
    }).catch(() => undefined);

    return {
      contextHash,
      systemPrompt,
      messages,
      allowedTools,
      activeSkills,
      memoryCount,
      knowledgeCount,
      estimatedTokens,
      tokenBudget,
      deduplicatedCount,
      conflicts,
      layers,
      builtAt: new Date().toISOString(),
    };
  }
}

export function createContextBuilderAdapter(): ContextBuilderModule {
  return new ContextBuilderModule();
}
