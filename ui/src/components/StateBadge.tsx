import type { ReactNode } from 'react';
import { stateTone, type CanonicalState } from '../utils/format';
import type { DotTone } from './StatusDot';

const DOT_CLASS: Record<DotTone, string> = {
  ok: 'bg-[var(--ok)]',
  warn: 'bg-[var(--warn)]',
  err: 'bg-[var(--err)]',
  muted: 'bg-[var(--text-muted)]',
};

const TEXT_CLASS: Record<DotTone, string> = {
  ok: 'text-[var(--ok)] border-[var(--ok)]/30 bg-[var(--ok-soft)]/50',
  warn: 'text-[var(--warn)] border-[var(--warn)]/30 bg-[var(--warn-soft)]/60',
  err: 'text-[var(--err)] border-[var(--err)]/30 bg-[var(--err-soft)]/50',
  muted: 'text-[var(--text-muted)] border-[var(--border)] bg-[var(--surface-subtle)]',
};

interface StateBadgeProps {
  state: CanonicalState;
  label?: string;
}

export function StateBadge({ state, label }: StateBadgeProps): ReactNode {
  const tone = stateTone(state);
  return (
    <span
      className={`inline-flex items-center gap-1.5 px-2 py-0.5 rounded border text-[11px] font-mono-tabular font-medium whitespace-nowrap ${TEXT_CLASS[tone]}`}
    >
      <span className={`h-1.5 w-1.5 rounded-full shrink-0 ${DOT_CLASS[tone]}`} aria-hidden="true" />
      {label ?? state}
    </span>
  );
}
