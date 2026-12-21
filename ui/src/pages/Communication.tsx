import { useMemo, useState, type ReactNode } from 'react';
import { ArrowRight, Search } from 'lucide-react';
import type { CommunicationMechanism } from '../api/diagnostics';
import { StateBadge } from '../components/StateBadge';
import { usePlatform } from '../context/PlatformContext';
import { formatMs, formatTime } from '../utils/format';

const MECHANISM_LABELS: Record<CommunicationMechanism, string> = {
  sync_api: 'Sync API',
  event_bus: 'EventBus',
  event_relay: 'Event Relay',
  capability_invoke: 'Capability Invoke',
  hub_proxy: 'HUB Proxy',
};

export function Communication(): ReactNode {
  const {
    communications,
    communicationsTotal,
    sseClientsCount,
    eventStreamStatus,
    focus,
    setFocus,
    navigateTo,
  } = usePlatform();

  const [mechanismFilter, setMechanismFilter] = useState<'all' | CommunicationMechanism>('all');
  const [statusFilter, setStatusFilter] = useState<'all' | 'ok' | 'error' | 'timeout'>('all');
  const [query, setQuery] = useState('');

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return communications.filter((item) => {
      if (mechanismFilter !== 'all' && item.mechanism !== mechanismFilter) return false;
      if (statusFilter !== 'all' && item.status !== statusFilter) return false;
      if (q) {
        const hay = `${item.source} ${item.target} ${item.operation} ${item.process} ${item.correlationId ?? ''}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [communications, mechanismFilter, statusFilter, query]);

  const selectedEntry = useMemo(
    () => filtered.find((c) => c.id === focus.commId) ?? filtered[0] ?? null,
    [filtered, focus.commId],
  );

  const countsByMechanism = useMemo(() => {
    const counts: Record<CommunicationMechanism, number> = {
      sync_api: 0,
      event_bus: 0,
      event_relay: 0,
      capability_invoke: 0,
      hub_proxy: 0,
    };
    for (const item of communications) {
      counts[item.mechanism] = (counts[item.mechanism] ?? 0) + 1;
    }
    return counts;
  }, [communications]);

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-lg font-semibold tracking-tight text-[var(--text)]">
            Поток коммуникаций (Communication Flow)
          </h1>
          <p className="text-xs text-[var(--text-muted)] mt-0.5">
            Трассировка межкомпонентных и межпроцессных взаимодействий в реальном времени ({communicationsTotal} записей в буфере)
          </p>
        </div>

        <div className="flex items-center gap-3 text-xs font-mono-tabular text-[var(--text-muted)]">
          <span>
            SSE клиентов: <strong className="text-[var(--text)]">{sseClientsCount ?? 'Not Available'}</strong>
          </span>
          <StateBadge
            state={
              eventStreamStatus === 'connected'
                ? 'Running'
                : eventStreamStatus === 'connecting'
                  ? 'Loaded'
                  : 'Unavailable'
            }
            label={`SSE: ${eventStreamStatus}`}
          />
        </div>
      </div>

      {/* Mechanism distribution cards */}
      <section className="grid grid-cols-2 sm:grid-cols-5 gap-2.5">
        {(Object.keys(MECHANISM_LABELS) as CommunicationMechanism[]).map((mech) => {
          const active = mechanismFilter === mech;
          return (
            <button
              key={mech}
              type="button"
              onClick={() => setMechanismFilter((prev) => (prev === mech ? 'all' : mech))}
              className={`text-left rounded-lg border px-3.5 py-2.5 transition-colors cursor-pointer ${
                active
                  ? 'bg-[var(--accent-soft)] border-[var(--accent)]'
                  : 'bg-[var(--surface)] border-[var(--border)] hover:border-[var(--border-strong)]'
              }`}
            >
              <div className="text-[11px] font-mono-tabular text-[var(--text-muted)]">{mech}</div>
              <div className="mt-1 flex items-baseline justify-between gap-2">
                <span className="text-xs font-semibold text-[var(--text)]">{MECHANISM_LABELS[mech]}</span>
                <span className="text-sm font-mono-tabular font-semibold text-[var(--text)]">
                  {countsByMechanism[mech]}
                </span>
              </div>
            </button>
          );
        })}
      </section>

      {/* Filters */}
      <div className="flex flex-wrap items-center gap-2.5">
        <div className="relative flex-1 min-w-[220px]">
          <Search className="h-3.5 w-3.5 text-[var(--text-muted)] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Поиск по источнику, цели, операции, correlationId…"
            className="w-full bg-[var(--surface)] border border-[var(--border)] rounded-md pl-8 pr-3 py-2 text-xs text-[var(--text)] placeholder:text-[var(--text-muted)] focus:outline-none focus:border-[var(--accent)]"
          />
        </div>
        <select
          value={mechanismFilter}
          onChange={(e) => setMechanismFilter(e.target.value as 'all' | CommunicationMechanism)}
          className="bg-[var(--surface)] border border-[var(--border)] rounded-md px-3 py-2 text-xs text-[var(--text)]"
        >
          <option value="all">Все механизмы</option>
          {(Object.keys(MECHANISM_LABELS) as CommunicationMechanism[]).map((m) => (
            <option key={m} value={m}>
              {MECHANISM_LABELS[m]}
            </option>
          ))}
        </select>
        <select
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value as 'all' | 'ok' | 'error' | 'timeout')}
          className="bg-[var(--surface)] border border-[var(--border)] rounded-md px-3 py-2 text-xs text-[var(--text)]"
        >
          <option value="all">Все статусы</option>
          <option value="ok">ok</option>
          <option value="error">error</option>
          <option value="timeout">timeout</option>
        </select>
      </div>

      <div className="grid grid-cols-1 xl:grid-cols-[minmax(0,1fr)_360px] gap-5 items-start">
        <section className="bg-[var(--surface)] border border-[var(--border)] rounded-lg overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse min-w-[740px]">
              <thead>
                <tr className="border-b border-[var(--border)] text-[11px] font-medium text-[var(--text-muted)] uppercase tracking-wider">
                  <th className="py-2.5 px-4">Время</th>
                  <th className="py-2.5 px-4">Механизм</th>
                  <th className="py-2.5 px-4">Маршрут</th>
                  <th className="py-2.5 px-4">Операция</th>
                  <th className="py-2.5 px-4 text-right">Длительность</th>
                  <th className="py-2.5 px-4 text-right">Статус</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--border)] text-xs">
                {filtered.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="py-10 px-4 text-center text-[var(--text-muted)]">
                      Записей коммуникаций по текущему фильтру нет.
                    </td>
                  </tr>
                ) : (
                  filtered.map((item) => {
                    const isSelected = selectedEntry?.id === item.id;
                    return (
                      <tr
                        key={item.id}
                        onClick={() => setFocus({ commId: item.id })}
                        className={`cursor-pointer transition-colors ${
                          isSelected ? 'bg-[var(--accent-soft)]/50' : 'hover:bg-[var(--surface-subtle)]/60'
                        }`}
                      >
                        <td className="py-2.5 px-4 font-mono-tabular text-[var(--text-muted)] whitespace-nowrap">
                          {formatTime(item.startedAt)}
                        </td>
                        <td className="py-2.5 px-4 font-mono-tabular text-[var(--text-secondary)] whitespace-nowrap">
                          {item.mechanism}
                        </td>
                        <td className="py-2.5 px-4 font-mono-tabular text-[var(--text)]">
                          {item.source} → {item.target}
                          <span className="text-[var(--text-muted)]"> ({item.process})</span>
                        </td>
                        <td className="py-2.5 px-4 font-mono-tabular text-[var(--accent)] truncate max-w-[220px]">
                          {item.operation}
                        </td>
                        <td className="py-2.5 px-4 font-mono-tabular text-right text-[var(--text-secondary)]">
                          {item.durationMs !== null ? formatMs(item.durationMs) : '—'}
                        </td>
                        <td className="py-2.5 px-4 font-mono-tabular text-right">
                          <span className={item.status === 'ok' ? 'text-[var(--ok)]' : 'text-[var(--err)] font-medium'}>
                            {item.status}
                          </span>
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </section>

        <aside className="bg-[var(--surface)] border border-[var(--border)] rounded-lg p-4 space-y-3.5">
          <div className="text-xs font-semibold uppercase tracking-wider text-[var(--text-muted)] pb-2 border-b border-[var(--border)]">
            Детали коммуникации
          </div>

          {!selectedEntry ? (
            <div className="py-6 text-xs text-[var(--text-muted)] text-center">
              Выберите взаимодействие из таблицы.
            </div>
          ) : (
            <div className="space-y-3 text-xs">
              <div>
                <div className="font-mono-tabular font-semibold text-[var(--text)]">
                  {selectedEntry.operation}
                </div>
                <div className="text-[11px] font-mono-tabular text-[var(--text-muted)] mt-0.5">
                  #{selectedEntry.id} · {MECHANISM_LABELS[selectedEntry.mechanism]}
                </div>
              </div>

              <dl className="bg-[var(--bg)] border border-[var(--border)] rounded p-3 space-y-1.5 text-[11px] font-mono-tabular">
                <div className="flex justify-between gap-2">
                  <dt className="text-[var(--text-muted)]">Источник</dt>
                  <dd className="text-[var(--text)]">{selectedEntry.source}</dd>
                </div>
                <div className="flex justify-between gap-2">
                  <dt className="text-[var(--text-muted)]">Цель</dt>
                  <dd className="text-[var(--text)]">{selectedEntry.target}</dd>
                </div>
                <div className="flex justify-between gap-2">
                  <dt className="text-[var(--text-muted)]">Процесс</dt>
                  <dd className="text-[var(--text)]">{selectedEntry.process}</dd>
                </div>
                <div className="flex justify-between gap-2">
                  <dt className="text-[var(--text-muted)]">Длительность</dt>
                  <dd className="text-[var(--text)]">
                    {selectedEntry.durationMs !== null ? formatMs(selectedEntry.durationMs) : 'Not Available'}
                  </dd>
                </div>
                <div className="flex justify-between gap-2">
                  <dt className="text-[var(--text-muted)]">correlationId</dt>
                  <dd className="text-[var(--text)]">{selectedEntry.correlationId ?? '—'}</dd>
                </div>
              </dl>

              {selectedEntry.error && (
                <div className="bg-[var(--err-soft)] border border-[var(--err)]/40 rounded p-2.5 text-[11px] font-mono-tabular text-[var(--err)]">
                  {selectedEntry.error}
                </div>
              )}

              {selectedEntry.details !== undefined && (
                <div>
                  <div className="text-[11px] text-[var(--text-muted)] mb-1">Payload / Детали</div>
                  <pre className="m-0 p-2.5 rounded border border-[var(--border)] bg-[var(--bg)] text-[11px] font-mono-tabular text-[var(--text-secondary)] overflow-x-auto max-h-48">
                    {JSON.stringify(selectedEntry.details, null, 2)}
                  </pre>
                </div>
              )}

              <div className="flex flex-wrap gap-3 pt-1">
                {selectedEntry.correlationId && (
                  <button
                    type="button"
                    onClick={() => navigateTo('events', { correlationId: selectedEntry.correlationId })}
                    className="inline-flex items-center gap-1 text-xs font-medium text-[var(--accent)] cursor-pointer"
                  >
                    События по correlationId <ArrowRight className="h-3.5 w-3.5" />
                  </button>
                )}
                {selectedEntry.mechanism === 'capability_invoke' && (
                  <button
                    type="button"
                    onClick={() => navigateTo('capabilities', { capabilityAddress: selectedEntry.operation })}
                    className="inline-flex items-center gap-1 text-xs font-medium text-[var(--accent)] cursor-pointer"
                  >
                    Открыть возможность <ArrowRight className="h-3.5 w-3.5" />
                  </button>
                )}
              </div>
            </div>
          )}
        </aside>
      </div>
    </div>
  );
}
