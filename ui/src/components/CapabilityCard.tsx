import type { ReactNode } from 'react';
import type { CapabilityEntry } from '../api/capabilities';
import { StatusDot, type DotTone } from './StatusDot';

interface CapabilityCardProps {
  capability: CapabilityEntry;
  selected: boolean;
  onSelect: () => void;
}

function capTone(status: CapabilityEntry['status']): DotTone {
  if (status === 'active') return 'ok';
  if (status === 'degraded') return 'warn';
  return 'err';
}

export function CapabilityCard({ capability, selected, onSelect }: CapabilityCardProps): ReactNode {
  return (
    <button
      type="button"
      onClick={onSelect}
      className={`w-full text-left px-3.5 py-3 rounded-md border transition-colors cursor-pointer ${
        selected
          ? 'bg-[var(--accent-soft)] border-[var(--accent)]'
          : 'bg-[var(--surface)] border-[var(--border)] hover:border-[var(--border-strong)]'
      }`}
    >
      <div className="flex items-center justify-between gap-2">
        <span className="text-xs font-mono-tabular font-semibold text-[var(--text)] truncate">
          {capability.address}
        </span>
        <StatusDot tone={capTone(capability.status)} label={capability.status} mono />
      </div>
      <div className="mt-1.5 text-[11px] font-mono-tabular text-[var(--text-muted)] truncate">
        {capability.providerModule} · {capability.contract}
      </div>
      {capability.reason && (
        <div className="mt-1 text-[11px] text-[var(--text-secondary)] truncate">
          {capability.reason}
        </div>
      )}
    </button>
  );
}
