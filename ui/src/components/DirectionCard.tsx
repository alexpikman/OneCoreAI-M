import type { ReactNode } from 'react';
import { ChevronRight } from 'lucide-react';
import type { DirectionSummary } from '../api/modules';
import { StatusDot, type DotTone } from './StatusDot';

interface DirectionCardProps {
  summary: DirectionSummary;
  description: string;
  selected: boolean;
  onSelect: () => void;
}

function directionTone(summary: DirectionSummary): { tone: DotTone; label: string } {
  if (summary.moduleCount === 0) return { tone: 'muted', label: 'нет модулей' };
  if (summary.failedCount > 0) return { tone: 'err', label: `ошибки: ${summary.failedCount}` };
  if (summary.degradedCount > 0) return { tone: 'warn', label: `degraded: ${summary.degradedCount}` };
  if (summary.runningCount === summary.moduleCount) return { tone: 'ok', label: 'активно' };
  return { tone: 'muted', label: `${summary.runningCount}/${summary.moduleCount}` };
}

export function DirectionCard({
  summary,
  description,
  selected,
  onSelect,
}: DirectionCardProps): ReactNode {
  const statusInfo = directionTone(summary);

  return (
    <button
      type="button"
      onClick={onSelect}
      className={`w-full text-left bg-[var(--surface)] border rounded-lg p-4 transition-colors cursor-pointer ${
        selected
          ? 'border-[var(--accent)] bg-[var(--accent-soft)]/50'
          : 'border-[var(--border)] hover:border-[var(--border-strong)]'
      }`}
    >
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <div className="text-sm font-semibold text-[var(--text)] flex items-center gap-1.5">
            <span>{summary.label}</span>
            <ChevronRight className="h-3.5 w-3.5 text-[var(--text-muted)]" />
          </div>
          <div className="text-[11px] font-mono-tabular text-[var(--text-muted)] mt-0.5">
            {summary.direction} · контур {summary.targetService}
          </div>
        </div>
        <StatusDot tone={statusInfo.tone} label={statusInfo.label} />
      </div>

      <p className="mt-2.5 text-xs text-[var(--text-secondary)] leading-relaxed">{description}</p>

      <div className="mt-3 pt-3 border-t border-[var(--border)] flex items-center justify-between gap-2 text-xs">
        <span className="font-mono-tabular text-[var(--text-muted)]">
          Модулей: <strong className="text-[var(--text)] font-medium">{summary.moduleCount}</strong>
        </span>
        <span className="font-mono-tabular text-[var(--text-muted)] truncate">
          {summary.capabilities.length > 0 ? summary.capabilities.join(', ') : 'возможности не объявлены'}
        </span>
      </div>
    </button>
  );
}
