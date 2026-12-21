import type { ReactNode } from 'react';
import type { ModuleHealthEntry, RegisteredModule } from '../api/diagnostics';
import { StatusDot, type DotTone } from './StatusDot';

interface ModuleListProps {
  modules: RegisteredModule[];
  healthByModule: Map<string, ModuleHealthEntry>;
  loading?: boolean;
  onOpenModule?: (moduleId: string) => void;
}

function moduleTone(status: RegisteredModule['status']): DotTone {
  if (status === 'running') return 'ok';
  if (status === 'degraded' || status === 'starting') return 'warn';
  if (status === 'failed' || status === 'stopped') return 'err';
  return 'muted';
}

export function ModuleList({ modules, healthByModule, loading = false, onOpenModule }: ModuleListProps): ReactNode {
  return (
    <section className="bg-[var(--surface)] border border-[var(--border)] rounded-lg overflow-hidden">
      <div className="px-4 py-3 border-b border-[var(--border)] flex items-baseline justify-between gap-2">
        <h2 className="text-sm font-semibold text-[var(--text)]">Модули</h2>
        <span className="text-xs text-[var(--text-muted)] font-mono-tabular">{modules.length}</span>
      </div>
      <div className="overflow-x-auto">
        <table className="w-full text-left border-collapse">
          <thead>
            <tr className="border-b border-[var(--border)] text-[11px] font-medium text-[var(--text-muted)] uppercase tracking-wider">
              <th className="py-2.5 px-4">ID</th>
              <th className="py-2.5 px-4">Название</th>
              <th className="py-2.5 px-4">Версия</th>
              <th className="py-2.5 px-4">Статус</th>
              <th className="py-2.5 px-4">Хранение</th>
              <th className="py-2.5 px-4 text-right">Вызовы</th>
              <th className="py-2.5 px-4 text-right">Ошибки</th>
              <th className="py-2.5 px-4 text-right">Ср. задержка</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-[var(--border)] text-xs">
            {loading && modules.length === 0 ? (
              Array.from({ length: 2 }).map((_, idx) => (
                <tr key={idx}>
                  <td colSpan={8} className="py-3 px-4">
                    <div className="h-4 w-full max-w-md rounded bg-[var(--surface-subtle)] animate-pulse" />
                  </td>
                </tr>
              ))
            ) : modules.length === 0 ? (
              <tr>
                <td colSpan={8} className="py-8 px-4 text-center text-[var(--text-muted)]">
                  Модули не зарегистрированы.
                </td>
              </tr>
            ) : (
              modules.map((mod) => {
                const metrics = healthByModule.get(mod.manifest.id)?.metrics;
                const avgLatency =
                  metrics?.avgLatencyMs !== null && metrics?.avgLatencyMs !== undefined
                    ? `${Math.round(metrics.avgLatencyMs)} мс`
                    : '—';
                return (
                  <tr
                    key={mod.manifest.id}
                    onClick={onOpenModule ? () => onOpenModule(mod.manifest.id) : undefined}
                    className={`transition-colors ${
                      onOpenModule ? 'hover:bg-[var(--surface-subtle)]/70 cursor-pointer' : 'hover:bg-[var(--surface-subtle)]/60'
                    }`}
                  >
                    <td className="py-2.5 px-4 font-mono-tabular font-medium text-[var(--text)] whitespace-nowrap">
                      {mod.manifest.id}
                    </td>
                    <td className="py-2.5 px-4 text-[var(--text-secondary)] whitespace-nowrap">
                      {mod.manifest.name}
                    </td>
                    <td className="py-2.5 px-4 font-mono-tabular text-[var(--text-muted)] whitespace-nowrap">
                      {mod.manifest.version}
                    </td>
                    <td className="py-2.5 px-4 whitespace-nowrap">
                      <StatusDot tone={moduleTone(mod.status)} label={mod.status} mono />
                    </td>
                    <td className="py-2.5 px-4 text-[var(--text-muted)] whitespace-nowrap">
                      {mod.manifest.requiresPersistence ? 'persistent' : 'in-memory'}
                    </td>
                    <td className="py-2.5 px-4 text-right font-mono-tabular text-[var(--text-secondary)] whitespace-nowrap">
                      {metrics ? metrics.invocations : '—'}
                    </td>
                    <td
                      className={`py-2.5 px-4 text-right font-mono-tabular whitespace-nowrap ${
                        metrics && metrics.errors > 0 ? 'text-[var(--err)] font-medium' : 'text-[var(--text-muted)]'
                      }`}
                    >
                      {metrics ? metrics.errors : '—'}
                    </td>
                    <td className="py-2.5 px-4 text-right font-mono-tabular text-[var(--text-muted)] whitespace-nowrap">
                      {avgLatency}
                    </td>
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>
    </section>
  );
}
