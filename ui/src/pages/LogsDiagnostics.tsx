import { useMemo, useState, type ReactNode } from 'react';
import { ArrowRight, Search } from 'lucide-react';
import { StateBadge } from '../components/StateBadge';
import { usePlatform, type LogsSubTab } from '../context/PlatformContext';
import { formatMs, formatTime } from '../utils/format';
import { Journal } from './Journal';

export function LogsDiagnostics(): ReactNode {
  const {
    healthLogs,
    diagnosticEntries,
    breakers,
    launchPlan,
    processes,
    refreshSignal,
    focus,
    setFocus,
    navigateTo,
    markAuthRequired,
  } = usePlatform();

  const subTab: LogsSubTab = focus.logsSubTab ?? 'logs';
  const [levelFilter, setLevelFilter] = useState<'all' | 'info' | 'warn' | 'error'>('all');
  const [moduleFilter, setModuleFilter] = useState('');
  const [query, setQuery] = useState('');

  const combinedLogs = useMemo(() => {
    const fromHealth = healthLogs.map((l, idx) => ({
      id: `h-${idx}-${l.timestamp}`,
      timestamp: l.timestamp,
      level: l.level,
      source: l.moduleId,
      action: l.action,
      message: l.message,
      correlationId: l.correlationId,
      origin: 'health-aggregator' as const,
    }));

    const fromDiagErrors = diagnosticEntries
      .filter((d) => d.type === 'error')
      .map((d) => ({
        id: `d-${d.id}`,
        timestamp: d.timestamp,
        level: 'error' as const,
        source: d.name,
        action: 'diagnostic.error',
        message:
          typeof d.data === 'object' && d.data !== null
            ? JSON.stringify(d.data)
            : String(d.data),
        correlationId: undefined,
        origin: 'main-router' as const,
      }));

    return [...fromHealth, ...fromDiagErrors].sort((a, b) => b.timestamp.localeCompare(a.timestamp));
  }, [healthLogs, diagnosticEntries]);

  const moduleSources = useMemo(
    () => [...new Set(combinedLogs.map((l) => l.source))].sort(),
    [combinedLogs],
  );

  const filteredLogs = useMemo(() => {
    const q = query.trim().toLowerCase();
    return combinedLogs.filter((l) => {
      if (levelFilter !== 'all' && l.level !== levelFilter) return false;
      if (moduleFilter && l.source !== moduleFilter) return false;
      if (q) {
        const hay = `${l.source} ${l.action} ${l.message} ${l.correlationId ?? ''}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [combinedLogs, levelFilter, moduleFilter, query]);

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-lg font-semibold tracking-tight text-[var(--text)]">
            Логи и диагностика платформы
          </h1>
          <p className="text-xs text-[var(--text-muted)] mt-0.5">
            Системные логи, ошибки маршрутизации, Circuit Breakers, план запуска модулей и персистентный Журнал
          </p>
        </div>

        <div className="inline-flex rounded-md border border-[var(--border)] bg-[var(--surface)] p-0.5">
          {(
            [
              { id: 'logs', label: `Системные логи (${combinedLogs.length})` },
              { id: 'breakers', label: 'Circuit Breakers & Планировщик' },
              { id: 'journal', label: 'Журнал (journal)' },
            ] as const
          ).map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() => setFocus({ logsSubTab: item.id })}
              className={`px-3 py-1.5 text-xs font-medium rounded cursor-pointer transition-colors ${
                subTab === item.id
                  ? 'bg-[var(--accent)] text-white'
                  : 'text-[var(--text-secondary)] hover:text-[var(--text)]'
              }`}
            >
              {item.label}
            </button>
          ))}
        </div>
      </div>

      {subTab === 'logs' && (
        <>
          <div className="flex flex-wrap items-center gap-2.5">
            <div className="relative flex-1 min-w-[220px]">
              <Search className="h-3.5 w-3.5 text-[var(--text-muted)] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="search"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Поиск по модулю, действию, сообщению…"
                className="w-full bg-[var(--surface)] border border-[var(--border)] rounded-md pl-8 pr-3 py-2 text-xs text-[var(--text)] placeholder:text-[var(--text-muted)] focus:outline-none focus:border-[var(--accent)]"
              />
            </div>
            <select
              value={levelFilter}
              onChange={(e) => setLevelFilter(e.target.value as 'all' | 'info' | 'warn' | 'error')}
              className="bg-[var(--surface)] border border-[var(--border)] rounded-md px-3 py-2 text-xs text-[var(--text)]"
            >
              <option value="all">Все уровни</option>
              <option value="error">error</option>
              <option value="warn">warn</option>
              <option value="info">info</option>
            </select>
            <select
              value={moduleFilter}
              onChange={(e) => setModuleFilter(e.target.value)}
              className="bg-[var(--surface)] border border-[var(--border)] rounded-md px-3 py-2 text-xs text-[var(--text)]"
            >
              <option value="">Все источники</option>
              {moduleSources.map((src) => (
                <option key={src} value={src}>
                  {src}
                </option>
              ))}
            </select>
          </div>

          <section className="bg-[var(--surface)] border border-[var(--border)] rounded-lg overflow-hidden">
            {filteredLogs.length === 0 ? (
              <div className="px-4 py-10 text-center text-xs text-[var(--text-muted)]">
                Системных логов или ошибок по текущему фильтру не зафиксировано.
              </div>
            ) : (
              <div className="divide-y divide-[var(--border)] max-h-[600px] overflow-y-auto">
                {filteredLogs.map((entry) => (
                  <div
                    key={entry.id}
                    className="px-4 py-3 flex flex-wrap items-start justify-between gap-3 text-xs"
                  >
                    <div className="min-w-0 space-y-1 flex-1">
                      <div className="flex items-center gap-2.5 flex-wrap font-mono-tabular">
                        <span
                          className={`font-semibold ${
                            entry.level === 'error'
                              ? 'text-[var(--err)]'
                              : entry.level === 'warn'
                                ? 'text-[var(--warn)]'
                                : 'text-[var(--text-muted)]'
                          }`}
                        >
                          [{entry.level}]
                        </span>
                        <span className="font-semibold text-[var(--text)]">{entry.source}</span>
                        <span className="text-[var(--text-muted)]">· {entry.action}</span>
                        <span className="text-[var(--text-muted)]">· {entry.origin}</span>
                      </div>
                      <div className="text-[var(--text-secondary)] font-mono-tabular break-words">
                        {entry.message}
                      </div>
                    </div>

                    <div className="flex items-center gap-3 shrink-0 font-mono-tabular text-[11px] text-[var(--text-muted)]">
                      <span>{formatTime(entry.timestamp)}</span>
                      {entry.origin === 'health-aggregator' && (
                        <button
                          type="button"
                          onClick={() => navigateTo('modules', { moduleId: entry.source })}
                          className="inline-flex items-center gap-1 text-[var(--accent)] hover:text-[var(--accent-hover)] cursor-pointer"
                        >
                          Модуль <ArrowRight className="h-3 w-3" />
                        </button>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </section>
        </>
      )}

      {subTab === 'breakers' && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-5 items-start">
          <section className="bg-[var(--surface)] border border-[var(--border)] rounded-lg overflow-hidden">
            <div className="px-4 py-3 border-b border-[var(--border)]">
              <h2 className="text-sm font-semibold text-[var(--text)]">Состояние Circuit Breakers</h2>
              <p className="text-[11px] text-[var(--text-muted)]">
                Предохранители межпроцессных вызовов Main → (HUB / Builder / Runtime)
              </p>
            </div>
            <div className="divide-y divide-[var(--border)]">
              {(['hub', 'builder', 'runtime'] as const).map((svc) => {
                const cbState = breakers?.[svc] ?? 'closed';
                const proc = processes.find((p) => p.service === svc);
                return (
                  <div
                    key={svc}
                    className="px-4 py-3 flex items-center justify-between gap-3 text-xs"
                  >
                    <div>
                      <div className="font-semibold font-mono-tabular text-[var(--text)]">{svc}</div>
                      <div className="text-[11px] font-mono-tabular text-[var(--text-muted)]">
                        status: {proc?.status ?? 'unavailable'} · latency: {formatMs(proc?.latencyMs)}
                      </div>
                    </div>
                    <StateBadge
                      state={
                        cbState === 'closed'
                          ? 'Healthy'
                          : cbState === 'half-open'
                            ? 'Degraded'
                            : 'Failed'
                      }
                      label={cbState}
                    />
                  </div>
                );
              })}
            </div>
          </section>

          <section className="bg-[var(--surface)] border border-[var(--border)] rounded-lg overflow-hidden">
            <div className="px-4 py-3 border-b border-[var(--border)]">
              <h2 className="text-sm font-semibold text-[var(--text)]">План запуска (Dependency Planner)</h2>
              <p className="text-[11px] text-[var(--text-muted)]">
                Порядок инициализации и причины пропуска/сбоя от <span className="font-mono-tabular">planModuleLaunch</span>
              </p>
            </div>

            {!launchPlan ? (
              <div className="px-4 py-8 text-center text-xs text-[var(--text-muted)]">
                Снимок плана запуска недоступен (BootstrapHost не подключён).
              </div>
            ) : (
              <div className="divide-y divide-[var(--border)]">
                {launchPlan.order.map((moduleId, idx) => {
                  const st = launchPlan.statuses[moduleId] ?? 'unknown';
                  const reasons = launchPlan.reasons[moduleId] ?? [];
                  return (
                    <button
                      key={moduleId}
                      type="button"
                      onClick={() => navigateTo('modules', { moduleId })}
                      className="w-full text-left px-4 py-3 flex items-start justify-between gap-3 hover:bg-[var(--surface-subtle)]/60 cursor-pointer"
                    >
                      <div className="min-w-0">
                        <div className="text-xs font-mono-tabular font-semibold text-[var(--text)]">
                          {idx + 1}. {moduleId}
                        </div>
                        {reasons.length > 0 && (
                          <div className="text-[11px] text-[var(--warn)] mt-0.5">
                            {reasons.join('; ')}
                          </div>
                        )}
                      </div>
                      <StateBadge
                        state={st === 'ready' ? 'Healthy' : st === 'skipped' ? 'Unavailable' : 'Failed'}
                        label={st}
                      />
                    </button>
                  );
                })}
              </div>
            )}
          </section>
        </div>
      )}

      {subTab === 'journal' && (
        <Journal
          refreshSignal={refreshSignal}
          onAuthRequired={() =>
            markAuthRequired('Сервер защищён ONECORE_API_TOKEN. Введите токен доступа для чтения или записи журнала.')
          }
        />
      )}
    </div>
  );
}
