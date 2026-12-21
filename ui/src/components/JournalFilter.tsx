import type { FormEvent, ReactNode } from 'react';
import { Filter, RotateCcw } from 'lucide-react';
import type { JournalSeverity } from '../api/capabilities';

export interface JournalFilterDraft {
  moduleId: string;
  action: string;
  severity: '' | JournalSeverity;
  correlationId: string;
  from: string;
  to: string;
}

interface JournalFilterProps {
  value: JournalFilterDraft;
  onChange: (next: JournalFilterDraft) => void;
  onApply: () => void;
  onReset: () => void;
  loading?: boolean;
}

const inputCls =
  'w-full bg-[var(--bg)] border border-[var(--border)] rounded-md px-2.5 py-1.5 text-xs text-[var(--text)] placeholder:text-[var(--text-muted)] focus:outline-none focus:border-[var(--accent)]';

export function JournalFilter({ value, onChange, onApply, onReset, loading = false }: JournalFilterProps): ReactNode {
  const handleSubmit = (event: FormEvent) => {
    event.preventDefault();
    onApply();
  };

  return (
    <form
      onSubmit={handleSubmit}
      className="bg-[var(--surface)] border border-[var(--border)] rounded-lg p-4 space-y-3"
    >
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-2.5">
        <label className="space-y-1">
          <span className="text-[11px] font-medium text-[var(--text-muted)]">moduleId</span>
          <input
            type="text"
            value={value.moduleId}
            onChange={(e) => onChange({ ...value, moduleId: e.target.value })}
            placeholder="journal"
            className={`${inputCls} font-mono-tabular`}
          />
        </label>
        <label className="space-y-1">
          <span className="text-[11px] font-medium text-[var(--text-muted)]">action</span>
          <input
            type="text"
            value={value.action}
            onChange={(e) => onChange({ ...value, action: e.target.value })}
            placeholder="entry.created"
            className={`${inputCls} font-mono-tabular`}
          />
        </label>
        <label className="space-y-1">
          <span className="text-[11px] font-medium text-[var(--text-muted)]">severity</span>
          <select
            value={value.severity}
            onChange={(e) => onChange({ ...value, severity: e.target.value as '' | JournalSeverity })}
            className={inputCls}
          >
            <option value="">Любой</option>
            <option value="info">info</option>
            <option value="warning">warning</option>
            <option value="error">error</option>
          </select>
        </label>
        <label className="space-y-1">
          <span className="text-[11px] font-medium text-[var(--text-muted)]">correlationId</span>
          <input
            type="text"
            value={value.correlationId}
            onChange={(e) => onChange({ ...value, correlationId: e.target.value })}
            placeholder="corr-..."
            className={`${inputCls} font-mono-tabular`}
          />
        </label>
        <label className="space-y-1">
          <span className="text-[11px] font-medium text-[var(--text-muted)]">С (UTC/ISO)</span>
          <input
            type="datetime-local"
            value={value.from}
            onChange={(e) => onChange({ ...value, from: e.target.value })}
            className={`${inputCls} font-mono-tabular`}
          />
        </label>
        <label className="space-y-1">
          <span className="text-[11px] font-medium text-[var(--text-muted)]">По (UTC/ISO)</span>
          <input
            type="datetime-local"
            value={value.to}
            onChange={(e) => onChange({ ...value, to: e.target.value })}
            className={`${inputCls} font-mono-tabular`}
          />
        </label>
      </div>
      <div className="flex items-center justify-end gap-2">
        <button
          type="button"
          onClick={onReset}
          disabled={loading}
          className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-[var(--text-secondary)] border border-[var(--border)] rounded-md hover:border-[var(--border-strong)] disabled:opacity-50 whitespace-nowrap shrink-0 cursor-pointer"
        >
          <RotateCcw className="h-3.5 w-3.5" />
          Сбросить
        </button>
        <button
          type="submit"
          disabled={loading}
          className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-white bg-[var(--accent)] hover:bg-[var(--accent-hover)] rounded-md disabled:opacity-50 whitespace-nowrap shrink-0 cursor-pointer"
        >
          <Filter className="h-3.5 w-3.5" />
          Применить
        </button>
      </div>
    </form>
  );
}
