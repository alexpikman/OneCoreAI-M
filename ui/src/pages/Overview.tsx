import { useMemo, type ReactNode } from 'react';
import { ArrowRight } from 'lucide-react';
import type { ModuleHealthEntry, MonitoredServiceId } from '../api/diagnostics';
import { CapabilityList } from '../components/CapabilityList';
import { JournalView } from '../components/JournalView';
import { ModuleList } from '../components/ModuleList';
import { StateBadge } from '../components/StateBadge';
import { usePlatform } from '../context/PlatformContext';
import { formatMs, formatTime, formatUptime, type CanonicalState } from '../utils/format';

const SERVICE_TITLES: Record<MonitoredServiceId, string> = {
  main: 'Main Core',
  hub: 'HUB State',
  builder: 'Builder',
  runtime: 'Runtime',
  'preview-proxy': 'Preview Proxy',
};

export function Overview(): ReactNode {
  const {
    status,
    mainLatencyMs,
    health,
    processes,
    capabilities,
    hubSessions,
    hubRecoverableCount,
    hubError,
    communications,
    healthLogs,
    diagnosticEntries,
    journalPreview,
    journalTotal,
    journalError,
    loading,
    navigateTo,
  } = usePlatform();

  const modules = status?.modules ?? [];
  const runningModules = modules.filter((m) => m.status === 'running').length;
  const degradedModules = modules.filter((m) => m.status === 'degraded').length;
  const failedModules = modules.filter((m) => m.status === 'failed').length;

  const configuredProcesses = processes.filter((p) => p.configured);
  const onlineProcesses = configuredProcesses.filter((p) => p.status === 'online').length;
  const offlineConfigured = configuredProcesses.filter((p) => p.status !== 'online').length;

  const mainProc = processes.find((p) => p.service === 'main');
  const activeBreakersOpen = processes.filter(
    (p) => p.circuitBreaker === 'open' || p.circuitBreaker === 'half-open',
  ).length;

  const platformPosture: { state: CanonicalState; summary: string } = useMemo(() => {
    if (!status) {
      return { state: 'Unavailable', summary: 'Нет связи с сервером Main (:3101)' };
    }
    if (failedModules > 0 || offlineConfigured > 0 || activeBreakersOpen > 0 || degradedModules > 0) {
      const reasons: string[] = [];
      if (offlineConfigured > 0) reasons.push(`контуров offline: ${offlineConfigured}`);
      if (failedModules > 0) reasons.push(`модулей failed: ${failedModules}`);
      if (degradedModules > 0) reasons.push(`модулей degraded: ${degradedModules}`);
      if (activeBreakersOpen > 0) reasons.push(`circuit breaker не closed: ${activeBreakersOpen}`);
      return {
        state: 'Degraded',
        summary: `Частичная деградация: ${reasons.join(', ')}`,
      };
    }
    return {
      state: 'Healthy',
      summary: 'Все настроенные серверные контуры онлайн, критических сбоев не зафиксировано',
    };
  }, [status, failedModules, offlineConfigured, activeBreakersOpen, degradedModules]);

  const declaredHubAgents = useMemo(() => {
    const set = new Set<string>();
    for (const s of hubSessions) {
      if (s.agentId) set.add(s.agentId);
    }
    return [...set];
  }, [hubSessions]);

  const declaredHubModels = useMemo(() => {
    const set = new Set<string>();
    for (const s of hubSessions) {
      if (s.modelId) set.add(s.modelId);
    }
    return [...set];
  }, [hubSessions]);

  const healthByModule = useMemo(() => {
    const map = new Map<string, ModuleHealthEntry>();
    for (const entry of health?.modules ?? []) {
      map.set(entry.moduleId, entry);
    }
    return map;
  }, [health]);

  const activeAlerts = useMemo(() => {
    const logAlerts = healthLogs
      .filter((l) => l.level === 'error' || l.level === 'warn')
      .slice(0, 5)
      .map((l, idx) => ({
        key: `log-${idx}-${l.timestamp}`,
        level: l.level,
        source: l.moduleId,
        title: `${l.action}: ${l.message}`,
        timestamp: l.timestamp,
      }));
    const diagErrors = diagnosticEntries
      .filter((d) => d.type === 'error')
      .slice(0, 5)
      .map((d) => ({
        key: `diag-${d.id}`,
        level: 'error' as const,
        source: d.name,
        title:
          typeof d.data === 'object' && d.data !== null && 'message' in d.data
            ? String((d.data as { message: unknown }).message)
            : d.name,
        timestamp: d.timestamp,
      }));
    return [...logAlerts, ...diagErrors]
      .sort((a, b) => b.timestamp.localeCompare(a.timestamp))
      .slice(0, 6);
  }, [healthLogs, diagnosticEntries]);

  return (
    <div className="space-y-5">
      {/* Posture & Top KPI Strip */}
      <section className="bg-[var(--surface)] border border-[var(--border)] rounded-lg p-4 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <div className="flex items-center gap-2.5 flex-wrap">
              <h1 className="text-lg font-semibold tracking-tight text-[var(--text)]">
                Состояние платформы OneCoreAI-M
              </h1>
              <StateBadge state={platformPosture.state} />
            </div>
            <p className="text-xs text-[var(--text-muted)] mt-1">{platformPosture.summary}</p>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => navigateTo('architecture')}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium border border-[var(--border)] bg-[var(--bg)] text-[var(--text)] hover:border-[var(--accent)] rounded-md cursor-pointer"
            >
              Открыть карту AS-IS / TO-BE
              <ArrowRight className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3 pt-2 border-t border-[var(--border)]">
          <div>
            <div className="text-[11px] text-[var(--text-muted)]">Серверы онлайн</div>
            <div className="mt-1 text-base font-semibold font-mono-tabular text-[var(--text)]">
              {onlineProcesses}/{configuredProcesses.length || 0}
            </div>
            <div className="text-[11px] text-[var(--text-muted)] font-mono-tabular">
              uptime: {formatUptime(mainProc?.uptimeMs)}
            </div>
          </div>

          <div>
            <div className="text-[11px] text-[var(--text-muted)]">Модули</div>
            <div className="mt-1 text-base font-semibold font-mono-tabular text-[var(--text)]">
              {runningModules} / {modules.length}
            </div>
            <div className="text-[11px] text-[var(--text-muted)] font-mono-tabular">
              {degradedModules > 0 ? `degraded: ${degradedModules}` : failedModules > 0 ? `failed: ${failedModules}` : 'сбоев нет'}
            </div>
          </div>

          <div>
            <div className="text-[11px] text-[var(--text-muted)]">Возможности</div>
            <div className="mt-1 text-base font-semibold font-mono-tabular text-[var(--text)]">
              {capabilities.length}
            </div>
            <div className="text-[11px] text-[var(--text-muted)] font-mono-tabular">
              active: {capabilities.filter((c) => c.status === 'active').length}
            </div>
          </div>

          <div>
            <div className="text-[11px] text-[var(--text-muted)]">HUB Сессии</div>
            <div className="mt-1 text-base font-semibold font-mono-tabular text-[var(--text)]">
              {hubError ? 'Unavailable' : hubSessions.length}
            </div>
            <div className="text-[11px] text-[var(--text-muted)] font-mono-tabular">
              {hubError ? 'контур недоступен' : `recoverable: ${hubRecoverableCount}`}
            </div>
          </div>

          <div>
            <div className="text-[11px] text-[var(--text-muted)]">Агенты / Модели (AS-IS)</div>
            <div className="mt-1 text-base font-semibold font-mono-tabular text-[var(--text)]">
              {declaredHubAgents.length} / {declaredHubModels.length}
            </div>
            <div className="text-[11px] text-[var(--text-muted)]">
              {declaredHubAgents.length === 0 ? 'доменные модули не загружены' : 'заявлены в сессиях HUB'}
            </div>
          </div>

          <div>
            <div className="text-[11px] text-[var(--text-muted)]">Коммуникации (буфер)</div>
            <div className="mt-1 text-base font-semibold font-mono-tabular text-[var(--text)]">
              {communications.length}
            </div>
            <div className="text-[11px] text-[var(--text-muted)] font-mono-tabular">
              ошибки: {communications.filter((c) => c.status !== 'ok').length}
            </div>
          </div>
        </div>
      </section>

      {/* 5 Server Contours */}
      <section aria-label="Серверные контуры" className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
        {(processes.length > 0
          ? processes
          : (['main', 'hub', 'builder', 'runtime', 'preview-proxy'] as MonitoredServiceId[]).map((svc) => ({
              service: svc,
              configured: svc !== 'preview-proxy',
              status: svc === 'main' && status ? ('online' as const) : ('unavailable' as const),
              port: svc === 'main' ? (status?.main.port ?? 3101) : null,
              latencyMs: svc === 'main' ? mainLatencyMs : null,
              pid: null,
              uptimeMs: null,
              incomingRequests: null,
              errors: null,
              circuitBreaker: 'not-applicable' as const,
              error: null,
            }))
        ).map((proc) => {
          const badgeState: CanonicalState =
            proc.status === 'online'
              ? 'Running'
              : !proc.configured
                ? 'Unavailable'
                : 'Unavailable';
          return (
            <button
              key={proc.service}
              type="button"
              onClick={() => navigateTo('processes', { serviceId: proc.service })}
              className="text-left bg-[var(--surface)] border border-[var(--border)] hover:border-[var(--accent)] rounded-lg p-3.5 transition-colors cursor-pointer space-y-2"
            >
              <div className="flex items-center justify-between gap-2">
                <div>
                  <div className="text-xs font-semibold text-[var(--text)]">
                    {SERVICE_TITLES[proc.service]}
                  </div>
                  <div className="text-[11px] font-mono-tabular text-[var(--text-muted)]">
                    :{proc.port ?? 'Not Available'}
                  </div>
                </div>
                <StateBadge state={badgeState} label={proc.status === 'online' ? 'Running' : proc.status === 'offline' ? 'Offline' : 'Unavailable'} />
              </div>
              <div className="grid grid-cols-2 gap-1.5 pt-2 border-t border-[var(--border)] text-[11px] font-mono-tabular">
                <span className="text-[var(--text-muted)]">PID: {proc.pid ?? '—'}</span>
                <span className="text-right text-[var(--text-secondary)]">
                  {proc.service === 'main'
                    ? formatMs(mainLatencyMs ?? proc.latencyMs)
                    : proc.latencyMs !== null
                      ? formatMs(proc.latencyMs)
                      : 'Not Available'}
                </span>
              </div>
            </button>
          );
        })}
      </section>

      {/* Modules Table */}
      <div className="space-y-2">
        <ModuleList
          modules={modules}
          healthByModule={healthByModule}
          loading={loading}
          onOpenModule={(moduleId) => navigateTo('modules', { moduleId })}
        />
      </div>

      {/* Capabilities & Journal */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-5">
        <div className="xl:col-span-5 min-w-0">
          <CapabilityList
            capabilities={capabilities}
            loading={loading}
            onSelectAddress={(addr) => navigateTo('capabilities', { capabilityAddress: addr })}
          />
        </div>
        <div className="xl:col-span-7 min-w-0">
          <JournalView
            entries={journalPreview}
            total={journalTotal}
            loading={loading}
            error={journalError}
            onOpenFullJournal={() => navigateTo('logs', { logsSubTab: 'journal' })}
          />
        </div>
      </div>

      {/* Recent Communications & Warnings */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        <section className="bg-[var(--surface)] border border-[var(--border)] rounded-lg overflow-hidden">
          <div className="px-4 py-3 border-b border-[var(--border)] flex items-center justify-between gap-2">
            <div>
              <h2 className="text-sm font-semibold text-[var(--text)]">Последние коммуникации</h2>
              <p className="text-[11px] text-[var(--text-muted)]">
                Реальные вызовы Sync API, EventBus, Capability Invoke и HUB Proxy
              </p>
            </div>
            <button
              type="button"
              onClick={() => navigateTo('communication')}
              className="text-xs font-medium text-[var(--accent)] hover:text-[var(--accent-hover)] cursor-pointer"
            >
              Все →
            </button>
          </div>
          {communications.length === 0 ? (
            <div className="px-4 py-6 text-xs text-[var(--text-muted)] text-center">
              В текущем буфере ещё нет зафиксированных коммуникаций.
            </div>
          ) : (
            <div className="divide-y divide-[var(--border)]">
              {communications.slice(0, 6).map((item) => (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => navigateTo('communication', { commId: item.id })}
                  className="w-full text-left px-4 py-2.5 flex items-center justify-between gap-3 hover:bg-[var(--surface-subtle)]/60 cursor-pointer"
                >
                  <div className="min-w-0">
                    <div className="text-xs font-mono-tabular text-[var(--text)] truncate">
                      {item.source} → {item.target} · <span className="text-[var(--accent)]">{item.operation}</span>
                    </div>
                    <div className="text-[11px] font-mono-tabular text-[var(--text-muted)]">
                      {item.mechanism} · {item.process}
                    </div>
                  </div>
                  <div className="text-right shrink-0">
                    <div
                      className={`text-[11px] font-mono-tabular font-medium ${
                        item.status === 'ok' ? 'text-[var(--ok)]' : 'text-[var(--err)]'
                      }`}
                    >
                      {item.status}
                    </div>
                    <div className="text-[11px] font-mono-tabular text-[var(--text-muted)]">
                      {formatTime(item.startedAt)}
                    </div>
                  </div>
                </button>
              ))}
            </div>
          )}
        </section>

        <section className="bg-[var(--surface)] border border-[var(--border)] rounded-lg overflow-hidden">
          <div className="px-4 py-3 border-b border-[var(--border)] flex items-center justify-between gap-2">
            <div>
              <h2 className="text-sm font-semibold text-[var(--text)]">Предупреждения и сбои</h2>
              <p className="text-[11px] text-[var(--text-muted)]">
                Агрегация записей HealthAggregator и ошибок маршрутизации Main
              </p>
            </div>
            <button
              type="button"
              onClick={() => navigateTo('logs', { logsSubTab: 'logs' })}
              className="text-xs font-medium text-[var(--accent)] hover:text-[var(--accent-hover)] cursor-pointer"
            >
              Диагностика →
            </button>
          </div>
          {activeAlerts.length === 0 ? (
            <div className="px-4 py-6 text-xs text-[var(--text-muted)] text-center">
              Предупреждений и ошибок в текущем окне наблюдения не зафиксировано.
            </div>
          ) : (
            <div className="divide-y divide-[var(--border)]">
              {activeAlerts.map((alert) => (
                <button
                  key={alert.key}
                  type="button"
                  onClick={() => navigateTo('logs', { logsSubTab: 'logs' })}
                  className="w-full text-left px-4 py-2.5 flex items-center justify-between gap-3 hover:bg-[var(--surface-subtle)]/60 cursor-pointer"
                >
                  <div className="min-w-0">
                    <div className="text-xs text-[var(--text)] truncate">{alert.title}</div>
                    <div className="text-[11px] font-mono-tabular text-[var(--text-muted)]">{alert.source}</div>
                  </div>
                  <div className="text-right shrink-0">
                    <div
                      className={`text-[11px] font-mono-tabular font-medium ${
                        alert.level === 'error' ? 'text-[var(--err)]' : 'text-[var(--warn)]'
                      }`}
                    >
                      {alert.level}
                    </div>
                    <div className="text-[11px] font-mono-tabular text-[var(--text-muted)]">
                      {formatTime(alert.timestamp)}
                    </div>
                  </div>
                </button>
              ))}
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
