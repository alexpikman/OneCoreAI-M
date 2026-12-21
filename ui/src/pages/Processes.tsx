import { useMemo, type ReactNode } from 'react';
import { ArrowRight } from 'lucide-react';
import type { MonitoredServiceId, ProcessEntry } from '../api/diagnostics';
import { StateBadge } from '../components/StateBadge';
import { usePlatform } from '../context/PlatformContext';
import {
  formatBytes,
  formatCount,
  formatDateTime,
  formatMs,
  formatUptime,
  type CanonicalState,
} from '../utils/format';

const SERVICE_DESCRIPTIONS: Record<MonitoredServiceId, { title: string; role: string }> = {
  main: {
    title: 'Main Server',
    role: 'Координатор платформы, ModuleRegistry, CapabilityRegistry, EventBus, SSE и /ui/',
  },
  hub: {
    title: 'HUB Server',
    role: 'Хранилище сессий, контекста задач, чекпоинтов и восстановления (recovery)',
  },
  builder: {
    title: 'Builder Server',
    role: 'Изолированный контур сборки и генерации артефактов',
  },
  runtime: {
    title: 'Runtime Server',
    role: 'Изолированный контур исполнения агентов, моделей и инструментов',
  },
  'preview-proxy': {
    title: 'Preview Proxy',
    role: 'Входной прокси-контур на внешний порт (:3000) с переадресацией в Main',
  },
};

function processState(proc: ProcessEntry): CanonicalState {
  if (proc.status === 'online') return 'Running';
  return 'Unavailable';
}

