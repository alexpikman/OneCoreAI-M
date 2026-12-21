import type { ReactNode } from 'react';
import type { DiagnosticFeedEntry } from '../api/diagnostics';
import type { PlatformEventEnvelope } from '../api/events';
import { StatusDot } from './StatusDot';

interface ModuleLogsProps {
  moduleId: string;
  diagnosticEntries: DiagnosticFeedEntry[];
  liveEvents: PlatformEventEnvelope[];
}

export function ModuleLogs({ moduleId, diagnosticEntries, liveEvents }: ModuleLogsProps): ReactNode {
  const filteredDiagnostics = diagnosticEntries.filter((entry) => {
    const serialized = JSON.stringify(entry.data ?? {});
    return serialized.includes(moduleId) || entry.name.includes(moduleId);
  });

  const filteredLive = liveEvents.filter(
    (ev) => ev.sourceModuleId === moduleId || JSON.stringify(ev.payload ?? {}).includes(moduleId),
  );

  return (
    <section className="bg-[var(--surface)] border border-[var(--border)] rounded-lg overflow-hidden">
      <div className="px-4 py-3 border-b border-[var(--border)] flex items-baseline justify-between gap-2">
        <h2 className="text-sm font-semibold text-[var(--text)]">События, ошибки и логи</h2>
        <span className="text-xs font-mono-tabular text-[var(--text-muted)]">
          {filteredLive.length + filteredDiagnostics.length}
        </span>
      </div>

      {filteredLive.length === 0 && filteredDiagnostics.length === 0 ? (
        <div className="px-4 py-6 text-xs text-[var(--text-muted)]">
          Событий и ошибок по модулю <span className="font-mono-tabular">{moduleId}</span> пока нет.
        </div>
      ) : (
        <div className="divide-y divide-[var(--border)] max-h-96 overflow-y-auto">
          {filteredLive.map((ev) => (
            <div key={`live-${ev.eventId}`} className="px-4 py-3 space-y-1.5">
              <div className="flex items-center justify-between gap-2">
                <StatusDot
                  tone={ev.eventName.includes('failed') ? 'err' : 'ok'}
                  label={`SSE · ${ev.eventName}`}
                  mono
                />
                <span className="text-[11px] font-mono-tabular text-[var(--text-muted)]">
                  {new Date(ev.timestamp).toLocaleTimeString('ru-RU', { hour12: false })}
                </span>
              </div>
              <pre className="m-0 p-2 rounded bg-[var(--bg)] border border-[var(--border)] text-[11px] font-mono-tabular text-[var(--text-secondary)] overflow-x-auto">
                {JSON.stringify(ev.payload, null, 2)}
              </pre>
            </div>
          ))}
          {filteredDiagnostics.map((entry) => (
            <div key={`diag-${entry.id}`} className="px-4 py-3 space-y-1.5">
              <div className="flex items-center justify-between gap-2">
                <StatusDot
                  tone={entry.type === 'error' ? 'err' : 'ok'}
                  label={`${entry.type} · ${entry.name}`}
                  mono
                />
                <span className="text-[11px] font-mono-tabular text-[var(--text-muted)]">
                  {new Date(entry.timestamp).toLocaleTimeString('ru-RU', { hour12: false })}
                </span>
              </div>
              <pre className="m-0 p-2 rounded bg-[var(--bg)] border border-[var(--border)] text-[11px] font-mono-tabular text-[var(--text-secondary)] overflow-x-auto">
                {JSON.stringify(entry.data, null, 2)}
              </pre>
            </div>
          ))}
        </div>
      )}
    </section>
  );
}
