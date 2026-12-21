import type { ReactNode } from 'react';
import type { CapabilityEntry } from '../api/capabilities';
import { StatusDot, type DotTone } from './StatusDot';

interface ModuleCapabilitiesProps {
  capabilities: CapabilityEntry[];
  onInvoke: (address: string) => void;
}

function capTone(status: CapabilityEntry['status']): DotTone {
  if (status === 'active') return 'ok';
  if (status === 'degraded') return 'warn';
  return 'err';
}

export function ModuleCapabilities({ capabilities, onInvoke }: ModuleCapabilitiesProps): ReactNode {
  return (
    <section className="bg-[var(--surface)] border border-[var(--border)] rounded-lg overflow-hidden">
      <div className="px-4 py-3 border-b border-[var(--border)] flex items-baseline justify-between gap-2">
        <h2 className="text-sm font-semibold text-[var(--text)]">Возможности модуля</h2>
        <span className="text-xs font-mono-tabular text-[var(--text-muted)]">{capabilities.length}</span>
      </div>
      {capabilities.length === 0 ? (
        <div className="px-4 py-6 text-xs text-[var(--text-muted)]">Этот модуль не предоставляет capabilities.</div>
      ) : (
        <div className="divide-y divide-[var(--border)]">
          {capabilities.map((cap) => (
            <div key={cap.address} className="px-4 py-3 flex items-center justify-between gap-3">
              <div className="min-w-0">
                <div className="text-xs font-mono-tabular font-semibold text-[var(--text)]">{cap.address}</div>
                <div className="text-[11px] font-mono-tabular text-[var(--text-muted)] mt-0.5">
                  {cap.contract}
                  {cap.reason ? ` · ${cap.reason}` : ''}
                </div>
              </div>
              <div className="flex items-center gap-3 shrink-0">
                <StatusDot tone={capTone(cap.status)} label={cap.status} mono />
                <button
                  type="button"
                  onClick={() => onInvoke(cap.address)}
                  className="px-2.5 py-1 text-xs font-medium text-[var(--accent)] border border-[var(--border)] hover:border-[var(--accent)] rounded cursor-pointer"
                >
                  Вызвать
                </button>
              </div>
            </div>
          ))}
        </div>
      )}
    </section>
  );
}
