import type { ReactNode } from 'react';
import type { CapabilityEntry } from '../api/capabilities';
import type { RegisteredModule } from '../api/diagnostics';
import { inferModuleDirection } from '../api/modules';
import { ModuleActions } from './ModuleActions';
import { StatusDot, type DotTone } from './StatusDot';

interface ModuleCardProps {
  module: RegisteredModule;
  capabilities: CapabilityEntry[];
  busy?: boolean;
  onOpen: () => void;
  onStart: () => void;
  onStop: () => void;
  onReload: () => void;
  onDelete: () => void;
}

function statusTone(status: RegisteredModule['status']): DotTone {
  if (status === 'running') return 'ok';
  if (status === 'degraded' || status === 'starting') return 'warn';
  if (status === 'failed' || status === 'stopped') return 'err';
  return 'muted';
}

export function ModuleCard({
  module,
  capabilities,
  busy = false,
  onOpen,
  onStart,
  onStop,
  onReload,
  onDelete,
}: ModuleCardProps): ReactNode {
  const m = module.manifest;
  const direction = inferModuleDirection(module);
  const providesList =
    capabilities.length > 0
      ? capabilities.map((c) => c.address)
      : (m.provides ?? []).map((p) => p.address ?? `${p.name ?? ''}@${(p.version ?? '1').split('.')[0]}`);
  const depsList = [
    ...(m.requires ?? []).map((r) => `${r.address}${r.optional ? '?' : ''}`),
    ...(m.dependencies ?? []).map((d) => `${d.id}@${d.version}${d.optional ? '?' : ''}`),
  ];

  return (
    <article className="bg-[var(--surface)] border border-[var(--border)] rounded-lg p-4 flex flex-col justify-between gap-3">
      <div className="space-y-2.5">
        <div className="flex items-start justify-between gap-2">
          <button
            type="button"
            onClick={onOpen}
            className="text-left min-w-0 group cursor-pointer"
          >
            <div className="text-sm font-semibold text-[var(--text)] group-hover:text-[var(--accent)] transition-colors truncate">
              {m.name}
            </div>
            <div className="text-[11px] font-mono-tabular text-[var(--text-muted)] mt-0.5 truncate">
              {m.id} · v{m.version}
              {direction ? ` · ${direction}` : ''}
            </div>
          </button>
          <StatusDot tone={statusTone(module.status)} label={module.status} mono />
        </div>

        {m.description && (
          <p className="text-xs text-[var(--text-secondary)] line-clamp-2">{m.description}</p>
        )}

        <div className="space-y-1 text-xs">
          <div className="flex items-baseline gap-2">
            <span className="text-[11px] text-[var(--text-muted)] shrink-0">Умеет:</span>
            <span className="font-mono-tabular text-[var(--text-secondary)] truncate">
              {providesList.length > 0 ? providesList.join(', ') : '—'}
            </span>
          </div>
          <div className="flex items-baseline gap-2">
            <span className="text-[11px] text-[var(--text-muted)] shrink-0">Требует:</span>
            <span className="font-mono-tabular text-[var(--text-muted)] truncate">
              {depsList.length > 0 ? depsList.join(', ') : '—'}
            </span>
          </div>
        </div>
      </div>

      <div className="pt-3 border-t border-[var(--border)] flex flex-wrap items-center justify-between gap-2">
        <button
          type="button"
          onClick={onOpen}
          className="text-xs font-medium text-[var(--accent)] hover:text-[var(--accent-hover)] whitespace-nowrap cursor-pointer"
        >
          Открыть карточку
        </button>
        <ModuleActions
          module={module}
          busy={busy}
          compact
          onStart={onStart}
          onStop={onStop}
          onReload={onReload}
          onDelete={onDelete}
        />
      </div>
    </article>
  );
}
