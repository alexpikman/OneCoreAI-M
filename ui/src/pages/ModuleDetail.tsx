import { useEffect, useState, type ReactNode } from 'react';
import { ArrowLeft } from 'lucide-react';
import type { CapabilityEntry } from '../api/capabilities';
import type { DiagnosticFeedEntry, ModuleHealthEntry, RegisteredModule } from '../api/diagnostics';
import type { PlatformEventEnvelope } from '../api/events';
import {
  deleteModule,
  fetchModuleDetail,
  inferModuleDirection,
  reloadModule,
  startModule,
  stopModule,
  type ModuleDetailRecord,
} from '../api/modules';
import { ModuleActions } from '../components/ModuleActions';
import { ModuleCapabilities } from '../components/ModuleCapabilities';
import { ModuleLogs } from '../components/ModuleLogs';
import { ModuleSettings } from '../components/ModuleSettings';
import { StateBadge } from '../components/StateBadge';
import { formatMs, mapModuleStatusToCanonical } from '../utils/format';

interface ModuleDetailProps {
  moduleId: string;
  fallbackModule?: RegisteredModule;
  capabilities: CapabilityEntry[];
  healthEntry?: ModuleHealthEntry;
  diagnosticEntries: DiagnosticFeedEntry[];
  liveEvents: PlatformEventEnvelope[];
  onBack: () => void;
  onInvokeCapability: (address: string) => void;
  onRefresh: () => void;
}