export function Processes(): ReactNode {
  const { processes, sseClientsCount, status, communications, focus, setFocus, navigateTo } = usePlatform();

  const selectedService: MonitoredServiceId = focus.serviceId ?? 'main';
  const activeProcess = useMemo(
    () => processes.find((p) => p.service === selectedService) ?? processes[0] ?? null,
    [processes, selectedService],
  );

  const hostedModules = useMemo(() => {
    if (!activeProcess) return [];
    return (status?.modules ?? []).filter(
      (m) => (m.targetService ?? 'main') === activeProcess.service,
    );
  }, [activeProcess, status?.modules]);

  const relatedComms = useMemo(() => {
    if (!activeProcess) return [];
    return communications
      .filter(
        (c) =>
          c.process === activeProcess.service ||
          c.source === activeProcess.service ||
          c.target === activeProcess.service,
      )
      .slice(0, 8);
  }, [activeProcess, communications]);

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <div>
          <h1 className="text-lg font-semibold tracking-tight text-[var(--text)]">
            Монитор процессов и контуров
          </h1>
          <p className="text-xs text-[var(--text-muted)] mt-0.5">
            Реальная телеметрия из <span className="font-mono-tabular">GET /api/diagnostics/processes</span> и локальных эндпоинтов <span className="font-mono-tabular">/process</span>
          </p>
        </div>
        <div className="text-xs font-mono-tabular text-[var(--text-muted)]">
          SSE подключений: {sseClientsCount ?? 'Not Available'}
        </div>
      </div>

      {/* Master table */}
      <section className="bg-[var(--surface)] border border-[var(--border)] rounded-lg overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse min-w-[820px]">
            <thead>
              <tr className="border-b border-[var(--border)] text-[11px] font-medium text-[var(--text-muted)] uppercase tracking-wider">
                <th className="py-2.5 px-4">Процесс</th>
                <th className="py-2.5 px-4">Состояние</th>
                <th className="py-2.5 px-4">Порт</th>
                <th className="py-2.5 px-4">PID</th>
                <th className="py-2.5 px-4">Uptime</th>
                <th className="py-2.5 px-4 text-right">Входящие / Ошибки</th>
                <th className="py-2.5 px-4 text-right">RSS Память</th>
                <th className="py-2.5 px-4 text-right">Circuit Breaker</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--border)] text-xs">
              {processes.map((proc) => {
                const isSelected = activeProcess?.service === proc.service;
                return (
                  <tr
                    key={proc.service}
                    onClick={() => setFocus({ serviceId: proc.service })}
                    className={`cursor-pointer transition-colors ${
                      isSelected ? 'bg-[var(--accent-soft)]/50' : 'hover:bg-[var(--surface-subtle)]/60'
                    }`}
                  >
                    <td className="py-3 px-4">
                      <div className="font-semibold text-[var(--text)]">
                        {SERVICE_DESCRIPTIONS[proc.service].title}
                      </div>
                      <div className="text-[11px] font-mono-tabular text-[var(--text-muted)]">
                        {proc.service}
                      </div>
                    </td>
                    <td className="py-3 px-4">
                      <StateBadge
                        state={processState(proc)}
                        label={proc.status === 'online' ? 'Running' : proc.status === 'offline' ? 'Offline' : 'Unavailable'}
                      />
                    </td>
                    <td className="py-3 px-4 font-mono-tabular text-[var(--text)]">
                      {proc.port !== null ? `:${proc.port}` : 'Not Available'}
                    </td>
                    <td className="py-3 px-4 font-mono-tabular text-[var(--text)]">
                      {formatCount(proc.pid)}
                    </td>
                    <td className="py-3 px-4 font-mono-tabular text-[var(--text-secondary)]">
                      {formatUptime(proc.uptimeMs)}
                    </td>
                    <td className="py-3 px-4 font-mono-tabular text-right text-[var(--text)]">
                      {formatCount(proc.incomingRequests)} /{' '}
                      <span className={(proc.errors ?? 0) > 0 ? 'text-[var(--err)] font-semibold' : ''}>
                        {formatCount(proc.errors)}
                      </span>
                    </td>
                    <td className="py-3 px-4 font-mono-tabular text-right text-[var(--text-secondary)]">
                      {formatBytes(proc.memoryRssBytes)}
                    </td>
                    <td className="py-3 px-4 font-mono-tabular text-right">
                      <span
                        className={
                          proc.circuitBreaker === 'open'
                            ? 'text-[var(--err)] font-semibold'
                            : proc.circuitBreaker === 'half-open'
                              ? 'text-[var(--warn)] font-semibold'
                              : 'text-[var(--text-muted)]'
                        }
                      >
                        {proc.circuitBreaker}
                      </span>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </section>

      {/* Process Detail */}
      {activeProcess && (
        <div className="grid grid-cols-1 xl:grid-cols-12 gap-5 items-start">
          <section className="xl:col-span-7 bg-[var(--surface)] border border-[var(--border)] rounded-lg p-4 space-y-4">
            <div className="flex flex-wrap items-start justify-between gap-3 pb-3 border-b border-[var(--border)]">
              <div>
                <h2 className="text-sm font-semibold text-[var(--text)]">
                  {SERVICE_DESCRIPTIONS[activeProcess.service].title}
                </h2>
                <p className="text-xs text-[var(--text-muted)] mt-0.5">
                  {SERVICE_DESCRIPTIONS[activeProcess.service].role}
                </p>
              </div>
              <StateBadge
                state={processState(activeProcess)}
                label={activeProcess.status === 'online' ? 'Running' : activeProcess.status === 'offline' ? 'Offline' : 'Unavailable'}
              />
            </div>

            {activeProcess.error && (
              <div className="bg-[var(--err-soft)] border border-[var(--err)]/40 rounded p-3 text-xs text-[var(--err)] font-mono-tabular">
                {activeProcess.error.code}: {activeProcess.error.message}
              </div>
            )}

            <dl className="grid grid-cols-2 sm:grid-cols-3 gap-3 text-xs">
              <div className="bg-[var(--bg)] border border-[var(--border)] rounded p-3">
                <dt className="text-[11px] text-[var(--text-muted)]">PID</dt>
                <dd className="mt-1 font-mono-tabular font-semibold text-[var(--text)]">
                  {formatCount(activeProcess.pid)}
                </dd>
              </div>
              <div className="bg-[var(--bg)] border border-[var(--border)] rounded p-3">
                <dt className="text-[11px] text-[var(--text-muted)]">Порт / Целевой порт</dt>
                <dd className="mt-1 font-mono-tabular font-semibold text-[var(--text)]">
                  {activeProcess.port !== null ? `:${activeProcess.port}` : 'Not Available'}
                  {activeProcess.targetPort ? ` → :${activeProcess.targetPort}` : ''}
                </dd>
              </div>
              <div className="bg-[var(--bg)] border border-[var(--border)] rounded p-3">
                <dt className="text-[11px] text-[var(--text-muted)]">Задержка пробы</dt>
                <dd className="mt-1 font-mono-tabular font-semibold text-[var(--text)]">
                  {formatMs(activeProcess.latencyMs)}
                </dd>
              </div>
              <div className="bg-[var(--bg)] border border-[var(--border)] rounded p-3">
                <dt className="text-[11px] text-[var(--text-muted)]">Запуск (startedAt)</dt>
                <dd className="mt-1 font-mono-tabular text-[var(--text)]">
                  {formatDateTime(activeProcess.startedAt)}
                </dd>
              </div>
              <div className="bg-[var(--bg)] border border-[var(--border)] rounded p-3">
                <dt className="text-[11px] text-[var(--text-muted)]">Исходящие / Ошибки</dt>
                <dd className="mt-1 font-mono-tabular font-semibold text-[var(--text)]">
                  {formatCount(activeProcess.outgoingRequests)} / {formatCount(activeProcess.outgoingErrors)}
                </dd>
              </div>
              <div className="bg-[var(--bg)] border border-[var(--border)] rounded p-3">
                <dt className="text-[11px] text-[var(--text-muted)]">Heap Used / RSS</dt>
                <dd className="mt-1 font-mono-tabular text-[var(--text)]">
                  {formatBytes(activeProcess.heapUsedBytes)} / {formatBytes(activeProcess.memoryRssBytes)}
                </dd>
              </div>
            </dl>
          </section>

          <section className="xl:col-span-5 space-y-4">
            <div className="bg-[var(--surface)] border border-[var(--border)] rounded-lg overflow-hidden">
              <div className="px-4 py-3 border-b border-[var(--border)] flex items-center justify-between">
                <h3 className="text-xs font-semibold uppercase tracking-wider text-[var(--text-muted)]">
                  Модули на этом контуре ({hostedModules.length})
                </h3>
                {activeProcess.service === 'hub' && (
                  <button
                    type="button"
                    onClick={() => navigateTo('hub')}
                    className="inline-flex items-center gap-1 text-xs font-medium text-[var(--accent)] cursor-pointer"
                  >
                    HUB сессии <ArrowRight className="h-3.5 w-3.5" />
                  </button>
                )}
              </div>
              {hostedModules.length === 0 ? (
                <div className="px-4 py-5 text-xs text-[var(--text-muted)] text-center">
                  На контур {activeProcess.service} в текущий момент не назначены модули.
                </div>
              ) : (
                <div className="divide-y divide-[var(--border)]">
                  {hostedModules.map((mod) => (
                    <button
                      key={mod.manifest.id}
                      type="button"
                      onClick={() => navigateTo('modules', { moduleId: mod.manifest.id })}
                      className="w-full text-left px-4 py-2.5 flex items-center justify-between gap-2 hover:bg-[var(--surface-subtle)]/60 cursor-pointer"
                    >
                      <span className="text-xs font-mono-tabular text-[var(--text)]">{mod.manifest.id}</span>
                      <StateBadge state={mapModuleStatusToCanonicalSafe(mod.status)} />
                    </button>
                  ))}
                </div>
              )}
            </div>

            <div className="bg-[var(--surface)] border border-[var(--border)] rounded-lg overflow-hidden">
              <div className="px-4 py-3 border-b border-[var(--border)] flex items-center justify-between">
                <h3 className="text-xs font-semibold uppercase tracking-wider text-[var(--text-muted)]">
                  Недавние вызовы ({relatedComms.length})
                </h3>
                <button
                  type="button"
                  onClick={() => navigateTo('communication')}
                  className="text-xs font-medium text-[var(--accent)] cursor-pointer"
                >
                  Поток →
                </button>
              </div>
              {relatedComms.length === 0 ? (
                <div className="px-4 py-5 text-xs text-[var(--text-muted)] text-center">
                  Коммуникаций с участием {activeProcess.service} не зафиксировано.
                </div>
              ) : (
                <div className="divide-y divide-[var(--border)]">
                  {relatedComms.map((comm) => (
                    <button
                      key={comm.id}
                      type="button"
                      onClick={() => navigateTo('communication', { commId: comm.id })}
                      className="w-full text-left px-4 py-2 flex items-center justify-between gap-2 text-xs font-mono-tabular hover:bg-[var(--surface-subtle)]/60 cursor-pointer"
                    >
                      <span className="truncate text-[var(--text)]">{comm.operation}</span>
                      <span className={comm.status === 'ok' ? 'text-[var(--ok)]' : 'text-[var(--err)]'}>
                        {comm.status}
                      </span>
                    </button>
                  ))}
                </div>
              )}
            </div>
          </section>
        </div>
      )}
    </div>
  );
}

function mapModuleStatusToCanonicalSafe(status: string): CanonicalState {
  if (status === 'running') return 'Running';
  if (status === 'degraded') return 'Degraded';
  if (status === 'failed') return 'Failed';
  if (status === 'stopped') return 'Unavailable';
  if (status === 'starting') return 'Loaded';
  return 'Registered';
}
