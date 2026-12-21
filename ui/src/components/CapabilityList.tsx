import type { ReactNode } from 'react';
import type { CapabilityEntry } from '../api/capabilities';
import { StatusDot, type DotTone } from './StatusDot';

interface CapabilityListProps {
  capabilities: CapabilityEntry[];
  loading?: boolean;
  onSelectAddress?: (address: string) => void;
}

function capTone(status: CapabilityEntry['status']): DotTone {
  if (status === 'active') return 'ok';
  if (status === 'degraded') return 'warn';
  return 'err';
}

export function CapabilityList({ capabilities, loading = false, onSelectAddress }: CapabilityListProps): ReactNode {
  return (
    <section className="bg-[var(--surface)] border border-[var(--border)] rounded-lg overflow-hidden">
      <div className="px-4 py-3 border-b border-[var(--border)] flex items-baseline justify-between gap-2">
        <h2 className="text-sm font-semibold text-[var(--text)]">Возможности</h2>
        <span className="text-xs text-[var(--text-muted)] font-mono-tabular">{capabilities.length}</span>
      </div>
      <div className="overflow-x-auto">
        <table className="w-full text-left border-collapse">
          <thead>
            <tr className="border-b border-[var(--border)] text-[11px] font-medium text-[var(--text-muted)] uppercase tracking-wider">
              <th className="py-2.5 px-4">Адрес</th>
              <th className="py-2.5 px-4">Модуль</th>
              <th className="py-2.5 px-4">Статус</th>
              <th className="py-2.5 px-4">Примечание</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-[var(--border)] text-xs">
            {loading && capabilities.length === 0 ? (
              Array.from({ length: 3 }).map((_, idx) => (
                <tr key={idx}>
                  <td colSpan={4} className="py-3 px-4">
                    <div className="h-4 w-full max-w-sm rounded bg-[var(--surface-subtle)] animate-pulse" />
                  </td>
                </tr>
              ))
            ) : capabilities.length === 0 ? (
              <tr>
                <td colSpan={4} className="py-8 px-4 text-center text-[var(--text-muted)]">
                  Активных возможностей не найдено.
                </td>
              </tr>
            ) : (
              capabilities.map((cap) => (
                <tr
                  key={cap.address}
                  onClick={onSelectAddress ? () => onSelectAddress(cap.address) : undefined}
                  className={`transition-colors ${onSelectAddress ? 'cursor-pointer hover:bg-[var(--surface-subtle)]/70' : ''}`}
                >
                  <td className="py-2.5 px-4 font-mono-tabular font-medium text-[var(--accent)] whitespace-nowrap">
                    {cap.address}
                  </td>
                  <td className="py-2.5 px-4 font-mono-tabular text-[var(--text-secondary)] whitespace-nowrap">
                    {cap.providerModule}
                  </td>
                  <td className="py-2.5 px-4 whitespace-nowrap">
                    <StatusDot tone={capTone(cap.status)} label={cap.status} mono />
                  </td>
                  <td className="py-2.5 px-4 text-[var(--text-muted)] max-w-xs truncate">
                    {cap.reason ?? '—'}
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>
    </section>
  );
}
