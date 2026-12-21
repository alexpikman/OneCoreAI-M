import type { ReactNode } from 'react';

export type DotTone = 'ok' | 'warn' | 'err' | 'muted';

interface StatusDotProps {
  tone: DotTone;
  label: string;
  mono?: boolean;
}

const TONE_DOT: Record<DotTone, string> = {
  ok: 'bg-[var(--ok)]',
  warn: 'bg-[var(--warn)]',
  err: 'bg-[var(--err)]',
  muted: 'bg-[var(--text-muted)]',
};

const TONE_TEXT: Record<DotTone, string> = {
  ok: 'text-[var(--ok)]',
  warn: 'text-[var(--warn)]',
  err: 'text-[var(--err)]',
  muted: 'text-[var(--text-muted)]',
};

export function StatusDot({ tone, label, mono = false }: StatusDotProps): ReactNode {
  return (
    <span className={`inline-flex items-center gap-1.5 text-xs font-medium whitespace-nowrap ${TONE_TEXT[tone]} ${mono ? 'font-mono-tabular' : ''}`}>
      <span className={`h-1.5 w-1.5 rounded-full shrink-0 ${TONE_DOT[tone]}`} aria-hidden="true" />
      {label}
    </span>
  );
}