export function ModuleDetail({
  moduleId,
  fallbackModule,
  capabilities,
  healthEntry,
  diagnosticEntries,
  liveEvents,
  onBack,
  onInvokeCapability,
  onRefresh,
}: ModuleDetailProps): ReactNode {
  const [detail, setDetail] = useState<ModuleDetailRecord | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    void fetchModuleDetail(moduleId).then((res) => {
      if (active && res) setDetail(res);
    });
    return () => {
      active = false;
    };
  }, [moduleId, fallbackModule?.status, fallbackModule?.updatedAt]);

  const module = detail ?? fallbackModule;
  if (!module) {
    return (
      <div className="space-y-4">
        <button
          type="button"
          onClick={onBack}
          className="inline-flex items-center gap-1.5 text-xs font-medium text-[var(--accent)] hover:text-[var(--accent-hover)] cursor-pointer"
        >
          <ArrowLeft className="h-3.5 w-3.5" />
          Назад к модулям
        </button>
        <div className="bg-[var(--surface)] border border-[var(--border)] rounded-lg p-6 text-xs text-[var(--text-muted)]">
          Модуль <span className="font-mono-tabular">{moduleId}</span> не найден в реестре.
        </div>
      </div>
    );
  }

  const moduleCaps = capabilities.filter((c) => c.providerModule === module.manifest.id);
  const direction = inferModuleDirection(module);
  const effectiveHealth = detail?.health ?? healthEntry;

  const runAction = async (fn: () => Promise<unknown>, goBackAfter = false) => {
    setBusy(true);
    setError(null);
    try {
      await fn();
      onRefresh();
      if (goBackAfter) onBack();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Ошибка управления модулем');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="space-y-1">
          <button
            type="button"
            onClick={onBack}
            className="inline-flex items-center gap-1.5 text-xs font-medium text-[var(--accent)] hover:text-[var(--accent-hover)] cursor-pointer"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            Назад к модулям
          </button>
          <div className="flex flex-wrap items-center gap-2.5 pt-1">
            <h1 className="text-lg font-semibold tracking-tight text-[var(--text)]">
              {module.manifest.name}
            </h1>
            <StateBadge state={mapModuleStatusToCanonical(module.status)} label={module.status} />
            {module.pendingReload && (
              <StateBadge state="Loaded" label="pending reload" />
            )}
          </div>
          <div className="text-xs font-mono-tabular text-[var(--text-muted)] flex flex-wrap gap-x-2 gap-y-0.5">
            <span>{module.manifest.id}</span>
            <span>· v{module.manifest.version}</span>
            <span>· api {module.manifest.apiVersion}</span>
            {direction && <span>· направление: {direction}</span>}
            {module.targetService && <span>· контур: {module.targetService}</span>}
            {module.sourceType && <span>· тип: {module.sourceType}</span>}
          </div>
          {module.manifest.description && (
            <p className="text-xs text-[var(--text-secondary)] pt-1">{module.manifest.description}</p>
          )}
        </div>

        <ModuleActions
          module={module}
          busy={busy}
          onStart={() => void runAction(() => startModule(module.manifest.id))}
          onStop={() => void runAction(() => stopModule(module.manifest.id))}
          onReload={() => void runAction(() => reloadModule(module.manifest.id))}
          onDelete={() => void runAction(() => deleteModule(module.manifest.id), true)}
        />
      </div>

      {error && (
        <div className="bg-[var(--err-soft)] border border-[var(--err)]/40 rounded-lg px-4 py-2.5 text-xs text-[var(--err)]">
          {error}
        </div>
      )}

      {module.error && (
        <div className="bg-[var(--err-soft)] border border-[var(--err)]/40 rounded-lg px-4 py-2.5 text-xs text-[var(--err)] font-mono-tabular">
          Ошибка модуля: {module.error}
        </div>
      )}

      {module.launchPlanStatus && (
        <section className="bg-[var(--surface)] border border-[var(--border)] rounded-lg px-4 py-3 text-xs flex flex-wrap items-center justify-between gap-2">
          <div className="font-mono-tabular text-[var(--text-secondary)]">
            План запуска (Dependency Planner):{' '}
            <strong className="text-[var(--text)]">{module.launchPlanStatus}</strong>
            {module.launchPlanReasons && module.launchPlanReasons.length > 0 && (
              <span className="text-[var(--warn)]"> — {module.launchPlanReasons.join('; ')}</span>
            )}
          </div>
          <div className="font-mono-tabular text-[var(--text-muted)]">
            watcherTracked: {module.watcherTracked ? 'true' : 'false'}
          </div>
        </section>
      )}

      {effectiveHealth && (
        <section className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
          <div className="bg-[var(--surface)] border border-[var(--border)] rounded-lg p-3.5">
            <div className="text-[11px] text-[var(--text-muted)]">Health</div>
            <div className="mt-1 text-sm font-mono-tabular font-semibold text-[var(--text)]">
              {effectiveHealth.health.state}
            </div>
          </div>
          <div className="bg-[var(--surface)] border border-[var(--border)] rounded-lg p-3.5">
            <div className="text-[11px] text-[var(--text-muted)]">Вызовы</div>
            <div className="mt-1 text-sm font-mono-tabular font-semibold text-[var(--text)]">
              {effectiveHealth.metrics.invocations}
            </div>
          </div>
          <div className="bg-[var(--surface)] border border-[var(--border)] rounded-lg p-3.5">
            <div className="text-[11px] text-[var(--text-muted)]">Ошибки</div>
            <div className="mt-1 text-sm font-mono-tabular font-semibold text-[var(--text)]">
              {effectiveHealth.metrics.errors}
            </div>
          </div>
          <div className="bg-[var(--surface)] border border-[var(--border)] rounded-lg p-3.5">
            <div className="text-[11px] text-[var(--text-muted)]">Ср. задержка</div>
            <div className="mt-1 text-sm font-mono-tabular font-semibold text-[var(--text)]">
              {formatMs(effectiveHealth.metrics.avgLatencyMs)}
            </div>
          </div>
          <div className="bg-[var(--surface)] border border-[var(--border)] rounded-lg p-3.5">
            <div className="text-[11px] text-[var(--text-muted)]">Доступность</div>
            <div className="mt-1 text-sm font-mono-tabular font-semibold text-[var(--text)]">
              {Math.round(effectiveHealth.metrics.availability * 100)}%
            </div>
          </div>
          <div className="bg-[var(--surface)] border border-[var(--border)] rounded-lg p-3.5">
            <div className="text-[11px] text-[var(--text-muted)]">Error rate</div>
            <div className="mt-1 text-sm font-mono-tabular font-semibold text-[var(--text)]">
              {(effectiveHealth.metrics.errorRate * 100).toFixed(1)}%
            </div>
          </div>
        </section>
      )}

      <div className="grid grid-cols-1 xl:grid-cols-2 gap-5">
        <ModuleCapabilities capabilities={moduleCaps} onInvoke={onInvokeCapability} />
        <ModuleSettings module={module} config={detail?.config ?? module.config} />
      </div>

      {detail?.stateSnapshot && Object.keys(detail.stateSnapshot).length > 0 && (
        <section className="bg-[var(--surface)] border border-[var(--border)] rounded-lg overflow-hidden">
          <div className="px-4 py-3 border-b border-[var(--border)]">
            <h2 className="text-sm font-semibold text-[var(--text)]">Оперативные данные (StateStore)</h2>
          </div>
          <pre className="m-0 p-4 text-xs font-mono-tabular text-[var(--text-secondary)] bg-[var(--bg)] overflow-x-auto">
            {JSON.stringify(detail.stateSnapshot, null, 2)}
          </pre>
        </section>
      )}

      <ModuleLogs
        moduleId={module.manifest.id}
        diagnosticEntries={diagnosticEntries}
        liveEvents={liveEvents}
      />
    </div>
  );
}
