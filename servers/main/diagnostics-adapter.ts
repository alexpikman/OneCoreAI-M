import type { LifecycleAdapter, LifecycleContext } from '../../core/lifecycle/dependency-plan.js';
import { createJournalAdapter } from '../../modules/journal/index.js';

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

export function createSystemAdapters(): Record<string, LifecycleAdapter> {
  return {
    'system.diagnostics': createDiagnosticsAdapter(),
    journal: createJournalAdapter(),
  };
}
