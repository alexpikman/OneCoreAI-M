import type { ReactNode } from 'react';
import { ChevronDown, ChevronRight } from 'lucide-react';
import type { JournalEntryRecord } from '../api/capabilities';
import { StatusDot, type DotTone } from './StatusDot';

interface JournalEntryProps {
  entry: JournalEntryRecord;
  expanded: boolean;
  onToggle: () => void;
}

function severityTone(severity: JournalEntryRecord['severity']): DotTone {
  if (severity === 'error') return 'err';
  if (severity === 'warning') return 'warn';
  return 'ok';
}

function formatTimestamp(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return date.toLocaleString('ru-RU', {
    hour12: false,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  });
}

export function JournalEntry({ entry, expanded, onToggle }: JournalEntryProps): ReactNode {
  return (
    <div className="border-b border-[var(--border)] last:border-b-0">
      <button
        type="button"
        onClick={onToggle}
        className="w-full text-left px-4 py-2.5 grid grid-cols-[20px_150px_84px_150px_minmax(0,1fr)_160px] items-center gap-3 hover:bg-[var(--surface-subtle)]/70 transition-colors cursor-pointer"
      >
        <span className="text-[var(--text-muted)]">
          {expanded ? <ChevronDown className="h-3.5 w-3.5" /> : <ChevronRight className="h-3.5 w-3.5" />}
        </span>
        <span className="text-xs font-mono-tabular text-[var(--text-muted)] truncate">
          {formatTimestamp(entry.timestamp)}
        </span>
        <span>
          <StatusDot tone={severityTone(entry.severity)} label={entry.severity} mono />
        </span>
        <span className="text-xs font-mono-tabular font-medium text-[var(--text)] truncate">
          {entry.moduleId}
        </span>
        <span className="text-xs font-mono-tabular text-[var(--text-secondary)] truncate">
          {entry.action}
        </span>
        <span className="text-xs font-mono-tabular text-[var(--text-muted)] truncate text-right">
          {entry.correlationId ?? '—'}
        </span>
      </button>

      {expanded && (
        <div className="px-4 pb-3.5 pt-1 bg-[var(--surface-subtle)]/40 border-t border-[var(--border)] space-y-2.5">
          <div className="flex flex-wrap gap-x-5 gap-y-1 text-[11px] font-mono-tabular text-[var(--text-muted)]">
            <span>
              recordId: <strong className="text-[var(--text-secondary)] font-medium">{entry.recordId}</strong>
            </span>
            {entry.correlationId && (
              <span>
                correlationId:{' '}
                <strong className="text-[var(--text-secondary)] font-medium">{entry.correlationId}</strong>
              </span>
            )}
            {entry.causationId && (
              <span>
                causationId:{' '}
                <strong className="text-[var(--text-secondary)] font-medium">{entry.causationId}</strong>
              </span>
            )}
            <span>
              timestamp: <strong className="text-[var(--text-secondary)] font-medium">{entry.timestamp}</strong>
            </span>
          </div>
          <pre className="m-0 p-3 rounded-md bg-[var(--bg)] border border-[var(--border)] text-xs font-mono-tabular text-[var(--text-secondary)] overflow-x-auto max-h-72 whitespace-pre-wrap break-words">
            {JSON.stringify(entry.payload, null, 2)}
          </pre>
        </div>
      )}
    </div>
  );
}
