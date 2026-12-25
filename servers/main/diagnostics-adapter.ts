import type { LifecycleAdapter, LifecycleContext } from '../../core/lifecycle/dependency-plan.js';
import { createAgentsAdapter } from '../../modules/agents/index.js';
import { createContextBuilderAdapter } from '../../modules/context/index.js';
import { createEvaluationAdapter } from '../../modules/evaluation/index.js';
import { createIntegrationsAdapter } from '../../modules/integrations/index.js';
import { createInteractionAdapter } from '../../modules/interaction/index.js';
import { createJournalAdapter } from '../../modules/journal/index.js';
import { createKnowledgeAdapter } from '../../modules/knowledge/index.js';
import { createLocalRuntimeAdapter } from '../../modules/local-runtime/index.js';
import { createMemoryAdapter } from '../../modules/memory/index.js';
import { createModelsAdapter } from '../../modules/models/index.js';
import { createOrchestratorAdapter } from '../../modules/orchestrator/index.js';
import { createPermissionsAdapter } from '../../modules/permissions/index.js';
import { createSchedulerAdapter } from '../../modules/scheduler/index.js';
import { createSkillsAdapter } from '../../modules/skills/index.js';
import { createTasksAdapter, type TasksModule } from '../../modules/tasks/index.js';
import { createToolsAdapter, type ToolsModule } from '../../modules/tools/index.js';

export function createDiagnosticsAdapter(): LifecycleAdapter {
  let ctx: LifecycleContext | undefined;
  return {
    init(context) {
      ctx = context;
      context.capabilities?.registerHandler('system.diagnostics@1', context.moduleId, () => ({
        service: 'main',
        module: context.moduleId,
        status: 'online',
      }));
      return { ok: true };
    },
    start() {
      ctx?.state?.set('startedAt', new Date().toISOString());
      return { ok: true };
    },
    stop() {
      return { ok: true };
    },
    health() {
      return { state: 'healthy', checkedAt: new Date().toISOString() };
    },
  };
}

export interface EcosystemAdaptersBundle {
  adapters: Record<string, LifecycleAdapter>;
  toolsModule: ToolsModule;
  tasksModule: TasksModule;
}

export function createEcosystemAdapters(): EcosystemAdaptersBundle {
  const toolsModule = createToolsAdapter();
  const tasksModule = createTasksAdapter();
  return {
    toolsModule,
    tasksModule,
    adapters: {
      'system.diagnostics': createDiagnosticsAdapter(),
      journal: createJournalAdapter(),
      permissions: createPermissionsAdapter(),
      models: createModelsAdapter(),
      'local-runtime': createLocalRuntimeAdapter(),
      memory: createMemoryAdapter(),
      knowledge: createKnowledgeAdapter(),
      skills: createSkillsAdapter(),
      integrations: createIntegrationsAdapter(),
      interaction: createInteractionAdapter(),
      tools: toolsModule,
      context: createContextBuilderAdapter(),
      agents: createAgentsAdapter(),
      tasks: tasksModule,
      evaluation: createEvaluationAdapter(),
      orchestrator: createOrchestratorAdapter(),
      scheduler: createSchedulerAdapter(),
    },
  };
}

export function createSystemAdapters(): Record<string, LifecycleAdapter> {
  return createEcosystemAdapters().adapters;
}
