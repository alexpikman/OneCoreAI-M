import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { ArrowRight, Search } from 'lucide-react';
import type { PlatformEventEnvelope } from '../api/events';
import { StateBadge } from '../components/StateBadge';
import { usePlatform } from '../context/PlatformContext';
import { formatDateTime, formatTime } from '../utils/format';

interface NormalizedEventItem {
  key: string;
  eventId: string;
  eventName: string;
  contractVersion: string;
  timestamp: string;
  sourceModuleId: string;
  correlationId?: string;
  causationId?: string;
  payload: unknown;
  origin: 'sse-live' | 'diagnostics-buffer';
}

export function Events(): ReactNode {
  const {
    liveEvents,
    diagnosticEntries,
    eventStreamStatus,
    focus,
    setFocus,
    navigateTo,
  } = usePlatform();

  const [eventNameFilter, setEventNameFilter] = useState('');
  const [sourceFilter, setSourceFilter] = useState('');
  const [correlationFilter, setCorrelationFilter] = useState(focus.correlationId ?? '');
  const [search, setSearch] = useState('');
  const [selectedKey, setSelectedKey] = useState<string | null>(null);

  useEffect(() => {
    if (focus.correlationId !== undefined) {
      setCorrelationFilter(focus.correlationId);
    }
  }, [focus.correlationId]);

  const mergedEvents = useMemo(() => {
    const map = new Map<string, NormalizedEventItem>();

    for (const entry of diagnosticEntries) {
      if (entry.type !== 'event') continue;
      const dataObj =
        typeof entry.data === 'object' && entry.data !== null
          ? (entry.data as { event?: PlatformEventEnvelope })
          : undefined;
      const ev = dataObj?.event;
      if (ev && typeof ev.eventId === 'string') {
        map.set(ev.eventId, {
          key: ev.eventId,
          eventId: ev.eventId,
          eventName: ev.eventName,
          contractVersion: ev.contractVersion,
          timestamp: ev.timestamp,
          sourceModuleId: ev.sourceModuleId,
          ...(ev.correlationId ? { correlationId: ev.correlationId } : {}),
          ...(ev.causationId ? { causationId: ev.causationId } : {}),
          payload: ev.payload,
          origin: 'diagnostics-buffer',
        });
      }
    }

    for (const ev of liveEvents) {
      map.set(ev.eventId, {
        key: ev.eventId,
        eventId: ev.eventId,
        eventName: ev.eventName,
        contractVersion: ev.contractVersion,
        timestamp: ev.timestamp,
        sourceModuleId: ev.sourceModuleId,
        ...(ev.correlationId ? { correlationId: ev.correlationId } : {}),
        ...(ev.causationId ? { causationId: ev.causationId } : {}),
        payload: ev.payload,
        origin: 'sse-live',
      });
    }

    return [...map.values()].sort((a, b) => b.timestamp.localeCompare(a.timestamp));
  }, [liveEvents, diagnosticEntries]);

  const eventNames = useMemo(
    () => [...new Set(mergedEvents.map((e) => e.eventName))].sort(),
    [mergedEvents],
  );
  const sourceModules = useMemo(
    () => [...new Set(mergedEvents.map((e) => e.sourceModuleId))].sort(),
    [mergedEvents],
  );

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    const corr = correlationFilter.trim().toLowerCase();
    return mergedEvents.filter((ev) => {
      if (eventNameFilter && ev.eventName !== eventNameFilter) return false;
      if (sourceFilter && ev.sourceModuleId !== sourceFilter) return false;
      if (corr && !(ev.correlationId ?? '').toLowerCase().includes(corr)) return false;
      if (q) {
        const hay = `${ev.eventId} ${ev.eventName} ${ev.sourceModuleId} ${JSON.stringify(ev.payload)}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [mergedEvents, eventNameFilter, sourceFilter, correlationFilter, search]);

  const activeEvent = useMemo(
    () => filtered.find((e) => e.key === selectedKey) ?? filtered[0] ?? null,
    [filtered, selectedKey],
  );

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-lg font-semibold tracking-tight text-[var(--text)]">
            Поток событий (Event Stream)
          </h1>
          <p className="text-xs text-[var(--text-muted)] mt-0.5">
            Live SSE <span className="font-mono-tabular">/api/events/stream</span> и буфер{' '}
            <span className="font-mono-tabular">/api/diagnostics/events</span>
          </p>
        </div>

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

      {/* Filters */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5">
        <div className="relative">
          <Search className="h-3.5 w-3.5 text-[var(--text-muted)] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Поиск по ID или payload…"
            className="w-full bg-[var(--surface)] border border-[var(--border)] rounded-md pl-8 pr-3 py-2 text-xs text-[var(--text)] placeholder:text-[var(--text-muted)] focus:outline-none focus:border-[var(--accent)]"
          />
        </div>
        <select
          value={eventNameFilter}
          onChange={(e) => setEventNameFilter(e.target.value)}
          className="bg-[var(--surface)] border border-[var(--border)] rounded-md px-2.5 py-2 text-xs text-[var(--text)]"
        >
          <option value="">Все eventName ({eventNames.length})</option>
          {eventNames.map((n) => (
            <option key={n} value={n}>
              {n}
            </option>
          ))}
        </select>
        <select
          value={sourceFilter}
          onChange={(e) => setSourceFilter(e.target.value)}
          className="bg-[var(--surface)] border border-[var(--border)] rounded-md px-2.5 py-2 text-xs text-[var(--text)]"
        >
          <option value="">Все модули-источники</option>
          {sourceModules.map((s) => (
            <option key={s} value={s}>
              {s}
            </option>
          ))}
        </select>
        <input
          type="text"
          value={correlationFilter}
          onChange={(e) => {
            setCorrelationFilter(e.target.value);
            setFocus({ correlationId: e.target.value });
          }}
          placeholder="Фильтр correlationId…"
          className="bg-[var(--surface)] border border-[var(--border)] rounded-md px-3 py-2 text-xs font-mono-tabular text-[var(--text)] placeholder:text-[var(--text-muted)] focus:outline-none focus:border-[var(--accent)]"
        />
      </div>

      <div className="grid grid-cols-1 xl:grid-cols-[minmax(0,1fr)_400px] gap-5 items-start">
        <section className="bg-[var(--surface)] border border-[var(--border)] rounded-lg overflow-hidden">
          {filtered.length === 0 ? (
            <div className="px-4 py-10 text-center text-xs text-[var(--text-muted)]">
              Событий по текущему фильтру не найдено.
            </div>
          ) : (
            <div className="divide-y divide-[var(--border)] max-h-[620px] overflow-y-auto">
              {filtered.map((ev) => {
                const isSel = activeEvent?.key === ev.key;
                return (
                  <button
                    key={ev.key}
                    type="button"
                    onClick={() => setSelectedKey(ev.key)}
                    className={`w-full text-left px-4 py-3 flex items-center justify-between gap-3 transition-colors cursor-pointer ${
                      isSel ? 'bg-[var(--accent-soft)]/50' : 'hover:bg-[var(--surface-subtle)]/60'
                    }`}
                  >
                    <div className="min-w-0">
                      <div className="text-xs font-mono-tabular font-semibold text-[var(--text)] truncate">
                        {ev.eventName}
                      </div>
                      <div className="text-[11px] font-mono-tabular text-[var(--text-muted)] mt-0.5 truncate">
                        source: {ev.sourceModuleId}
                        {ev.correlationId ? ` · corr: ${ev.correlationId}` : ''}
                      </div>
                    </div>
                    <div className="text-right shrink-0 font-mono-tabular text-[11px]">
                      <div className={ev.origin === 'sse-live' ? 'text-[var(--ok)]' : 'text-[var(--text-muted)]'}>
                        {ev.origin === 'sse-live' ? 'live' : 'buffer'}
                      </div>
                      <div className="text-[var(--text-muted)]">{formatTime(ev.timestamp)}</div>
                    </div>
                  </button>
                );
              })}
            </div>
          )}
        </section>

        <aside className="bg-[var(--surface)] border border-[var(--border)] rounded-lg p-4 space-y-3.5">
          <div className="text-xs font-semibold uppercase tracking-wider text-[var(--text-muted)] pb-2 border-b border-[var(--border)]">
            Инспектор события
          </div>

          {!activeEvent ? (
            <div className="py-6 text-xs text-[var(--text-muted)] text-center">
              Выберите событие из ленты.
            </div>
          ) : (
            <div className="space-y-3 text-xs">
              <div>
                <div className="font-mono-tabular font-semibold text-[var(--text)]">
                  {activeEvent.eventName}
                </div>
                <div className="text-[11px] font-mono-tabular text-[var(--text-muted)] mt-0.5">
                  {formatDateTime(activeEvent.timestamp)}
                </div>
              </div>

              <dl className="bg-[var(--bg)] border border-[var(--border)] rounded p-3 space-y-1.5 text-[11px] font-mono-tabular">
                <div className="flex justify-between gap-2">
                  <dt className="text-[var(--text-muted)]">eventId</dt>
                  <dd className="text-[var(--text)] truncate max-w-[210px]">{activeEvent.eventId}</dd>
                </div>
                <div className="flex justify-between gap-2">
                  <dt className="text-[var(--text-muted)]">contractVersion</dt>
                  <dd className="text-[var(--text)]">{activeEvent.contractVersion}</dd>
                </div>
                <div className="flex justify-between gap-2">
                  <dt className="text-[var(--text-muted)]">sourceModuleId</dt>
                  <dd className="text-[var(--text)]">{activeEvent.sourceModuleId}</dd>
                </div>
                <div className="flex justify-between gap-2">
                  <dt className="text-[var(--text-muted)]">correlationId</dt>
                  <dd className="text-[var(--text)]">{activeEvent.correlationId ?? '—'}</dd>
                </div>
                <div className="flex justify-between gap-2">
                  <dt className="text-[var(--text-muted)]">causationId</dt>
                  <dd className="text-[var(--text)]">{activeEvent.causationId ?? '—'}</dd>
                </div>
              </dl>

              <div>
                <div className="text-[11px] text-[var(--text-muted)] mb-1">Payload</div>
                <pre className="m-0 p-3 rounded border border-[var(--border)] bg-[var(--bg)] text-[11px] font-mono-tabular text-[var(--text-secondary)] overflow-x-auto max-h-64">
                  {JSON.stringify(activeEvent.payload, null, 2)}
                </pre>
              </div>

              <button
                type="button"
                onClick={() => navigateTo('modules', { moduleId: activeEvent.sourceModuleId })}
                className="inline-flex items-center gap-1 text-xs font-medium text-[var(--accent)] cursor-pointer"
              >
                Открыть модуль-источник <ArrowRight className="h-3.5 w-3.5" />
              </button>
            </div>
          )}
        </aside>
      </div>
    </div>
  );
}
