import type { ReactNode } from 'react';
import { ArrowRight } from 'lucide-react';
import type { JournalEntryRecord } from '../api/capabilities';
import { StatusDot, type DotTone } from './StatusDot';

interface JournalViewProps {
  entries: JournalEntryRecord[];
  total: number;
  loading?: boolean;
  error?: string | null;
  onOpenFullJournal: () => void;
}

function severityTone(severity: JournalEntryRecord['severity']): DotTone {
  if (severity === 'error') return 'err';
  if (severity === 'warning') return 'warn';
  return 'ok';
}

function formatTime(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return date.toLocaleString('ru-RU', {
    hour12: false,
    day: '2-digit',
    month: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  });
}

export function JournalView({
  entries,
  total,
  loading = false,
  error = null,
  onOpenFullJournal,
}: JournalViewProps): ReactNode {
  return (
    <section className="bg-[var(--surface)] border border-[var(--border)] rounded-lg overflow-hidden">
      <div className="px-4 py-3 border-b border-[var(--border)] flex items-center justify-between gap-2">
        <div className="flex items-baseline gap-2">
          <h2 className="text-sm font-semibold text-[var(--text)]">Последние записи журнала</h2>
          <span className="text-xs text-[var(--text-muted)] font-mono-tabular">
            {entries.length} из {total}
          </span>
        </div>
        <button
          type="button"
          onClick={onOpenFullJournal}
          className="inline-flex items-center gap-1 text-xs font-medium text-[var(--accent)] hover:text-[var(--accent-hover)] whitespace-nowrap shrink-0 cursor-pointer"
        >
          Открыть журнал
          <ArrowRight className="h-3.5 w-3.5" />
        </button>
      </div>

      {error ? (
        <div className="px-4 py-6 text-xs text-[var(--err)]">{error}</div>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-[var(--border)] text-[11px] font-medium text-[var(--text-muted)] uppercase tracking-wider">
                <th className="py-2.5 px-4">Время</th>
                <th className="py-2.5 px-4">Уровень</th>
                <th className="py-2.5 px-4">Модуль</th>
                <th className="py-2.5 px-4">Действие</th>
                <th className="py-2.5 px-4">Correlation ID</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--border)] text-xs">
              {loading && entries.length === 0 ? (
                Array.from({ length: 3 }).map((_, idx) => (
                  <tr key={idx}>
                    <td colSpan={5} className="py-3 px-4">
                      <div className="h-4 w-full max-w-lg rounded bg-[var(--surface-subtle)] animate-pulse" />
                    </td>
                  </tr>
                ))
              ) : entries.length === 0 ? (
                <tr>
                  <td colSpan={5} className="py-8 px-4 text-center text-[var(--text-muted)]">
                    В журнале пока нет записей. Откройте раздел «Журнал», чтобы добавить первую запись через journal.record@1.
                  </td>
                </tr>
              ) : (
                entries.map((entry) => (
                  <tr key={entry.recordId} className="hover:bg-[var(--surface-subtle)]/60 transition-colors">
                    <td className="py-2.5 px-4 font-mono-tabular text-[var(--text-muted)] whitespace-nowrap">
                      {formatTime(entry.timestamp)}
                    </td>
                    <td className="py-2.5 px-4 whitespace-nowrap">
                      <StatusDot tone={severityTone(entry.severity)} label={entry.severity} mono />
                    </td>
                    <td className="py-2.5 px-4 font-mono-tabular text-[var(--text)] whitespace-nowrap">
                      {entry.moduleId}
                    </td>
                    <td className="py-2.5 px-4 font-mono-tabular text-[var(--text-secondary)] whitespace-nowrap">
                      {entry.action}
                    </td>
                    <td className="py-2.5 px-4 font-mono-tabular text-[var(--text-muted)] whitespace-nowrap">
                      {entry.correlationId ?? '—'}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}
